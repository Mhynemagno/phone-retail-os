-- 0008: receiving. Drafts (purchase_receipts + lines) never touch stock; commit_receipt turns a draft into
-- devices, balances, weighted-average costs, ledger movements and an audit row in one transaction.

-- IMEI = 15 digits passing the Luhn check (mirrors luhnValid in src/domains/lookup/identifiers.ts).
create function app.imei_valid(p_value text)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  v_sum int := 0;
  v_digit int;
  i int;
begin
  if p_value is null or p_value !~ '^\d{15}$' then return false; end if;
  for i in 1..15 loop
    v_digit := substr(p_value, 16 - i, 1)::int;
    if i % 2 = 0 then
      v_digit := v_digit * 2;
      if v_digit > 9 then v_digit := v_digit - 9; end if;
    end if;
    v_sum := v_sum + v_digit;
  end loop;
  return v_sum % 10 = 0;
end;
$$;
grant execute on function app.imei_valid(text) to authenticated;

alter table public.device_identifiers
  add constraint device_identifiers_imei_luhn check (type <> 'IMEI' or app.imei_valid(value));

create type public.receipt_status as enum ('DRAFT', 'COMMITTED', 'CANCELLED');

create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid not null,
  supplier_name text check (length(supplier_name) <= 120),
  reference text check (length(reference) <= 120),
  status public.receipt_status not null default 'DRAFT',
  created_by uuid not null,
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  committed_by uuid,
  idempotency_key text,
  unique (organization_id, idempotency_key),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create index purchase_receipts_branch_idx on public.purchase_receipts (branch_id, created_at desc);

create table public.purchase_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  receipt_id uuid not null,
  variant_id uuid not null,
  quantity int not null check (quantity > 0),
  unit_cost numeric(12,2) check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, receipt_id) references public.purchase_receipts (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);
create index purchase_receipt_lines_receipt_idx on public.purchase_receipt_lines (receipt_id);

create table public.purchase_receipt_line_identifiers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  receipt_id uuid not null,
  line_id uuid not null,
  type public.identifier_type not null check (type in ('IMEI', 'SERIAL')),
  value text not null check (length(value) between 1 and 64),
  check (type <> 'IMEI' or app.imei_valid(value)),
  unique (receipt_id, type, value),
  foreign key (organization_id, receipt_id) references public.purchase_receipts (organization_id, id) on delete cascade,
  foreign key (organization_id, line_id) references public.purchase_receipt_lines (organization_id, id) on delete cascade
);
create index purchase_receipt_line_identifiers_line_idx on public.purchase_receipt_line_identifiers (line_id);

create function app.receipt_branch(p_receipt_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select branch_id from public.purchase_receipts where id = p_receipt_id $$;
grant execute on function app.receipt_branch(uuid) to authenticated;

alter table public.purchase_receipts enable row level security;
alter table public.purchase_receipt_lines enable row level security;
alter table public.purchase_receipt_line_identifiers enable row level security;
grant select on public.purchase_receipts, public.purchase_receipt_lines, public.purchase_receipt_line_identifiers to authenticated;

create policy purchase_receipts_select on public.purchase_receipts for select to authenticated
  using (app.has_permission(branch_id, 'inventory.receive'));
create policy purchase_receipt_lines_select on public.purchase_receipt_lines for select to authenticated
  using (app.has_permission(app.receipt_branch(receipt_id), 'inventory.receive'));
create policy purchase_receipt_line_identifiers_select on public.purchase_receipt_line_identifiers for select to authenticated
  using (app.has_permission(app.receipt_branch(receipt_id), 'inventory.receive'));

-- Lock a draft the caller may receive into (permission + company + DRAFT status).
create function app.lock_draft_receipt(p_receipt_id uuid)
returns public.purchase_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt public.purchase_receipts;
begin
  select * into v_receipt from public.purchase_receipts where id = p_receipt_id for update;
  if not found or v_receipt.organization_id <> app.current_org_id()
     or not app.has_permission(v_receipt.branch_id, 'inventory.receive') then
    perform app.raise('forbidden');
  end if;
  if v_receipt.status <> 'DRAFT' then perform app.raise('receipt_not_draft'); end if;
  return v_receipt;
end;
$$;

-- Reject an identifier already in stock or already in this draft.
create function app.assert_new_identifier(p_org uuid, p_receipt_id uuid, p_type public.identifier_type, p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.device_identifiers where organization_id = p_org and type = p_type and value = p_value)
     or exists (select 1 from public.purchase_receipt_line_identifiers where receipt_id = p_receipt_id and type = p_type and value = p_value) then
    perform app.raise('duplicate_identifier');
  end if;
end;
$$;

create function public.create_receipt(p_branch_id uuid, p_supplier_name text, p_reference text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_id uuid;
begin
  if v_org is null or p_branch_id is null or not app.has_permission(p_branch_id, 'inventory.receive') then
    perform app.raise('forbidden');
  end if;
  if length(coalesce(p_supplier_name, '')) > 120 or length(coalesce(p_reference, '')) > 120 then
    perform app.raise('invalid_input');
  end if;
  insert into public.purchase_receipts (organization_id, branch_id, supplier_name, reference, created_by)
  values (v_org, p_branch_id, nullif(trim(p_supplier_name), ''), nullif(trim(p_reference), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create function public.add_receipt_item(p_receipt_id uuid, p_variant_id uuid, p_identifiers text[], p_unit_cost numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt public.purchase_receipts := app.lock_draft_receipt(p_receipt_id);
  v_variant public.product_variants;
  v_ids text[];
  v_value text;
  v_type public.identifier_type;
  v_line_id uuid;
begin
  select * into v_variant from public.product_variants where id = p_variant_id;
  if not found or v_variant.organization_id <> v_receipt.organization_id then perform app.raise('forbidden'); end if;
  if p_unit_cost is not null and p_unit_cost < 0 then perform app.raise('invalid_input'); end if;
  select coalesce(array_agg(trim(x)), '{}') into v_ids from unnest(coalesce(p_identifiers, '{}')) x where trim(x) <> '';

  if v_variant.tracking_method = 'QUANTITY' then
    if cardinality(v_ids) > 0 then perform app.raise('invalid_input'); end if;
    select id into v_line_id from public.purchase_receipt_lines
     where receipt_id = p_receipt_id and variant_id = p_variant_id and unit_cost is not distinct from p_unit_cost
     for update;
    if found then
      update public.purchase_receipt_lines set quantity = quantity + 1 where id = v_line_id;
    else
      insert into public.purchase_receipt_lines (organization_id, receipt_id, variant_id, quantity, unit_cost)
      values (v_receipt.organization_id, p_receipt_id, p_variant_id, 1, p_unit_cost)
      returning id into v_line_id;
    end if;
    return v_line_id;
  end if;

  -- SERIALIZED: one physical phone = one line with 1–2 IMEIs (dual SIM) or one serial number.
  if cardinality(v_ids) not between 1 and 2 or (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    if cardinality(v_ids) = 2 and v_ids[1] = v_ids[2] then perform app.raise('duplicate_identifier'); end if;
    perform app.raise('invalid_input');
  end if;
  insert into public.purchase_receipt_lines (organization_id, receipt_id, variant_id, quantity, unit_cost)
  values (v_receipt.organization_id, p_receipt_id, p_variant_id, 1, p_unit_cost)
  returning id into v_line_id;
  foreach v_value in array v_ids loop
    if v_value ~ '^\d{15}$' then
      if not app.imei_valid(v_value) then perform app.raise('invalid_identifier'); end if;
      v_type := 'IMEI';
    elsif cardinality(v_ids) = 1 and length(v_value) <= 64 then
      v_type := 'SERIAL';
    else
      perform app.raise('invalid_identifier');
    end if;
    perform app.assert_new_identifier(v_receipt.organization_id, p_receipt_id, v_type, v_value);
    insert into public.purchase_receipt_line_identifiers (organization_id, receipt_id, line_id, type, value)
    values (v_receipt.organization_id, p_receipt_id, v_line_id, v_type, v_value);
  end loop;
  return v_line_id;
end;
$$;

create function public.add_receipt_identifier(p_line_id uuid, p_identifier text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.purchase_receipt_lines;
  v_receipt public.purchase_receipts;
  v_value text := trim(coalesce(p_identifier, ''));
begin
  select * into v_line from public.purchase_receipt_lines where id = p_line_id;
  if not found then perform app.raise('forbidden'); end if;
  v_receipt := app.lock_draft_receipt(v_line.receipt_id);
  if (select tracking_method from public.product_variants where id = v_line.variant_id) <> 'SERIALIZED' then
    perform app.raise('tracking_method_mismatch');
  end if;
  -- A second identifier is only valid as the second IMEI of a dual-SIM phone.
  if (select count(*) from public.purchase_receipt_line_identifiers where line_id = p_line_id) >= 2
     or exists (select 1 from public.purchase_receipt_line_identifiers where line_id = p_line_id and type = 'SERIAL') then
    perform app.raise('invalid_input');
  end if;
  if not app.imei_valid(v_value) then perform app.raise('invalid_identifier'); end if;
  perform app.assert_new_identifier(v_receipt.organization_id, v_receipt.id, 'IMEI', v_value);
  insert into public.purchase_receipt_line_identifiers (organization_id, receipt_id, line_id, type, value)
  values (v_receipt.organization_id, v_receipt.id, p_line_id, 'IMEI', v_value);
end;
$$;

create function public.set_receipt_line(p_line_id uuid, p_quantity int, p_unit_cost numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.purchase_receipt_lines;
begin
  select * into v_line from public.purchase_receipt_lines where id = p_line_id;
  if not found then perform app.raise('forbidden'); end if;
  perform app.lock_draft_receipt(v_line.receipt_id);
  if p_quantity is null or p_quantity < 0 or (p_unit_cost is not null and p_unit_cost < 0) then
    perform app.raise('invalid_input');
  end if;
  if p_quantity = 0 then
    delete from public.purchase_receipt_lines where id = p_line_id;
    return;
  end if;
  if p_quantity <> 1 and (select tracking_method from public.product_variants where id = v_line.variant_id) = 'SERIALIZED' then
    perform app.raise('invalid_input');
  end if;
  update public.purchase_receipt_lines set quantity = p_quantity, unit_cost = p_unit_cost where id = p_line_id;
end;
$$;

create function public.remove_receipt_line(p_line_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt_id uuid;
begin
  select receipt_id into v_receipt_id from public.purchase_receipt_lines where id = p_line_id;
  if not found then perform app.raise('forbidden'); end if;
  perform app.lock_draft_receipt(v_receipt_id);
  delete from public.purchase_receipt_lines where id = p_line_id;
end;
$$;

create function public.cancel_receipt(p_receipt_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.lock_draft_receipt(p_receipt_id);
  update public.purchase_receipts set status = 'CANCELLED' where id = p_receipt_id;
end;
$$;

create function public.commit_receipt(p_receipt_id uuid, p_idempotency_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_receipt public.purchase_receipts;
  v_line record;
  v_inv public.branch_inventory;
  v_avg numeric;
  v_device uuid;
  v_units int := 0;
  v_constraint text;
begin
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then perform app.raise('invalid_input'); end if;
  select * into v_receipt from public.purchase_receipts where id = p_receipt_id for update;
  if not found or v_receipt.organization_id <> v_org or not app.has_permission(v_receipt.branch_id, 'inventory.receive') then
    perform app.raise('forbidden');
  end if;
  if v_receipt.status = 'COMMITTED' and v_receipt.idempotency_key = p_idempotency_key then return v_receipt.id; end if;
  if v_receipt.status <> 'DRAFT' then perform app.raise('receipt_not_draft'); end if;
  if not exists (select 1 from public.purchase_receipt_lines where receipt_id = p_receipt_id) then perform app.raise('invalid_input'); end if;
  if exists (select 1 from public.purchase_receipt_lines where receipt_id = p_receipt_id and unit_cost is null) then
    perform app.raise('missing_cost');
  end if;
  if exists (
       select 1 from public.purchase_receipt_line_identifiers li
       join public.device_identifiers di on di.organization_id = v_org and di.type = li.type and di.value = li.value
       where li.receipt_id = p_receipt_id) then
    perform app.raise('duplicate_identifier');
  end if;

  for v_line in
    select l.*, v.tracking_method
    from public.purchase_receipt_lines l join public.product_variants v on v.id = l.variant_id
    where l.receipt_id = p_receipt_id order by l.created_at, l.id
  loop
    insert into public.branch_inventory (organization_id, branch_id, variant_id)
    values (v_org, v_receipt.branch_id, v_line.variant_id)
    on conflict (branch_id, variant_id) do nothing;
    select * into v_inv from public.branch_inventory
     where branch_id = v_receipt.branch_id and variant_id = v_line.variant_id for update;

    if v_line.tracking_method = 'SERIALIZED' then
      insert into public.device_units (organization_id, variant_id, branch_id)
      values (v_org, v_line.variant_id, v_receipt.branch_id) returning id into v_device;
      insert into public.device_identifiers (organization_id, device_unit_id, type, value)
      select v_org, v_device, type, value from public.purchase_receipt_line_identifiers where line_id = v_line.id;
      insert into public.device_unit_costs (device_unit_id, organization_id, acquisition_cost)
      values (v_device, v_org, v_line.unit_cost);
    else
      v_device := null;
      -- Weighted-average cost (decision D1); unknown prior cost counts as this delivery's cost.
      select avg_unit_cost into v_avg from public.inventory_costs where branch_inventory_id = v_inv.id;
      insert into public.inventory_costs (branch_inventory_id, organization_id, avg_unit_cost)
      values (v_inv.id, v_org, round((v_inv.on_hand * coalesce(v_avg, v_line.unit_cost) + v_line.quantity * v_line.unit_cost)
                                     / (v_inv.on_hand + v_line.quantity), 4))
      on conflict (branch_inventory_id) do update set avg_unit_cost = excluded.avg_unit_cost, updated_at = now();
    end if;

    update public.branch_inventory set on_hand = on_hand + v_line.quantity, updated_at = now() where id = v_inv.id;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
    values (v_org, v_receipt.branch_id, v_line.variant_id, v_device, 'RECEIPT', v_line.quantity, 'purchase_receipt', p_receipt_id, auth.uid());
    v_units := v_units + v_line.quantity;
  end loop;

  update public.purchase_receipts
     set status = 'COMMITTED', committed_at = now(), committed_by = auth.uid(), idempotency_key = p_idempotency_key
   where id = p_receipt_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'commit_receipt', 'purchase_receipt', p_receipt_id,
          jsonb_build_object('branch_id', v_receipt.branch_id, 'units', v_units,
                             'lines', (select count(*) from public.purchase_receipt_lines where receipt_id = p_receipt_id)));
  return p_receipt_id;
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    -- A concurrent commit took the same IMEI/serial first; or the key belongs to another receipt.
    if v_constraint like 'device_identifiers%' then perform app.raise('duplicate_identifier'); end if;
    perform app.raise('idempotency_key_reused');
end;
$$;

grant execute on function
  public.create_receipt(uuid, text, text),
  public.add_receipt_item(uuid, uuid, text[], numeric),
  public.add_receipt_identifier(uuid, text),
  public.set_receipt_line(uuid, int, numeric),
  public.remove_receipt_line(uuid),
  public.cancel_receipt(uuid),
  public.commit_receipt(uuid, text)
to authenticated;
