-- 0015: stock transfers between branches (blueprint §9).
-- REQUESTED -> APPROVED (reserved at source) -> DISPATCHED (left source, in transit, sellable nowhere)
-- -> PARTIALLY_RECEIVED* -> RECEIVED; or CANCELLED before dispatch; or CLOSED (remainder returned or written off).

create type public.transfer_status as enum ('REQUESTED', 'APPROVED', 'DISPATCHED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED', 'CLOSED');

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number bigint not null,
  from_branch_id uuid not null,
  to_branch_id uuid not null,
  status public.transfer_status not null default 'REQUESTED',
  note text check (length(note) <= 500),
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  approved_by uuid, approved_at timestamptz,
  dispatched_by uuid, dispatched_at timestamptz, dispatch_key text,
  cancelled_by uuid, cancelled_at timestamptz, cancel_reason text,
  closed_by uuid, closed_at timestamptz, close_reason text, returned_to_source boolean,
  idempotency_key text not null,
  payload_hash text not null,
  check (from_branch_id <> to_branch_id),
  unique (organization_id, number),
  unique (organization_id, idempotency_key),
  unique (organization_id, id),
  foreign key (organization_id, from_branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, to_branch_id) references public.branches (organization_id, id)
);

create table public.stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  transfer_id uuid not null,
  variant_id uuid not null,
  quantity_requested int not null check (quantity_requested > 0),
  quantity_dispatched int not null default 0,
  quantity_received int not null default 0,
  unit_cost numeric(12,4), -- source average at dispatch; the cost these units carry wherever they end up
  check (quantity_received >= 0 and quantity_received <= quantity_dispatched and quantity_dispatched <= quantity_requested),
  unique (transfer_id, variant_id),
  unique (organization_id, id),
  foreign key (organization_id, transfer_id) references public.stock_transfers (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

create table public.stock_transfer_devices (
  organization_id uuid not null,
  transfer_id uuid not null,
  item_id uuid not null,
  device_unit_id uuid not null,
  received boolean not null default false,
  primary key (transfer_id, device_unit_id),
  foreign key (organization_id, item_id) references public.stock_transfer_items (organization_id, id) on delete cascade,
  foreign key (organization_id, device_unit_id) references public.device_units (organization_id, id)
);

create index stock_transfers_from_idx on public.stock_transfers (from_branch_id, requested_at desc);
create index stock_transfers_to_idx on public.stock_transfers (to_branch_id, requested_at desc);
create index stock_transfer_devices_item_idx on public.stock_transfer_devices (item_id);

create table public.transfer_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  transfer_id uuid not null,
  idempotency_key text not null,
  payload_hash text not null,
  received_by uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, transfer_id) references public.stock_transfers (organization_id, id) on delete cascade
);

create function app.can_view_transfer(p_transfer_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.stock_transfers t
                 where t.id = p_transfer_id and t.organization_id = app.current_org_id()
                   and (app.has_permission(t.from_branch_id, 'inventory.view') or app.has_permission(t.to_branch_id, 'inventory.view')))
$$;
grant execute on function app.can_view_transfer(uuid) to authenticated;

alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;
alter table public.stock_transfer_devices enable row level security;
alter table public.transfer_receipts enable row level security;
grant select on public.stock_transfers, public.stock_transfer_items, public.stock_transfer_devices, public.transfer_receipts to authenticated;
create policy stock_transfers_select on public.stock_transfers for select to authenticated using (app.can_view_transfer(id));
create policy stock_transfer_items_select on public.stock_transfer_items for select to authenticated using (app.can_view_transfer(transfer_id));
create policy stock_transfer_devices_select on public.stock_transfer_devices for select to authenticated using (app.can_view_transfer(transfer_id));
create policy transfer_receipts_select on public.transfer_receipts for select to authenticated using (app.can_view_transfer(transfer_id));

-- Names of the company's branches, to choose the other end of a transfer (no stock or staff data).
create function public.company_branches()
returns table (id uuid, code text, name text)
language sql stable security definer set search_path = ''
as $$
  select b.id, b.code, b.name from public.branches b
  where b.organization_id = app.current_org_id() and b.is_active and app.current_org_id() is not null
  order by b.code
$$;

-- Lock a branch balance row, creating it on first use.
create function app.lock_balance(p_org uuid, p_branch uuid, p_variant uuid)
returns public.branch_inventory language plpgsql security definer set search_path = ''
as $$
declare v public.branch_inventory;
begin
  insert into public.branch_inventory (organization_id, branch_id, variant_id) values (p_org, p_branch, p_variant)
  on conflict (branch_id, variant_id) do nothing;
  select * into v from public.branch_inventory where branch_id = p_branch and variant_id = p_variant for update;
  return v;
end;
$$;

create function public.request_transfer(p_from uuid, p_to uuid, p_items jsonb, p_note text, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_hash text;
  v_existing public.stock_transfers;
  v_id uuid;
  v_number bigint;
  v_item jsonb;
  v_variant uuid;
  v_qty int;
begin
  if v_org is null or p_from is null or p_to is null or p_from = p_to
     or (select count(*) from public.branches where id in (p_from, p_to) and organization_id = v_org and is_active) <> 2
     or not (app.has_permission(p_from, 'transfers.request') or app.has_permission(p_to, 'transfers.request')) then
    perform app.raise('forbidden');
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50
     or length(coalesce(p_note, '')) > 500 or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or (select count(distinct x ->> 'variant_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    perform app.raise('invalid_input');
  end if;
  v_hash := md5(concat_ws('|', p_from, p_to, p_items::text, coalesce(p_note, '')));
  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':transfer:' || p_idempotency_key, 0));
  select * into v_existing from public.stock_transfers where organization_id = v_org and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash = v_hash then return v_existing.id; end if;
    perform app.raise('idempotency_key_reused');
  end if;

  insert into public.org_sequences (organization_id, name, last_value) values (v_org, 'transfer', 1)
  on conflict (organization_id, name) do update set last_value = public.org_sequences.last_value + 1
  returning last_value into v_number;
  insert into public.stock_transfers (organization_id, number, from_branch_id, to_branch_id, note, requested_by, idempotency_key, payload_hash)
  values (v_org, v_number, p_from, p_to, nullif(trim(p_note), ''), auth.uid(), p_idempotency_key, v_hash)
  returning id into v_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    v_qty := (v_item ->> 'quantity')::int;
    if v_qty is null or v_qty not between 1 and 10000 then perform app.raise('invalid_input'); end if;
    if not exists (select 1 from public.product_variants where id = v_variant and organization_id = v_org) then perform app.raise('forbidden'); end if;
    insert into public.stock_transfer_items (organization_id, transfer_id, variant_id, quantity_requested) values (v_org, v_id, v_variant, v_qty);
  end loop;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'request_transfer', 'stock_transfer', v_id, jsonb_build_object('from', p_from, 'to', p_to, 'items', p_items));
  return v_id;
exception
  when invalid_text_representation or numeric_value_out_of_range then perform app.raise('invalid_input');
end;
$$;

create function public.approve_transfer(p_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_t public.stock_transfers;
  v_item public.stock_transfer_items;
  v_inv public.branch_inventory;
begin
  select * into v_t from public.stock_transfers where id = p_id for update;
  if v_org is null or not found or v_t.organization_id <> v_org or not app.has_permission(v_t.from_branch_id, 'transfers.approve') then
    perform app.raise('forbidden');
  end if;
  if v_t.status = 'APPROVED' then return p_id; end if;
  if v_t.status <> 'REQUESTED' then perform app.raise('transfer_invalid_state'); end if;
  for v_item in select * from public.stock_transfer_items where transfer_id = p_id order by variant_id loop
    v_inv := app.lock_balance(v_org, v_t.from_branch_id, v_item.variant_id);
    if v_inv.on_hand - v_inv.reserved - v_inv.quarantined < v_item.quantity_requested then perform app.raise('insufficient_stock'); end if;
    update public.branch_inventory set reserved = reserved + v_item.quantity_requested, updated_at = now() where id = v_inv.id;
  end loop;
  update public.stock_transfers set status = 'APPROVED', approved_by = auth.uid(), approved_at = now() where id = p_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id) values (v_org, auth.uid(), 'approve_transfer', 'stock_transfer', p_id);
  return p_id;
end;
$$;

create function public.cancel_transfer(p_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_t public.stock_transfers;
  v_item public.stock_transfer_items;
begin
  select * into v_t from public.stock_transfers where id = p_id for update;
  if v_org is null or not found or v_t.organization_id <> v_org
     or not (app.has_permission(v_t.from_branch_id, 'transfers.request') or app.has_permission(v_t.to_branch_id, 'transfers.request')
             or app.has_permission(v_t.from_branch_id, 'transfers.approve')) then
    perform app.raise('forbidden');
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 500 then perform app.raise('invalid_input'); end if;
  if v_t.status not in ('REQUESTED', 'APPROVED') then perform app.raise('transfer_invalid_state'); end if;
  if v_t.status = 'APPROVED' then
    for v_item in select * from public.stock_transfer_items where transfer_id = p_id order by variant_id loop
      perform app.lock_balance(v_org, v_t.from_branch_id, v_item.variant_id);
      update public.branch_inventory set reserved = reserved - v_item.quantity_requested, updated_at = now()
       where branch_id = v_t.from_branch_id and variant_id = v_item.variant_id;
    end loop;
  end if;
  update public.stock_transfers set status = 'CANCELLED', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = trim(p_reason) where id = p_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason)
  values (v_org, auth.uid(), 'cancel_transfer', 'stock_transfer', p_id, trim(p_reason));
  return p_id;
end;
$$;

create function public.dispatch_transfer(p_id uuid, p_devices uuid[], p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_t public.stock_transfers;
  v_item record;
  v_devices uuid[] := coalesce(p_devices, '{}');
  v_used int := 0;
  v_dev public.device_units;
  v_count int;
begin
  select * into v_t from public.stock_transfers where id = p_id for update;
  if v_org is null or not found or v_t.organization_id <> v_org or not app.has_permission(v_t.from_branch_id, 'transfers.dispatch') then
    perform app.raise('forbidden');
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or (select count(distinct d) from unnest(v_devices) d) <> cardinality(v_devices) then
    perform app.raise('invalid_input');
  end if;
  if v_t.dispatch_key = p_idempotency_key then return p_id; end if;
  if v_t.status <> 'APPROVED' then perform app.raise('transfer_invalid_state'); end if;

  for v_item in
    select i.*, v.tracking_method from public.stock_transfer_items i join public.product_variants v on v.id = i.variant_id
    where i.transfer_id = p_id order by i.variant_id
  loop
    perform app.lock_balance(v_org, v_t.from_branch_id, v_item.variant_id);
    if v_item.tracking_method = 'SERIALIZED' then
      v_count := 0;
      for v_dev in select * from public.device_units where id = any (v_devices) and variant_id = v_item.variant_id order by id for update loop
        if v_dev.organization_id <> v_org or v_dev.branch_id <> v_t.from_branch_id or v_dev.status <> 'IN_STOCK' then
          perform app.raise('transfer_device_mismatch');
        end if;
        update public.device_units set status = 'IN_TRANSIT', updated_at = now() where id = v_dev.id;
        insert into public.stock_transfer_devices (organization_id, transfer_id, item_id, device_unit_id) values (v_org, p_id, v_item.id, v_dev.id);
        insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
        values (v_org, v_t.from_branch_id, v_item.variant_id, v_dev.id, 'TRANSFER_OUT', -1, 'stock_transfer', p_id, auth.uid());
        v_count := v_count + 1;
      end loop;
      -- Exactly the requested number of scanned phones of this product.
      if v_count <> v_item.quantity_requested then perform app.raise('transfer_device_mismatch'); end if;
      v_used := v_used + v_count;
    else
      insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
      values (v_org, v_t.from_branch_id, v_item.variant_id, 'TRANSFER_OUT', -v_item.quantity_requested, 'stock_transfer', p_id, auth.uid());
    end if;
    update public.branch_inventory
       set on_hand = on_hand - v_item.quantity_requested, reserved = reserved - v_item.quantity_requested,
           in_transit_out = in_transit_out + v_item.quantity_requested, updated_at = now()
     where branch_id = v_t.from_branch_id and variant_id = v_item.variant_id;
    update public.stock_transfer_items
       set quantity_dispatched = quantity_requested,
           unit_cost = (select ic.avg_unit_cost from public.inventory_costs ic join public.branch_inventory bi on bi.id = ic.branch_inventory_id
                        where bi.branch_id = v_t.from_branch_id and bi.variant_id = v_item.variant_id)
     where id = v_item.id;
  end loop;
  if v_used <> cardinality(v_devices) then perform app.raise('transfer_device_mismatch'); end if; -- a scanned phone isn't on this transfer

  update public.stock_transfers set status = 'DISPATCHED', dispatched_by = auth.uid(), dispatched_at = now(), dispatch_key = p_idempotency_key where id = p_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'dispatch_transfer', 'stock_transfer', p_id, jsonb_build_object('devices', v_devices));
  return p_id;
end;
$$;

create function public.receive_transfer(p_id uuid, p_items jsonb, p_devices uuid[], p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_t public.stock_transfers;
  v_hash text;
  v_existing public.transfer_receipts;
  v_item jsonb;
  v_line public.stock_transfer_items;
  v_qty int;
  v_dest public.branch_inventory;
  v_dest_avg numeric;
  v_dev record;
  v_devices uuid[] := coalesce(p_devices, '{}');
  v_any boolean := false;
begin
  select * into v_t from public.stock_transfers where id = p_id for update;
  if v_org is null or not found or v_t.organization_id <> v_org or not app.has_permission(v_t.to_branch_id, 'transfers.receive') then
    perform app.raise('forbidden');
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    perform app.raise('invalid_input');
  end if;
  v_hash := md5(concat_ws('|', p_id, coalesce(p_items, '[]'::jsonb)::text, v_devices::text));
  select * into v_existing from public.transfer_receipts where organization_id = v_org and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash = v_hash and v_existing.transfer_id = p_id then return p_id; end if;
    perform app.raise('idempotency_key_reused');
  end if;
  if v_t.status not in ('DISPATCHED', 'PARTIALLY_RECEIVED') then perform app.raise('transfer_invalid_state'); end if;
  insert into public.transfer_receipts (organization_id, transfer_id, idempotency_key, payload_hash, received_by)
  values (v_org, p_id, p_idempotency_key, v_hash, auth.uid());

  -- Quantity products: received units become stock at the destination, at the cost they left the source with.
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_qty := (v_item ->> 'quantity')::int;
    select * into v_line from public.stock_transfer_items where id = (v_item ->> 'item_id')::uuid and transfer_id = p_id for update;
    if not found or v_qty is null or v_qty <= 0 or v_qty > v_line.quantity_dispatched - v_line.quantity_received
       or exists (select 1 from public.stock_transfer_devices where item_id = v_line.id) then
      perform app.raise('invalid_input');
    end if;
    v_any := true;
    perform app.lock_balance(v_org, v_t.from_branch_id, v_line.variant_id);
    v_dest := app.lock_balance(v_org, v_t.to_branch_id, v_line.variant_id);
    select avg_unit_cost into v_dest_avg from public.inventory_costs where branch_inventory_id = v_dest.id;
    if v_line.unit_cost is not null then
      insert into public.inventory_costs (branch_inventory_id, organization_id, avg_unit_cost)
      values (v_dest.id, v_org, round((v_dest.on_hand * coalesce(v_dest_avg, v_line.unit_cost) + v_qty * v_line.unit_cost) / (v_dest.on_hand + v_qty), 4))
      on conflict (branch_inventory_id) do update set avg_unit_cost = excluded.avg_unit_cost, updated_at = now();
    end if;
    update public.branch_inventory set on_hand = on_hand + v_qty, updated_at = now() where id = v_dest.id;
    update public.branch_inventory set in_transit_out = in_transit_out - v_qty, updated_at = now()
     where branch_id = v_t.from_branch_id and variant_id = v_line.variant_id;
    update public.stock_transfer_items set quantity_received = quantity_received + v_qty where id = v_line.id;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
    values (v_org, v_t.to_branch_id, v_line.variant_id, 'TRANSFER_IN', v_qty, 'stock_transfer', p_id, auth.uid());
  end loop;

  -- Phones: each scanned device on this transfer that hasn't arrived yet.
  if (select count(distinct d) from unnest(v_devices) d) <> cardinality(v_devices) then perform app.raise('invalid_input'); end if;
  for v_dev in
    select td.*, i.variant_id from public.stock_transfer_devices td join public.stock_transfer_items i on i.id = td.item_id
    where td.transfer_id = p_id and td.device_unit_id = any (v_devices) order by td.device_unit_id for update of td
  loop
    if v_dev.received then perform app.raise('transfer_device_mismatch'); end if;
    v_any := true;
    perform app.lock_balance(v_org, v_t.from_branch_id, v_dev.variant_id);
    v_dest := app.lock_balance(v_org, v_t.to_branch_id, v_dev.variant_id);
    update public.device_units set branch_id = v_t.to_branch_id, status = 'IN_STOCK', updated_at = now() where id = v_dev.device_unit_id;
    update public.stock_transfer_devices set received = true where transfer_id = p_id and device_unit_id = v_dev.device_unit_id;
    update public.branch_inventory set on_hand = on_hand + 1, updated_at = now() where id = v_dest.id;
    update public.branch_inventory set in_transit_out = in_transit_out - 1, updated_at = now()
     where branch_id = v_t.from_branch_id and variant_id = v_dev.variant_id;
    update public.stock_transfer_items set quantity_received = quantity_received + 1 where id = v_dev.item_id;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
    values (v_org, v_t.to_branch_id, v_dev.variant_id, v_dev.device_unit_id, 'TRANSFER_IN', 1, 'stock_transfer', p_id, auth.uid());
  end loop;
  if (select count(*) from public.stock_transfer_devices where transfer_id = p_id and device_unit_id = any (v_devices)) <> cardinality(v_devices) then
    perform app.raise('transfer_device_mismatch'); -- a scanned phone isn't on this transfer
  end if;
  if not v_any then perform app.raise('invalid_input'); end if;

  update public.stock_transfers
     set status = case when exists (select 1 from public.stock_transfer_items where transfer_id = p_id and quantity_received < quantity_dispatched)
                       then 'PARTIALLY_RECEIVED' else 'RECEIVED' end::public.transfer_status
   where id = p_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'receive_transfer', 'stock_transfer', p_id, jsonb_build_object('items', p_items, 'devices', v_devices));
  return p_id;
exception
  when invalid_text_representation or numeric_value_out_of_range then perform app.raise('invalid_input');
end;
$$;

-- Close what never arrived. Only what is physically back at the source counts as returned: counted boxes
-- (p_items: [{item_id, quantity}]) and scanned phones (p_devices). Everything else is written off, as a
-- TRANSFER_IN followed by an ADJUSTMENT, so the loss shows in the source's stock history.
create function public.close_transfer(p_id uuid, p_items jsonb, p_devices uuid[], p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_t public.stock_transfers;
  v_item public.stock_transfer_items;
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_devices uuid[] := coalesce(p_devices, '{}');
  v_rem int;
  v_ret int;
  v_returned int := 0;
  v_src public.branch_inventory;
  v_src_avg numeric;
  v_dev record;
begin
  select * into v_t from public.stock_transfers where id = p_id for update;
  if v_org is null or not found or v_t.organization_id <> v_org or not app.has_permission(v_t.from_branch_id, 'transfers.approve') then
    perform app.raise('forbidden');
  end if;
  if v_t.status = 'CLOSED' then return p_id; end if; -- a retried close changes nothing
  if p_reason is null or length(trim(p_reason)) not between 3 and 500 or jsonb_typeof(v_items) <> 'array'
     or (select count(distinct d) from unnest(v_devices) d) <> cardinality(v_devices)
     or (select count(distinct x ->> 'item_id') from jsonb_array_elements(v_items) x) <> jsonb_array_length(v_items) then
    perform app.raise('invalid_input');
  end if;
  if v_t.status not in ('DISPATCHED', 'PARTIALLY_RECEIVED') then perform app.raise('transfer_invalid_state'); end if;
  -- Counted lines must be quantity products on this transfer, at most what is still outstanding.
  if exists (select 1 from jsonb_array_elements(v_items) x
             left join public.stock_transfer_items i on i.id = (x ->> 'item_id')::uuid and i.transfer_id = p_id
             where i.id is null or (x ->> 'quantity')::int is null or (x ->> 'quantity')::int < 0
                or (x ->> 'quantity')::int > i.quantity_dispatched - i.quantity_received
                or exists (select 1 from public.stock_transfer_devices td where td.item_id = i.id)) then
    perform app.raise('invalid_input');
  end if;
  -- Scanned phones must be on this transfer and not yet received.
  if (select count(*) from public.stock_transfer_devices where transfer_id = p_id and not received and device_unit_id = any (v_devices))
     <> cardinality(v_devices) then
    perform app.raise('transfer_device_mismatch');
  end if;

  for v_item in select * from public.stock_transfer_items where transfer_id = p_id order by variant_id loop
    v_rem := v_item.quantity_dispatched - v_item.quantity_received;
    continue when v_rem = 0;
    v_src := app.lock_balance(v_org, v_t.from_branch_id, v_item.variant_id);
    if exists (select 1 from public.stock_transfer_devices where item_id = v_item.id) then
      v_ret := 0;
      for v_dev in select * from public.stock_transfer_devices where item_id = v_item.id and not received order by device_unit_id loop
        insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
        values (v_org, v_t.from_branch_id, v_item.variant_id, v_dev.device_unit_id, 'TRANSFER_IN', 1, 'stock_transfer', p_id, auth.uid(), trim(p_reason));
        if v_dev.device_unit_id = any (v_devices) then
          v_ret := v_ret + 1;
          update public.device_units set status = 'IN_STOCK', updated_at = now() where id = v_dev.device_unit_id;
        else
          update public.device_units set status = 'WRITTEN_OFF', updated_at = now() where id = v_dev.device_unit_id;
          insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
          values (v_org, v_t.from_branch_id, v_item.variant_id, v_dev.device_unit_id, 'ADJUSTMENT', -1, 'stock_transfer', p_id, auth.uid(), trim(p_reason));
        end if;
      end loop;
    else
      v_ret := coalesce((select (x ->> 'quantity')::int from jsonb_array_elements(v_items) x where (x ->> 'item_id')::uuid = v_item.id), 0);
      insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
      values (v_org, v_t.from_branch_id, v_item.variant_id, 'TRANSFER_IN', v_rem, 'stock_transfer', p_id, auth.uid(), trim(p_reason));
      if v_rem > v_ret then
        insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
        values (v_org, v_t.from_branch_id, v_item.variant_id, 'ADJUSTMENT', v_ret - v_rem, 'stock_transfer', p_id, auth.uid(), trim(p_reason));
      end if;
      -- Returned boxes come back at the cost they left with.
      select avg_unit_cost into v_src_avg from public.inventory_costs where branch_inventory_id = v_src.id;
      if v_ret > 0 and v_item.unit_cost is not null then
        insert into public.inventory_costs (branch_inventory_id, organization_id, avg_unit_cost)
        values (v_src.id, v_org, round((v_src.on_hand * coalesce(v_src_avg, v_item.unit_cost) + v_ret * v_item.unit_cost) / (v_src.on_hand + v_ret), 4))
        on conflict (branch_inventory_id) do update set avg_unit_cost = excluded.avg_unit_cost, updated_at = now();
      end if;
    end if;
    update public.branch_inventory set in_transit_out = in_transit_out - v_rem, on_hand = on_hand + v_ret, updated_at = now() where id = v_src.id;
    v_returned := v_returned + v_ret;
  end loop;
  update public.stock_transfers
     set status = 'CLOSED', closed_by = auth.uid(), closed_at = now(), close_reason = trim(p_reason), returned_to_source = v_returned > 0
   where id = p_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason, after)
  values (v_org, auth.uid(), 'close_transfer', 'stock_transfer', p_id, trim(p_reason), jsonb_build_object('items', v_items, 'devices', v_devices));
  return p_id;
exception
  when invalid_text_representation or numeric_value_out_of_range then perform app.raise('invalid_input');
end;
$$;

grant execute on function
  public.company_branches(),
  public.request_transfer(uuid, uuid, jsonb, text, text),
  public.approve_transfer(uuid),
  public.cancel_transfer(uuid, text),
  public.dispatch_transfer(uuid, uuid[], text),
  public.receive_transfer(uuid, jsonb, uuid[], text),
  public.close_transfer(uuid, jsonb, uuid[], text)
to authenticated;
