-- 0013: returns, same-day voids and quarantine release (blueprint §8). History is never deleted: every
-- correction is a new record with reversing movements and refund payments. Returned stock waits in quarantine.

create table public.sale_returns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sale_id uuid not null,
  branch_id uuid not null,
  reason text not null,
  refund_total numeric(12,2) not null default 0,
  idempotency_key text not null,
  payload_hash text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  unique (organization_id, id),
  foreign key (organization_id, sale_id) references public.sales (organization_id, id)
);

create table public.sale_return_items (
  organization_id uuid not null,
  return_id uuid not null,
  sale_item_id uuid not null,
  quantity int not null check (quantity > 0),
  primary key (return_id, sale_item_id),
  foreign key (organization_id, return_id) references public.sale_returns (organization_id, id) on delete cascade,
  foreign key (organization_id, sale_item_id) references public.sale_items (organization_id, id)
);

alter table public.payments
  add constraint payments_return_fk foreign key (organization_id, return_id) references public.sale_returns (organization_id, id);
alter table public.sales add column void_idempotency_key text;

create table public.quarantine_releases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid not null,
  variant_id uuid not null,
  device_unit_id uuid,
  quantity int not null check (quantity > 0),
  restocked boolean not null,
  reason text not null,
  idempotency_key text not null,
  payload_hash text not null,
  actor_id uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

alter table public.sale_returns enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.quarantine_releases enable row level security;
grant select on public.sale_returns, public.sale_return_items, public.quarantine_releases to authenticated;
create policy sale_returns_select on public.sale_returns for select to authenticated using (app.can_view_sale(sale_id));
create policy sale_return_items_select on public.sale_return_items for select to authenticated
  using (exists (select 1 from public.sale_returns r where r.id = return_id and app.can_view_sale(r.sale_id)));
create policy quarantine_releases_select on public.quarantine_releases for select to authenticated
  using (app.has_permission(branch_id, 'inventory.view'));

-- Record refund payments for a sale/return; their total must equal p_expected.
create function app.record_refunds(p_org uuid, p_sale_id uuid, p_return_id uuid, p_refunds jsonb, p_expected numeric)
returns void
language plpgsql
security definer
set search_path = ''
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
    if not found or v_method.organization_id <> p_org or not v_method.is_active then perform app.raise('forbidden'); end if;
    insert into public.payments (organization_id, sale_id, return_id, method_id, kind, amount, reference, created_by)
    values (p_org, p_sale_id, p_return_id, v_method.id, 'REFUND', v_amount, nullif(trim(v_pay ->> 'reference'), ''), auth.uid());
    v_total := v_total + v_amount;
  end loop;
  if v_total <> p_expected then perform app.raise('payment_mismatch'); end if;
end;
$$;

create function public.process_return(p_sale_id uuid, p_items jsonb, p_refunds jsonb, p_reason text, p_idempotency_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_sale public.sales;
  v_existing public.sale_returns;
  v_hash text;
  v_return uuid;
  v_item jsonb;
  v_line public.sale_items;
  v_qty int;
  v_refund numeric := 0;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_org is null or not found or v_sale.organization_id <> v_org or not app.has_permission(v_sale.branch_id, 'sales.return') then
    perform app.raise('forbidden');
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 500
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    perform app.raise('invalid_input');
  end if;
  v_hash := md5(concat_ws('|', p_sale_id, p_items::text, p_refunds::text, trim(p_reason)));
  select * into v_existing from public.sale_returns where organization_id = v_org and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash = v_hash then return v_existing.id; end if;
    perform app.raise('idempotency_key_reused');
  end if;
  if v_sale.status <> 'COMPLETED' then perform app.raise('return_exceeds_sale'); end if;

  insert into public.sale_returns (organization_id, sale_id, branch_id, reason, idempotency_key, payload_hash, created_by)
  values (v_org, p_sale_id, v_sale.branch_id, trim(p_reason), p_idempotency_key, v_hash, auth.uid())
  returning id into v_return;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::int;
    select * into v_line from public.sale_items where id = (v_item ->> 'sale_item_id')::uuid and sale_id = p_sale_id for update;
    if not found or v_qty is null or v_qty <= 0 then perform app.raise('invalid_input'); end if;
    if v_qty > v_line.quantity - v_line.returned_quantity then perform app.raise('return_exceeds_sale'); end if;

    update public.sale_items set returned_quantity = returned_quantity + v_qty where id = v_line.id;
    insert into public.sale_return_items (organization_id, return_id, sale_item_id, quantity) values (v_org, v_return, v_line.id, v_qty);
    v_refund := v_refund + round(v_line.gross_amount * v_qty / v_line.quantity, 2);

    -- Back into the selling branch, held in quarantine until inspected.
    insert into public.branch_inventory (organization_id, branch_id, variant_id)
    values (v_org, v_sale.branch_id, v_line.variant_id) on conflict (branch_id, variant_id) do nothing;
    update public.branch_inventory
       set on_hand = on_hand + v_qty, quarantined = quarantined + v_qty, updated_at = now()
     where branch_id = v_sale.branch_id and variant_id = v_line.variant_id;
    if v_line.device_unit_id is not null then
      update public.device_units set status = 'QUARANTINE', branch_id = v_sale.branch_id, updated_at = now() where id = v_line.device_unit_id;
    end if;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
    values (v_org, v_sale.branch_id, v_line.variant_id, v_line.device_unit_id, 'RETURN', v_qty, 'sale_return', v_return, auth.uid(), trim(p_reason));
  end loop;

  perform app.record_refunds(v_org, p_sale_id, v_return, p_refunds, v_refund);
  update public.sale_returns set refund_total = v_refund where id = v_return;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason, after)
  values (v_org, auth.uid(), 'process_return', 'sale', p_sale_id, trim(p_reason), jsonb_build_object('return_id', v_return, 'refund_total', v_refund));
  return v_return;
exception
  when invalid_text_representation or numeric_value_out_of_range then
    perform app.raise('invalid_input');
end;
$$;

create function public.void_sale(p_sale_id uuid, p_reason text, p_idempotency_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_sale public.sales;
  v_line public.sale_items;
  v_pay public.payments;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_org is null or not found or v_sale.organization_id <> v_org or not app.has_permission(v_sale.branch_id, 'sales.void') then
    perform app.raise('forbidden');
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 500
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    perform app.raise('invalid_input');
  end if;
  if v_sale.status = 'VOIDED' and v_sale.void_idempotency_key = p_idempotency_key then return v_sale.id; end if;
  -- Voids are for same-day mistakes only; anything else is a return.
  if v_sale.status <> 'COMPLETED'
     or (v_sale.created_at at time zone 'Asia/Dubai')::date <> (now() at time zone 'Asia/Dubai')::date
     or exists (select 1 from public.sale_items where sale_id = p_sale_id and returned_quantity > 0) then
    perform app.raise('sale_not_voidable');
  end if;

  for v_line in select * from public.sale_items where sale_id = p_sale_id order by id loop
    update public.branch_inventory set on_hand = on_hand + v_line.quantity, updated_at = now()
     where branch_id = v_sale.branch_id and variant_id = v_line.variant_id;
    if v_line.device_unit_id is not null then
      update public.device_units set status = 'IN_STOCK', updated_at = now() where id = v_line.device_unit_id;
    end if;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
    values (v_org, v_sale.branch_id, v_line.variant_id, v_line.device_unit_id, 'VOID', v_line.quantity, 'sale_void', p_sale_id, auth.uid(), trim(p_reason));
  end loop;
  for v_pay in select * from public.payments where sale_id = p_sale_id and kind = 'SALE' loop
    insert into public.payments (organization_id, sale_id, method_id, kind, amount, reference, created_by)
    values (v_org, p_sale_id, v_pay.method_id, 'REFUND', v_pay.amount, 'VOID ' || coalesce(v_pay.reference, ''), auth.uid());
  end loop;
  update public.sales
     set status = 'VOIDED', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason), void_idempotency_key = p_idempotency_key
   where id = p_sale_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason, before, after)
  values (v_org, auth.uid(), 'void_sale', 'sale', p_sale_id, trim(p_reason),
          jsonb_build_object('status', 'COMPLETED'), jsonb_build_object('status', 'VOIDED', 'gross_total', v_sale.gross_total));
  return p_sale_id;
end;
$$;

create function public.release_quarantine(
  p_branch_id uuid,
  p_variant_id uuid,
  p_device_unit_id uuid,
  p_quantity int,
  p_restock boolean,
  p_reason text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_variant public.product_variants;
  v_device public.device_units;
  v_inv public.branch_inventory;
  v_existing public.quarantine_releases;
  v_hash text;
  v_id uuid;
begin
  if v_org is null or p_branch_id is null or not app.has_permission(p_branch_id, 'inventory.adjust') then perform app.raise('forbidden'); end if;
  select * into v_variant from public.product_variants where id = p_variant_id;
  if not found or v_variant.organization_id <> v_org then perform app.raise('forbidden'); end if;
  if p_quantity is null or p_quantity < 1 or p_restock is null or p_reason is null or length(trim(p_reason)) not between 3 and 500
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or (v_variant.tracking_method = 'SERIALIZED' and (p_device_unit_id is null or p_quantity <> 1))
     or (v_variant.tracking_method = 'QUANTITY' and p_device_unit_id is not null) then
    perform app.raise('invalid_input');
  end if;
  v_hash := md5(concat_ws('|', p_branch_id, p_variant_id, p_device_unit_id, p_quantity, p_restock, trim(p_reason)));
  select * into v_existing from public.quarantine_releases where organization_id = v_org and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash = v_hash then return v_existing.id; end if;
    perform app.raise('idempotency_key_reused');
  end if;

  select * into v_inv from public.branch_inventory where branch_id = p_branch_id and variant_id = p_variant_id for update;
  if not found or v_inv.quarantined < p_quantity then perform app.raise('insufficient_stock'); end if;
  if p_device_unit_id is not null then
    select * into v_device from public.device_units where id = p_device_unit_id for update;
    if not found or v_device.organization_id <> v_org or v_device.branch_id <> p_branch_id
       or v_device.variant_id <> p_variant_id or v_device.status <> 'QUARANTINE' then
      perform app.raise('device_unavailable');
    end if;
    update public.device_units set status = case when p_restock then 'IN_STOCK' else 'WRITTEN_OFF' end::public.device_status,
                                   updated_at = now()
     where id = p_device_unit_id;
  end if;

  insert into public.quarantine_releases (organization_id, branch_id, variant_id, device_unit_id, quantity, restocked, reason,
                                          idempotency_key, payload_hash, actor_id)
  values (v_org, p_branch_id, p_variant_id, p_device_unit_id, p_quantity, p_restock, trim(p_reason), p_idempotency_key, v_hash, auth.uid())
  returning id into v_id;

  if p_restock then
    update public.branch_inventory set quarantined = quarantined - p_quantity, updated_at = now() where id = v_inv.id;
  else
    update public.branch_inventory
       set on_hand = on_hand - p_quantity, quarantined = quarantined - p_quantity, updated_at = now()
     where id = v_inv.id;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
    values (v_org, p_branch_id, p_variant_id, p_device_unit_id, 'ADJUSTMENT', -p_quantity, 'quarantine_release', v_id, auth.uid(), trim(p_reason));
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason, after)
  values (v_org, auth.uid(), case when p_restock then 'quarantine_restock' else 'quarantine_write_off' end, 'quarantine_release', v_id,
          trim(p_reason), jsonb_build_object('variant_id', p_variant_id, 'device_unit_id', p_device_unit_id, 'quantity', p_quantity));
  return v_id;
end;
$$;

grant execute on function
  public.process_return(uuid, jsonb, jsonb, text, text),
  public.void_sale(uuid, text, text),
  public.release_quarantine(uuid, uuid, uuid, int, boolean, text, text)
to authenticated;
