-- 0020: back office (Phase 8). Price and archive changes are audited; archived products can't be sold or received;
-- company settings and payment methods get audited write paths; branch price overrides can be cleared.

-- Clearing a branch price override (back to the default price).
grant delete on public.branch_prices to authenticated;
create policy branch_prices_delete on public.branch_prices for delete to authenticated
  using (organization_id = (select app.current_org_id()) and branch_id = any ((select app.my_branch_ids())::uuid[])
         and (select app.has_permission_anywhere('catalog.manage')));

-- Audit price changes and archiving, whichever way they are made.
create function app.audit_catalog_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  if tg_table_name = 'product_variants' then
    if old.is_active is distinct from new.is_active then
      insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
      values (new.organization_id, auth.uid(), case when new.is_active then 'restore_product' else 'archive_product' end,
              'product_variant', new.id, jsonb_build_object('sku', old.sku, 'is_active', old.is_active),
              jsonb_build_object('sku', new.sku, 'is_active', new.is_active));
    end if;
    if old.default_price is distinct from new.default_price then
      insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
      values (new.organization_id, auth.uid(), 'update_product', 'product_variant', new.id,
              jsonb_build_object('sku', old.sku, 'default_price', to_char(old.default_price, 'FM999999990.00')),
              jsonb_build_object('sku', new.sku, 'default_price', to_char(new.default_price, 'FM999999990.00')));
    end if;
  else -- branch_prices
    insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
    values ((v_row ->> 'organization_id')::uuid, auth.uid(), 'set_branch_price', 'product_variant', (v_row ->> 'variant_id')::uuid,
            case when v_old is not null then jsonb_build_object('branch_id', v_old ->> 'branch_id',
                                                                'price', to_char((v_old ->> 'price')::numeric, 'FM999999990.00')) end,
            case when v_new is not null then jsonb_build_object('branch_id', v_new ->> 'branch_id',
                                                                'price', to_char((v_new ->> 'price')::numeric, 'FM999999990.00')) end);
  end if;
  return null;
end;
$$;
create trigger product_variants_audit after update of default_price, is_active on public.product_variants
  for each row execute function app.audit_catalog_change();
create trigger branch_prices_audit after insert or update of price or delete on public.branch_prices
  for each row execute function app.audit_catalog_change();

-- Archived products can't be sold or received (checked where every sale and receipt lands: the ledger).
create function app.refuse_archived_product()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.movement_type in ('SALE', 'RECEIPT')
     and exists (select 1 from public.product_variants where id = new.variant_id and not is_active) then
    perform app.raise('product_archived');
  end if;
  return new;
end;
$$;
create trigger inventory_movements_refuse_archived before insert on public.inventory_movements
  for each row execute function app.refuse_archived_product();

-- Company name and VAT rate (each sale stores its own rate, so history never changes).
create function public.save_company_settings(p_name text, p_vat_rate numeric)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_before jsonb;
begin
  if v_org is null or not app.has_permission_anywhere('settings.manage') then perform app.raise('forbidden'); end if;
  if length(trim(coalesce(p_name, ''))) not between 2 and 120 or p_vat_rate is null or p_vat_rate not between 0 and 0.25 then
    perform app.raise('invalid_input');
  end if;
  select jsonb_build_object('name', name, 'vat_rate', vat_rate) into v_before from public.organizations where id = v_org for update;
  update public.organizations set name = trim(p_name), vat_rate = round(p_vat_rate, 4) where id = v_org;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
  values (v_org, auth.uid(), 'save_company_settings', 'organization', v_org, v_before,
          jsonb_build_object('name', trim(p_name), 'vat_rate', round(p_vat_rate, 4)));
end;
$$;

-- Payment methods: create, or edit name, fee and active flag (each payment stores its own fee).
create function public.save_payment_method(p_id uuid, p_code text, p_name text, p_fee_pct numeric, p_is_active boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_old public.payment_methods;
  v_id uuid := p_id;
begin
  if v_org is null or not app.has_permission_anywhere('settings.manage') then perform app.raise('forbidden'); end if;
  if coalesce(p_code, '') !~ '^[A-Z0-9_]{2,20}$' or length(trim(coalesce(p_name, ''))) not between 1 and 40
     or p_fee_pct is null or p_fee_pct not between 0 and 100 or p_is_active is null then
    perform app.raise('invalid_input');
  end if;
  perform 1 from public.organizations where id = v_org for update; -- one change at a time (last-active rule)
  if p_id is not null then
    select * into v_old from public.payment_methods where id = p_id;
    if not found or v_old.organization_id <> v_org then perform app.raise('forbidden'); end if;
    if v_old.code <> p_code and exists (select 1 from public.payments where method_id = p_id) then perform app.raise('invalid_input'); end if;
  end if;
  if exists (select 1 from public.payment_methods where organization_id = v_org and code = p_code and id is distinct from p_id) then
    perform app.raise('invalid_input');
  end if;
  if not p_is_active and not exists (select 1 from public.payment_methods
                                     where organization_id = v_org and is_active and id is distinct from p_id) then
    perform app.raise('last_payment_method');
  end if;
  if p_id is null then
    insert into public.payment_methods (organization_id, code, name, fee_pct, is_active)
    values (v_org, p_code, trim(p_name), round(p_fee_pct, 2), p_is_active) returning id into v_id;
  else
    update public.payment_methods set code = p_code, name = trim(p_name), fee_pct = round(p_fee_pct, 2), is_active = p_is_active
     where id = p_id;
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
  values (v_org, auth.uid(), 'save_payment_method', 'payment_method', v_id,
          case when p_id is not null then jsonb_build_object('code', v_old.code, 'name', v_old.name, 'fee_pct', v_old.fee_pct, 'is_active', v_old.is_active) end,
          jsonb_build_object('code', p_code, 'name', trim(p_name), 'fee_pct', round(p_fee_pct, 2), 'is_active', p_is_active));
  return v_id;
end;
$$;

grant execute on function public.save_company_settings(text, numeric), public.save_payment_method(uuid, text, text, numeric, boolean) to authenticated;
