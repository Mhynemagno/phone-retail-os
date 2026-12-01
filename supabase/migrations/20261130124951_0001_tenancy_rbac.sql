-- 0001: tenancy (companies, branches), per-company roles and permissions, staff, audit log.
-- See docs/IMPLEMENTATION_ROADMAP.md "Tenancy model" and "Roles and permissions".

-- Privilege hardening: new objects in public are not readable/writable/executable by API roles
-- unless a migration grants it explicitly.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

create schema if not exists app;
revoke all on schema app from public, anon;
grant usage on schema app to authenticated;
alter default privileges for role postgres in schema app revoke execute on functions from public, anon;

create type public.branch_scope as enum ('SINGLE', 'MULTIPLE', 'ALL');

-- Companies and branches -------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  currency char(3) not null default 'AED',
  timezone text not null default 'Asia/Dubai',
  created_at timestamptz not null default now()
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9-]{1,20}$'),
  name text not null check (length(trim(name)) > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id)
);

-- Permissions (global, fixed by the app) ----------------------------------------
create table public.permissions (
  key text primary key check (key ~ '^[a-z]+\.[a-z_]+$'),
  module text not null,
  label text not null,
  description text not null,
  is_sensitive boolean not null default false
);

insert into public.permissions (key, module, label, description, is_sensitive) values
  ('inventory.view',     'Inventory', 'View stock',          'See stock and devices in their branches', false),
  ('inventory.receive',  'Inventory', 'Receive stock',       'Run receiving sessions and enter supplier costs on the receipt', false),
  ('inventory.adjust',   'Inventory', 'Adjust stock',        'Stock counts and corrections (reason required)', false),
  ('costs.view',         'Costs',     'View costs',          'See acquisition costs, stock value at cost and margins', true),
  ('catalog.manage',     'Catalog',   'Manage catalog',      'Create and edit brands, models, SKUs, identifiers and prices', false),
  ('assistant.use',      'Selling',   'Sales assistant',     'Use the Smart Sales Assistant and comparison', false),
  ('sales.create',       'Selling',   'Sell',                'Use the POS and complete sales', false),
  ('sales.discount',     'Selling',   'Give discounts',      'Give discounts up to the role''s max discount', false),
  ('sales.view_branch',  'Selling',   'View branch sales',   'See all sales in the branch (otherwise only their own)', false),
  ('sales.return',       'Selling',   'Process returns',     'Process returns', false),
  ('sales.void',         'Selling',   'Void sales',          'Void sales', false),
  ('transfers.request',  'Transfers', 'Request transfers',   'Request stock transfers', false),
  ('transfers.approve',  'Transfers', 'Approve transfers',   'Approve stock transfers', false),
  ('transfers.dispatch', 'Transfers', 'Dispatch transfers',  'Scan and dispatch transfers', false),
  ('transfers.receive',  'Transfers', 'Receive transfers',   'Verify and receive incoming transfers', false),
  ('reports.view',       'Reports',   'Operational reports', 'Units, stock, low stock and transfer dashboards', false),
  ('reports.financial',  'Reports',   'Financial reports',   'Profit, margin, payment fees and cash reconciliation', true),
  ('staff.manage',       'Admin',     'Manage staff',        'Invite staff and assign roles and branches', true),
  ('roles.manage',       'Admin',     'Manage roles',        'Create and edit roles', true),
  ('branches.manage',    'Admin',     'Manage branches',     'Create and edit branches', true),
  ('settings.manage',    'Admin',     'Company settings',    'VAT, payment methods and other company settings', true),
  ('import.run',         'Admin',     'Excel import',        'Run Excel imports', true),
  ('audit.view',         'Admin',     'Audit log',           'Read the audit log', true);

-- Roles ---------------------------------------------------------------------------
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 50),
  description text not null default '' check (length(description) <= 200),
  branch_scope public.branch_scope not null,
  max_discount_pct numeric(5,2) not null default 0 check (max_discount_pct between 0 and 100),
  is_owner_role boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  check (not is_owner_role or branch_scope = 'ALL')
);
create unique index roles_org_name_uq on public.roles (organization_id, lower(name));
create unique index roles_one_owner_role_uq on public.roles (organization_id) where is_owner_role;

create table public.role_permissions (
  organization_id uuid not null,
  role_id uuid not null,
  permission_key text not null references public.permissions (key),
  primary key (role_id, permission_key),
  foreign key (organization_id, role_id) references public.roles (organization_id, id) on delete cascade
);

-- Staff -----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  full_name text not null default '',
  email text,
  role_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, role_id) references public.roles (organization_id, id)
);
create index profiles_role_idx on public.profiles (role_id);

create table public.staff_branches (
  organization_id uuid not null,
  user_id uuid not null,
  branch_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, branch_id),
  foreign key (organization_id, user_id) references public.profiles (organization_id, id) on delete cascade,
  foreign key (organization_id, branch_id) references public.branches (organization_id, id) on delete cascade
);
create index staff_branches_branch_idx on public.staff_branches (branch_id);

-- Audit log -------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  reason text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);

-- Default roles ---------------------------------------------------------------------
create function app.create_default_roles(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role uuid;
  v_manager_perms text[] := array[
    'inventory.view','inventory.receive','inventory.adjust','costs.view','catalog.manage',
    'assistant.use','sales.create','sales.discount','sales.view_branch','sales.return','sales.void',
    'transfers.request','transfers.approve','transfers.dispatch','transfers.receive',
    'reports.view','reports.financial','audit.view','staff.manage'];
begin
  insert into public.roles (organization_id, name, description, branch_scope, max_discount_pct, is_owner_role)
  values (p_org, 'Owner', 'Full access to every branch and setting', 'ALL', 100, true)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_key)
  select p_org, v_role, key from public.permissions;

  insert into public.roles (organization_id, name, description, branch_scope, max_discount_pct)
  values (p_org, 'Area Manager', 'Runs several assigned branches', 'MULTIPLE', 20)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_key)
  select p_org, v_role, unnest(v_manager_perms);

  insert into public.roles (organization_id, name, description, branch_scope, max_discount_pct)
  values (p_org, 'Branch Manager', 'Runs one branch', 'SINGLE', 15)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_key)
  select p_org, v_role, unnest(v_manager_perms);

  insert into public.roles (organization_id, name, description, branch_scope, max_discount_pct)
  values (p_org, 'Salesperson', 'Sells and advises customers in one branch', 'SINGLE', 5)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_key)
  select p_org, v_role, unnest(array['inventory.view','assistant.use','sales.create','sales.discount']);

  insert into public.roles (organization_id, name, description, branch_scope, max_discount_pct)
  values (p_org, 'Stock Clerk', 'Receives, counts and moves stock in one branch', 'SINGLE', 0)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_key)
  select p_org, v_role, unnest(array['inventory.view','inventory.receive','inventory.adjust',
                                     'transfers.request','transfers.dispatch','transfers.receive']);
end;
$$;
revoke execute on function app.create_default_roles(uuid) from public, anon, authenticated;

-- Profiles are created from auth.users once app_metadata.organization_id is set
-- (only the service role can set app_metadata, so users can't pick their own company).
create function app.handle_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.raw_app_meta_data ? 'organization_id' then
    insert into public.profiles (id, organization_id, full_name, email)
    values (
      new.id,
      (new.raw_app_meta_data ->> 'organization_id')::uuid,
      coalesce(new.raw_app_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'full_name', ''),
      new.email
    )
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function app.handle_auth_user() from public, anon, authenticated;

create trigger on_auth_user_changed
after insert or update of raw_app_meta_data on auth.users
for each row execute function app.handle_auth_user();

-- Access helpers (used by every RLS policy and RPC) ------------------------------------
create function app.current_org_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select organization_id from public.profiles where id = auth.uid() and is_active
$$;

create function app.my_permissions()
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(rp.permission_key order by rp.permission_key), '{}')
  from public.profiles p
  join public.role_permissions rp on rp.role_id = p.role_id
  where p.id = auth.uid() and p.is_active
$$;

create function app.my_scope()
returns public.branch_scope
language sql stable security definer set search_path = ''
as $$
  select r.branch_scope
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = auth.uid() and p.is_active
$$;

create function app.my_branch_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(b.id order by b.code), '{}')
  from public.profiles p
  join public.roles r on r.id = p.role_id
  join public.branches b on b.organization_id = p.organization_id and b.is_active
  where p.id = auth.uid()
    and p.is_active
    and (r.branch_scope = 'ALL'
         or exists (select 1 from public.staff_branches sb where sb.user_id = p.id and sb.branch_id = b.id))
$$;

create function app.has_permission(p_branch_id uuid, p_permission text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_permission = any(app.my_permissions()) and p_branch_id = any(app.my_branch_ids())
$$;

create function app.has_permission_anywhere(p_permission text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_permission = any(app.my_permissions())
$$;

create function app.is_owner()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p join public.roles r on r.id = p.role_id
    where p.id = auth.uid() and p.is_active and r.is_owner_role)
$$;

-- Can the caller see this staff member? Self always; otherwise staff managers see people in
-- their branches, and all-branch staff managers see everyone in the company (incl. unassigned).
create function app.can_see_profile(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user = auth.uid()
      or (app.has_permission_anywhere('staff.manage')
          and exists (select 1 from public.profiles t where t.id = p_user and t.organization_id = app.current_org_id())
          and (app.my_scope() = 'ALL'
               or exists (select 1 from public.staff_branches sb
                          where sb.user_id = p_user and sb.branch_id = any(app.my_branch_ids()))))
$$;

grant execute on function app.current_org_id(), app.my_permissions(), app.my_scope(), app.my_branch_ids(),
  app.has_permission(uuid, text), app.has_permission_anywhere(text), app.is_owner(), app.can_see_profile(uuid)
  to authenticated;

-- What the signed-in user can do, for the app shell (app schema is not exposed over the API).
create function public.my_access()
returns table (permissions text[], branch_ids uuid[], scope public.branch_scope)
language sql stable security definer set search_path = ''
as $$
  select app.my_permissions(), app.my_branch_ids(), app.my_scope()
$$;
grant execute on function public.my_access() to authenticated;

-- RLS ---------------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.branches enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles enable row level security;
alter table public.staff_branches enable row level security;
alter table public.audit_logs enable row level security;

grant select on public.organizations, public.branches, public.permissions, public.roles,
  public.role_permissions, public.profiles, public.staff_branches, public.audit_logs to authenticated;

create policy organizations_select on public.organizations for select to authenticated
  using (id = (select app.current_org_id()));

create policy branches_select on public.branches for select to authenticated
  using (id = any ((select app.my_branch_ids())::uuid[]));

create policy permissions_select on public.permissions for select to authenticated
  using (true);

create policy roles_select on public.roles for select to authenticated
  using (organization_id = (select app.current_org_id()));

create policy role_permissions_select on public.role_permissions for select to authenticated
  using (organization_id = (select app.current_org_id()));

create policy profiles_select on public.profiles for select to authenticated
  using (app.can_see_profile(id));

create policy staff_branches_select on public.staff_branches for select to authenticated
  using (app.can_see_profile(user_id));

-- shortcut: audit log readable only by all-branch users with audit.view; branch-scoped audit
-- reading needs entity→branch resolution, add it with the audit viewer UI (Phase 6).
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (organization_id = (select app.current_org_id())
         and (select app.has_permission_anywhere('audit.view'))
         and (select app.my_scope()) = 'ALL');
