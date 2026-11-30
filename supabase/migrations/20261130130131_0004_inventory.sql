-- 0004: stock balances, physical devices, device identifiers, append-only movement ledger, cost isolation.
-- Clients only read (RLS by branch permission). Writes happen exclusively inside stock RPCs (0005+).

create type public.device_status as enum ('IN_STOCK', 'RESERVED', 'IN_TRANSIT', 'SOLD', 'QUARANTINE', 'DAMAGED', 'WRITTEN_OFF');
create type public.movement_type as enum ('OPENING', 'RECEIPT', 'SALE', 'RETURN', 'VOID', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT');

create table public.branch_inventory (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid not null,
  variant_id uuid not null,
  on_hand int not null default 0 check (on_hand >= 0),
  reserved int not null default 0 check (reserved >= 0),
  in_transit_out int not null default 0 check (in_transit_out >= 0),
  updated_at timestamptz not null default now(),
  check (reserved <= on_hand),
  unique (branch_id, variant_id),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

create table public.inventory_costs (
  branch_inventory_id uuid primary key,
  organization_id uuid not null,
  avg_unit_cost numeric(12,4) not null check (avg_unit_cost >= 0),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, branch_inventory_id) references public.branch_inventory (organization_id, id) on delete cascade
);

create table public.device_units (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  variant_id uuid not null,
  branch_id uuid not null,
  status public.device_status not null default 'IN_STOCK',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create index device_units_branch_variant_idx on public.device_units (branch_id, variant_id, status);

create table public.device_unit_costs (
  device_unit_id uuid primary key,
  organization_id uuid not null,
  acquisition_cost numeric(12,2) not null check (acquisition_cost >= 0),
  foreign key (organization_id, device_unit_id) references public.device_units (organization_id, id) on delete cascade
);

create table public.device_identifiers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  device_unit_id uuid not null,
  type public.identifier_type not null check (type in ('IMEI', 'SERIAL', 'INTERNAL')),
  value text not null check (length(value) between 1 and 64),
  created_at timestamptz not null default now(),
  check (type <> 'IMEI' or value ~ '^\d{15}$'),
  unique (organization_id, type, value),
  foreign key (organization_id, device_unit_id) references public.device_units (organization_id, id) on delete cascade
);
create index device_identifiers_device_idx on public.device_identifiers (device_unit_id);

create table public.inventory_movements (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid not null,
  variant_id uuid not null,
  device_unit_id uuid,
  movement_type public.movement_type not null,
  qty_delta int not null check (qty_delta <> 0),
  ref_type text not null,
  ref_id uuid not null,
  actor_id uuid not null,
  reason text,
  created_at timestamptz not null default now(),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, device_unit_id) references public.device_units (organization_id, id)
);
create index inventory_movements_branch_variant_idx on public.inventory_movements (branch_id, variant_id);
create index inventory_movements_org_created_idx on public.inventory_movements (organization_id, created_at desc);

-- Append-only: ledger and audit log can never be changed or removed.
-- (Deleting a whole company therefore needs this trigger disabled by an operator first.)
create function app.forbid_mutation()
returns trigger
language plpgsql
as $$
begin
  perform app.raise('append_only');
  return null;
end;
$$;
revoke execute on function app.forbid_mutation() from public, anon, authenticated;

create trigger inventory_movements_append_only before update or delete on public.inventory_movements
  for each row execute function app.forbid_mutation();
create trigger inventory_movements_no_truncate before truncate on public.inventory_movements
  for each statement execute function app.forbid_mutation();
create trigger audit_logs_append_only before update or delete on public.audit_logs
  for each row execute function app.forbid_mutation();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function app.forbid_mutation();

-- Branch lookups for cost/identifier rows (definer, so policies don't depend on other tables' RLS).
create function app.device_branch(p_device_unit_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select branch_id from public.device_units where id = p_device_unit_id $$;

create function app.inventory_branch(p_branch_inventory_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select branch_id from public.branch_inventory where id = p_branch_inventory_id $$;

grant execute on function app.device_branch(uuid), app.inventory_branch(uuid) to authenticated;

-- RLS: read-only for clients ---------------------------------------------------------------------
alter table public.branch_inventory enable row level security;
alter table public.inventory_costs enable row level security;
alter table public.device_units enable row level security;
alter table public.device_unit_costs enable row level security;
alter table public.device_identifiers enable row level security;
alter table public.inventory_movements enable row level security;

grant select on public.branch_inventory, public.inventory_costs, public.device_units, public.device_unit_costs,
  public.device_identifiers, public.inventory_movements to authenticated;

create policy branch_inventory_select on public.branch_inventory for select to authenticated
  using (app.has_permission(branch_id, 'inventory.view'));
create policy device_units_select on public.device_units for select to authenticated
  using (app.has_permission(branch_id, 'inventory.view'));
create policy device_identifiers_select on public.device_identifiers for select to authenticated
  using (app.has_permission(app.device_branch(device_unit_id), 'inventory.view'));
create policy inventory_movements_select on public.inventory_movements for select to authenticated
  using (app.has_permission(branch_id, 'inventory.view'));
create policy inventory_costs_select on public.inventory_costs for select to authenticated
  using (app.has_permission(app.inventory_branch(branch_inventory_id), 'costs.view'));
create policy device_unit_costs_select on public.device_unit_costs for select to authenticated
  using (app.has_permission(app.device_branch(device_unit_id), 'costs.view'));
