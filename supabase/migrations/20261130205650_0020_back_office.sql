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
  v_ctx jsonb;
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
  else -- branch_prices: name the product and branch so the log reads on its own; unchanged saves aren't logged
    if tg_op = 'UPDATE' and old.price = new.price then return null; end if;
    select jsonb_build_object('sku', v.sku, 'branch', b.name) into v_ctx
      from public.product_variants v, public.branches b
     where v.id = (v_row ->> 'variant_id')::uuid and b.id = (v_row ->> 'branch_id')::uuid;
    insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
    values ((v_row ->> 'organization_id')::uuid, auth.uid(), 'set_branch_price', 'product_variant', (v_row ->> 'variant_id')::uuid,
            case when v_old is not null then v_ctx || jsonb_build_object('price', to_char((v_old ->> 'price')::numeric, 'FM999999990.00')) end,
            case when v_new is not null then v_ctx || jsonb_build_object('price', to_char((v_new ->> 'price')::numeric, 'FM999999990.00')) end);
  end if;
  return null;
end;
$$;
create trigger product_variants_audit after update of default_price, is_active on public.product_variants
  for each row execute function app.audit_catalog_change();
create trigger branch_prices_audit after insert or update of price or delete on public.branch_prices
  for each row execute function app.audit_catalog_change();

-- Company-wide catalog changes (default price, archiving, IMEI count, specs) are for all-branch roles; branch managers
-- set their own branch's price override. Server-side jobs (no signed-in user) are not affected.
create function app.guard_company_catalog()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or app.my_scope() = 'ALL' then return new; end if;
  -- Nested IFs: PL/pgSQL may evaluate both sides of AND, and each table has different columns.
  if tg_table_name = 'product_variants' then
    if old.default_price is distinct from new.default_price or old.is_active is distinct from new.is_active
       or old.imei_count is distinct from new.imei_count or old.spec_overrides is distinct from new.spec_overrides then
      perform app.raise('forbidden');
    end if;
  else
    if old.specs is distinct from new.specs or old.spec_source is distinct from new.spec_source
       or old.spec_verified_at is distinct from new.spec_verified_at or old.is_active is distinct from new.is_active then
      perform app.raise('forbidden');
    end if;
  end if;
  return new;
end;
$$;
create trigger product_variants_company_wide before update on public.product_variants
  for each row execute function app.guard_company_catalog();
create trigger product_models_company_wide before update on public.product_models
  for each row execute function app.guard_company_catalog();

-- Refunds go back the way the customer paid, even if that method is no longer offered at the till
-- (same as 0014 otherwise; "never more than was paid that way" already proves the method was used).
create or replace function app.record_refunds(p_org uuid, p_sale_id uuid, p_return_id uuid, p_refunds jsonb, p_expected numeric)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_pay jsonb;
  v_amount numeric;
  v_method public.payment_methods;
  v_total numeric := 0;
begin
  if jsonb_typeof(p_refunds) is distinct from 'array' or jsonb_array_length(p_refunds) not between 1 and 5 then
    perform app.raise('invalid_input');
  end if;
  for v_pay in select * from jsonb_array_elements(p_refunds) loop
    v_amount := (v_pay ->> 'amount')::numeric;
    if v_amount is null or v_amount <= 0 or round(v_amount, 2) <> v_amount or length(coalesce(v_pay ->> 'reference', '')) > 120 then
      perform app.raise('invalid_input');
    end if;
    select * into v_method from public.payment_methods where id = (v_pay ->> 'method_id')::uuid;
    if not found or v_method.organization_id <> p_org then perform app.raise('forbidden'); end if;
    insert into public.payments (organization_id, sale_id, return_id, method_id, kind, amount, reference, created_by)
    values (p_org, p_sale_id, p_return_id, v_method.id, 'REFUND', v_amount, nullif(trim(v_pay ->> 'reference'), ''), auth.uid());
    v_total := v_total + v_amount;
    if (select coalesce(sum(case when kind = 'REFUND' then -amount else amount end), 0)
          from public.payments where sale_id = p_sale_id and method_id = v_method.id) < 0 then
      perform app.raise('refund_exceeds_payment');
    end if;
  end loop;
  if v_total <> p_expected then perform app.raise('payment_mismatch'); end if;
end;
$$;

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

-- Import: a dual-SIM row missing its second IMEI says so, instead of "described differently" (same function otherwise).
create or replace function public.import_opening_stock(p_rows jsonb, p_commit boolean, p_file_name text, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_can_catalog boolean := app.has_permission_anywhere('catalog.manage');
  v_hash text;
  v_existing public.import_batches;
  v_errors jsonb[] := '{}';
  v_ok jsonb[] := '{}';
  v_mode boolean;
  v_stock record;
  v_constraint text;
  v_branches jsonb := '{}'; -- branch code -> {id, ok}: looked up once per code, not once per row
  v_bal_key text;
  v_bal_qty int := 0;
  v_r jsonb;
  v_i bigint;
  v_line int;
  v_before int;
  v_code text;
  v_branch uuid;
  v_sku text;
  v_tr_raw text;
  v_tr_in text;
  v_var_id uuid;
  v_tracking text;
  v_imei_count int;
  v_new boolean;
  v_brand text;
  v_model text;
  v_price numeric;
  v_ram numeric;
  v_storage numeric;
  v_def jsonb;
  v_qty_raw text;
  v_qty numeric;
  v_cost_raw text;
  v_cost numeric;
  v_field text;
  v_raw text;
  v_norm text;
  v_imeis jsonb;
  v_units int := 0;
  v_devices int := 0;
  v_no_cost int := 0;
  v_adds int := 0;
  v_report jsonb;
  v_batch uuid := gen_random_uuid();
  v_variants jsonb := '{}';
  v_brand_id uuid;
  v_model_id uuid;
  v_inv public.branch_inventory;
  v_avg numeric;
  v_device uuid;
begin
  if v_org is null or not app.has_permission_anywhere('inventory.adjust') then perform app.raise('forbidden'); end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 5000
     or length(coalesce(p_file_name, '')) not between 1 and 200
     or (p_commit and (p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100)) then
    perform app.raise('invalid_input');
  end if;
  v_hash := md5(p_rows::text);
  if p_commit then
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':import:' || p_idempotency_key, 0));
    select * into v_existing from public.import_batches where organization_id = v_org and idempotency_key = p_idempotency_key;
    if found then
      if v_existing.payload_hash = v_hash then return v_existing.report; end if;
      perform app.raise('idempotency_key_reused');
    end if;
  end if;

  -- Per-call scratch: IMEIs used in this file, new SKU definitions, and whether each balance is costed.
  create temp table if not exists import_seen (imei text primary key) on commit drop;
  create temp table if not exists import_defs (sku text primary key, def jsonb not null) on commit drop;
  create temp table if not exists import_cost (balance text primary key, costed boolean not null) on commit drop;
  truncate pg_temp.import_seen, pg_temp.import_defs, pg_temp.import_cost;

  -- The exact same file imported before (with another key, e.g. after reloading the page) would double stock.
  select * into v_existing from public.import_batches where organization_id = v_org and payload_hash = v_hash order by created_at desc limit 1;
  if found then
    v_errors := array_append(v_errors, jsonb_build_object('line', 1, 'field', 'file', 'message',
                  format('This exact file was already imported on %s by %s.',
                         to_char(v_existing.created_at at time zone 'Asia/Dubai', 'DD Mon YYYY HH24:MI'),
                         coalesce((select nullif(full_name, '') from public.profiles where id = v_existing.created_by), 'a colleague'))));
  end if;

  -- Validate every row -------------------------------------------------------------------------------------------
  for v_r, v_i in select value, ordinality from jsonb_array_elements(p_rows) with ordinality loop
    if jsonb_typeof(v_r) <> 'object' then perform app.raise('invalid_input'); end if;
    v_line := case when app.try_numeric(v_r ->> 'line') between 1 and 1000000 then app.try_numeric(v_r ->> 'line')::int else v_i::int + 1 end;
    v_before := cardinality(v_errors);

    -- Branch
    v_code := upper(trim(coalesce(v_r ->> 'branch_code', '')));
    if v_code <> '' and not v_branches ? v_code then
      select id into v_branch from public.branches where organization_id = v_org and upper(code) = v_code and is_active;
      v_branches := v_branches || jsonb_build_object(v_code, jsonb_build_object('id', v_branch,
                                   'ok', v_branch is not null and app.has_permission(v_branch, 'inventory.adjust')));
    end if;
    v_branch := (v_branches -> v_code ->> 'id')::uuid;
    if v_code = '' then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'branch_code', 'message', 'Enter a branch code.'));
    elsif v_branch is null then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'branch_code', 'message', 'No branch has this code.'));
    elsif not (v_branches -> v_code ->> 'ok')::boolean then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'branch_code', 'message', 'You can''t add stock at this branch.'));
    end if;

    -- Product
    v_sku := trim(coalesce(v_r ->> 'sku', ''));
    v_tr_raw := lower(trim(coalesce(v_r ->> 'tracking', '')));
    v_tr_in := case v_tr_raw when '' then null when 'serialized' then 'SERIALIZED' when 'serialised' then 'SERIALIZED'
                              when 'quantity' then 'QUANTITY' when 'qty' then 'QUANTITY' end;
    if v_tr_raw <> '' and v_tr_in is null then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'tracking', 'message', 'Use serialized or quantity.'));
    end if;
    v_var_id := null; v_tracking := null; v_imei_count := null; v_mode := null;
    select id, tracking_method::text, imei_count, is_active into v_var_id, v_tracking, v_imei_count, v_mode
      from public.product_variants where organization_id = v_org and sku = v_sku;
    v_new := v_var_id is null;
    if v_sku !~ '^\S{1,64}$' then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'sku', 'message', 'Enter a SKU (no spaces, up to 64 characters).'));
    elsif not v_new and not v_mode then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'sku', 'message', 'This product is archived: reactivate it before adding stock.'));
      v_tracking := null;
    elsif not v_new then
      if v_tr_in is not null and v_tr_in <> v_tracking then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'tracking', 'message',
                      format('This SKU is already tracked by %s.', lower(v_tracking))));
      end if;
    else
      v_brand := nullif(trim(v_r ->> 'brand'), '');
      v_model := nullif(trim(v_r ->> 'model'), '');
      v_price := app.try_numeric(v_r ->> 'price');
      if v_brand is null and v_model is null and v_tr_raw = '' and nullif(trim(v_r ->> 'price'), '') is null then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'sku', 'message',
                      'Unknown SKU. To add a new product, fill in brand, model, tracking and price.'));
      else
        if v_brand is null or length(v_brand) > 80 then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'brand', 'message', 'Enter the brand (up to 80 characters).'));
        end if;
        if v_model is null or length(v_model) > 120 then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'model', 'message', 'Enter the model (up to 120 characters).'));
        end if;
        if v_tr_raw = '' then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'tracking', 'message', 'Enter serialized or quantity.'));
        end if;
        if v_price is null or v_price < 0 or v_price > 10000000 then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'price', 'message', 'Enter a selling price.'));
        end if;
        v_ram := app.try_numeric(v_r ->> 'ram_gb');
        if nullif(trim(v_r ->> 'ram_gb'), '') is not null and (v_ram is null or v_ram <> trunc(v_ram) or v_ram not between 1 and 1024) then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'ram_gb', 'message', 'Enter RAM in whole GB, or leave it blank.'));
        end if;
        v_storage := app.try_numeric(v_r ->> 'storage_gb');
        if nullif(trim(v_r ->> 'storage_gb'), '') is not null and (v_storage is null or v_storage <> trunc(v_storage) or v_storage not between 1 and 16384) then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'storage_gb', 'message', 'Enter storage in whole GB, or leave it blank.'));
        end if;
        if not v_can_catalog then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'sku', 'message',
                        'Only someone who can manage the catalog can add new products.'));
        end if;
        v_tracking := v_tr_in;
        v_imei_count := case when nullif(trim(v_r ->> 'imei2'), '') is not null then 2 else 1 end;
        -- A dual-SIM SKU is defined by its first row; later rows are told exactly which IMEI is missing or extra.
        if v_tracking = 'SERIALIZED' and (select (def ->> 'imei_count')::int from pg_temp.import_defs where sku = v_sku) is distinct from null
           and (select (def ->> 'imei_count')::int from pg_temp.import_defs where sku = v_sku) <> v_imei_count then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'imei2', 'message',
                        case when v_imei_count = 1 then 'This model has two IMEIs on an earlier row: add imei2.'
                             else 'This model has one IMEI on an earlier row: leave imei2 blank.' end));
          v_imei_count := (select (def ->> 'imei_count')::int from pg_temp.import_defs where sku = v_sku);
        end if;
        v_def := jsonb_build_object('brand', v_brand, 'model', v_model, 'tracking', v_tracking, 'price', round(v_price, 2),
                                    'ram_gb', v_ram::int, 'storage_gb', v_storage::int, 'color', nullif(trim(v_r ->> 'color'), ''),
                                    'imei_count', case when v_tracking = 'SERIALIZED' then v_imei_count else 0 end);
        insert into pg_temp.import_defs values (v_sku, v_def) on conflict (sku) do nothing;
        if (select def from pg_temp.import_defs where sku = v_sku) <> v_def then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'sku', 'message', 'This new SKU is described differently on an earlier row.'));
        end if;
      end if;
    end if;

    -- Quantity, IMEIs and cost
    v_qty_raw := nullif(trim(v_r ->> 'quantity'), '');
    v_qty := app.try_numeric(v_qty_raw);
    v_imeis := '{}';
    if v_tracking = 'SERIALIZED' and v_imei_count = 0 then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'imei', 'message',
                    'This product is tracked without IMEIs: add it by receiving instead.'));
    elsif v_tracking = 'SERIALIZED' then
      if v_qty_raw is not null and v_qty is distinct from 1 then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'quantity', 'message', 'Each phone is its own row: leave quantity blank or 1.'));
      end if;
      v_qty := 1;
      foreach v_field in array array['imei', 'imei2'] loop
        v_raw := nullif(trim(v_r ->> v_field), '');
        if v_raw is null then
          if v_field = 'imei' then
            v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'imei', 'message', 'Phones need their IMEI.'));
          end if;
          continue;
        end if;
        v_norm := regexp_replace(v_raw, '[\s-]', '', 'g');
        if v_raw ~* 'e\+' then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', v_field, 'message',
                        'Excel turned this IMEI into a number. Format the column as Text and export again.'));
        elsif not app.imei_valid(v_norm) then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', v_field, 'message', 'Not a valid IMEI (15 digits).'));
        elsif exists (select 1 from pg_temp.import_seen where imei = v_norm) then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', v_field, 'message', 'This IMEI is on an earlier row.'));
        elsif exists (select 1 from public.device_identifiers where organization_id = v_org and type = 'IMEI' and value = v_norm) then
          v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', v_field, 'message', 'This IMEI is already in stock.'));
        else
          insert into pg_temp.import_seen values (v_norm);
          v_imeis := v_imeis || jsonb_build_object(v_field, v_norm);
        end if;
      end loop;
      if not v_new and v_imei_count = 2 and nullif(trim(v_r ->> 'imei2'), '') is null then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'imei2', 'message', 'This model has two IMEIs: add imei2.'));
      elsif not v_new and v_imei_count <> 2 and nullif(trim(v_r ->> 'imei2'), '') is not null then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'imei2', 'message', 'This model has one IMEI: leave imei2 blank.'));
      end if;
    elsif v_tracking = 'QUANTITY' then
      if v_qty is null or v_qty <> trunc(v_qty) or v_qty not between 1 and 100000 then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'quantity', 'message', 'Enter a whole number from 1 to 100,000.'));
      end if;
      if nullif(trim(coalesce(v_r ->> 'imei', '') || coalesce(v_r ->> 'imei2', '')), '') is not null then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'imei', 'message', 'This product is counted, not tracked by IMEI: leave IMEI blank.'));
      end if;
    end if;
    v_cost_raw := nullif(trim(v_r ->> 'unit_cost'), '');
    v_cost := app.try_numeric(v_cost_raw);
    if v_cost_raw is not null and (v_cost is null or v_cost < 0 or v_cost > 10000000) then
      v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'unit_cost', 'message', 'Enter a cost of 0 or more, or leave it blank.'));
    end if;

    -- A counted product's balance is either costed or not: cost-less units never silently take others' cost.
    if cardinality(v_errors) = v_before and v_tracking = 'QUANTITY' then
      select bi.on_hand, ic.avg_unit_cost into v_stock from public.branch_inventory bi
        left join public.inventory_costs ic on ic.branch_inventory_id = bi.id
       where bi.branch_id = v_branch and bi.variant_id = v_var_id;
      insert into pg_temp.import_cost
      values (v_branch || ':' || v_sku, case when coalesce(v_stock.on_hand, 0) > 0 then v_stock.avg_unit_cost is not null else v_cost is not null end)
      on conflict (balance) do nothing;
      if (select costed from pg_temp.import_cost where balance = v_branch || ':' || v_sku) <> (v_cost is not null) then
        v_errors := array_append(v_errors, jsonb_build_object('line', v_line, 'field', 'unit_cost', 'message',
                      case when v_cost is null then 'Other units of this product at this branch have a cost: enter this row''s unit cost.'
                           else 'Other units of this product at this branch have no cost: leave it blank on every row, or cost every row.' end));
      end if;
    end if;

    if cardinality(v_errors) = v_before then
      v_ok := array_append(v_ok, jsonb_build_object('line', v_line, 'branch_id', v_branch, 'sku', v_sku, 'variant_id', v_var_id, 'tracking', v_tracking,
                                         'qty', v_qty::int, 'cost', round(v_cost, 4), 'imei', v_imeis ->> 'imei', 'imei2', v_imeis ->> 'imei2'));
      v_units := v_units + v_qty::int;
      v_devices := v_devices + case when v_tracking = 'SERIALIZED' then 1 else 0 end;
      v_no_cost := v_no_cost + case when v_cost is null then 1 else 0 end;
      v_adds := v_adds + case when exists (select 1 from public.branch_inventory
                                           where branch_id = v_branch and variant_id = v_var_id and on_hand > 0) then 1 else 0 end;
    end if;
  end loop;

  v_report := jsonb_build_object(
    'row_count', jsonb_array_length(p_rows),
    'error_count', cardinality(v_errors),
    'errors', (select coalesce(jsonb_agg(e), '[]') from (select e from unnest(v_errors) e limit 1000) x),
    'new_skus', (select count(distinct o ->> 'sku') from unnest(v_ok) o where o ->> 'variant_id' is null),
    'units', v_units, 'devices', v_devices, 'without_cost', v_no_cost, 'adds_to_existing', v_adds,
    'committed', false, 'batch_id', null);
  if not p_commit or cardinality(v_errors) > 0 then return v_report; end if;

  -- Commit: new products first, then one opening movement per row (per phone) ---------------------------------------
  for v_sku, v_def in select d.sku, d.def from pg_temp.import_defs d
                      where d.sku in (select o ->> 'sku' from unnest(v_ok) o where o ->> 'variant_id' is null) order by d.sku loop
    select id into v_brand_id from public.brands where organization_id = v_org and lower(name) = lower(v_def ->> 'brand');
    if v_brand_id is null then
      insert into public.brands (organization_id, name) values (v_org, v_def ->> 'brand') returning id into v_brand_id;
    end if;
    select id into v_model_id from public.product_models
     where organization_id = v_org and brand_id = v_brand_id and lower(name) = lower(v_def ->> 'model');
    if v_model_id is null then
      insert into public.product_models (organization_id, brand_id, name) values (v_org, v_brand_id, v_def ->> 'model') returning id into v_model_id;
    end if;
    insert into public.product_variants (organization_id, model_id, sku, ram_gb, storage_gb, color, tracking_method, default_price, imei_count)
    values (v_org, v_model_id, v_sku, (v_def ->> 'ram_gb')::int, (v_def ->> 'storage_gb')::int, v_def ->> 'color',
            (v_def ->> 'tracking')::public.tracking_method, (v_def ->> 'price')::numeric, (v_def ->> 'imei_count')::smallint)
    returning id into v_var_id;
    v_variants := v_variants || jsonb_build_object(v_sku, v_var_id);
    v_brand_id := null; v_model_id := null;
  end loop;

  -- Lock balances in a fixed order (branch, SKU) so two imports can't deadlock each other.
  for v_r in select o from unnest(v_ok) o order by o ->> 'branch_id', o ->> 'sku', (o ->> 'line')::int loop
    v_var_id := coalesce((v_r ->> 'variant_id')::uuid, (v_variants ->> (v_r ->> 'sku'))::uuid);
    if v_bal_key is distinct from (v_r ->> 'branch_id') || ':' || v_var_id then
      if v_bal_key is not null then
        update public.branch_inventory set on_hand = on_hand + v_bal_qty, updated_at = now() where id = v_inv.id;
      end if;
      v_bal_key := (v_r ->> 'branch_id') || ':' || v_var_id;
      v_bal_qty := 0;
      v_inv := app.lock_balance(v_org, (v_r ->> 'branch_id')::uuid, v_var_id);
    end if;
    v_cost := (v_r ->> 'cost')::numeric;
    v_qty := (v_r ->> 'qty')::int;
    v_device := null;
    if v_r ->> 'tracking' = 'SERIALIZED' then
      insert into public.device_units (organization_id, variant_id, branch_id) values (v_org, v_var_id, v_inv.branch_id) returning id into v_device;
      insert into public.device_identifiers (organization_id, device_unit_id, type, value)
      select v_org, v_device, 'IMEI', x from unnest(array[v_r ->> 'imei', v_r ->> 'imei2']) x where x is not null;
      if v_cost is not null then
        insert into public.device_unit_costs (device_unit_id, organization_id, acquisition_cost) values (v_device, v_org, round(v_cost, 2));
      end if;
    elsif v_cost is not null then
      -- Weighted average, as receiving does; unknown prior cost counts as this row's cost.
      select avg_unit_cost into v_avg from public.inventory_costs where branch_inventory_id = v_inv.id;
      insert into public.inventory_costs (branch_inventory_id, organization_id, avg_unit_cost)
      values (v_inv.id, v_org, round(((v_inv.on_hand + v_bal_qty) * coalesce(v_avg, v_cost) + v_qty * v_cost) / (v_inv.on_hand + v_bal_qty + v_qty), 4))
      on conflict (branch_inventory_id) do update set avg_unit_cost = excluded.avg_unit_cost, updated_at = now();
    end if;
    v_bal_qty := v_bal_qty + v_qty::int;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
    values (v_org, v_inv.branch_id, v_var_id, v_device, 'OPENING', v_qty, 'import', v_batch, auth.uid(),
            left(format('Opening stock import: %s, row %s', p_file_name, v_r ->> 'line'), 500));
  end loop;

  update public.branch_inventory set on_hand = on_hand + v_bal_qty, updated_at = now() where id = v_inv.id; -- last group
  v_report := v_report || jsonb_build_object('committed', true, 'batch_id', v_batch);
  insert into public.import_batches (id, organization_id, idempotency_key, payload_hash, file_name, row_count, report, created_by)
  values (v_batch, v_org, p_idempotency_key, v_hash, p_file_name, jsonb_array_length(p_rows), v_report, auth.uid());
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'import_opening_stock', 'import_batch', v_batch, v_report - 'errors' || jsonb_build_object('file_name', p_file_name));
  return v_report;
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint like 'device_identifiers%' then perform app.raise('duplicate_identifier'); end if; -- IMEI added meanwhile
    raise;
end;
$$;
