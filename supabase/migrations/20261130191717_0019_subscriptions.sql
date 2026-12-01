-- 0019: subscriptions with manual invoicing (roadmap D6, decided 2026-11-30). Plans limit branches and staff; a
-- lapsed company is fully blocked (every access helper returns nothing), except its billing status.

create table public.plans (
  code text primary key check (code ~ '^[A-Z_]{2,20}$'),
  name text not null,
  monthly_price numeric(12,2) not null check (monthly_price >= 0), -- AED, excluding VAT
  max_branches int check (max_branches > 0),                       -- null = unlimited
  max_staff int check (max_staff > 0),                             -- null = unlimited
  sort int not null
);
insert into public.plans (code, name, monthly_price, max_branches, max_staff, sort) values
  ('STARTER', 'Starter', 199, 1, 5, 1),
  ('GROWTH', 'Growth', 499, 5, 25, 2),
  ('BUSINESS', 'Business', 999, null, null, 3);
alter table public.plans enable row level security;
grant select on public.plans to authenticated;
create policy plans_select on public.plans for select to authenticated using (true);

create table public.organization_subscriptions (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  plan_code text not null references public.plans (code),
  trial_ends_at timestamptz,
  paid_until date,          -- inclusive, Dubai calendar
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.organization_subscriptions enable row level security; -- read through my_subscription() only

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security; -- managed by SQL only (see RUNBOOK)

-- Nobody is cut off by this migration: existing companies get Business for 30 days.
insert into public.organization_subscriptions (organization_id, plan_code, paid_until)
select id, 'BUSINESS', (now() at time zone 'Asia/Dubai')::date + 30 from public.organizations;

create function app.org_active(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.organization_subscriptions s
                 where s.organization_id = p_org
                   and (s.trial_ends_at > now() or s.paid_until >= (now() at time zone 'Asia/Dubai')::date))
$$;

-- The access helpers now also require an active company. Every RLS policy and RPC builds on these, so a lapsed
-- company sees and does nothing, with no per-feature checks.
create or replace function app.current_org_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select organization_id from public.profiles where id = auth.uid() and is_active and app.org_active(organization_id)
$$;

create or replace function app.my_permissions()
returns text[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(rp.permission_key order by rp.permission_key), '{}')
  from public.profiles p
  join public.role_permissions rp on rp.role_id = p.role_id
  where p.id = auth.uid() and p.is_active and app.org_active(p.organization_id)
$$;

create or replace function app.my_scope()
returns public.branch_scope language sql stable security definer set search_path = ''
as $$
  select r.branch_scope
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = auth.uid() and p.is_active and app.org_active(p.organization_id)
$$;

create or replace function app.my_branch_ids()
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(b.id order by b.code), '{}')
  from public.profiles p
  join public.roles r on r.id = p.role_id
  join public.branches b on b.organization_id = p.organization_id and b.is_active
  where p.id = auth.uid()
    and p.is_active
    and app.org_active(p.organization_id)
    and (r.branch_scope = 'ALL'
         or exists (select 1 from public.staff_branches sb where sb.user_id = p.id and sb.branch_id = b.id))
$$;

create or replace function app.is_owner()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p join public.roles r on r.id = p.role_id
    where p.id = auth.uid() and p.is_active and r.is_owner_role and app.org_active(p.organization_id))
$$;

-- The signed-in person's company plan and status. Answers even when lapsed, so the billing page can explain.
create function public.my_subscription()
returns table (organization_name text, status text, plan_code text, plan_name text, monthly_price numeric,
               max_branches int, max_staff int, branches_used int, staff_used int,
               trial_ends_at timestamptz, paid_until date, is_owner boolean)
language sql stable security definer set search_path = ''
as $$
  -- Staff learn the company name, status, plan and its limits; price and dates are for owners (staff counts also for staff managers).
  select o.name,
         case when not app.org_active(o.id) then 'lapsed'
              when s.paid_until >= (now() at time zone 'Asia/Dubai')::date then 'active'
              else 'trial' end,
         pl.code, pl.name,
         case when r.is_owner_role then pl.monthly_price end,
         pl.max_branches, pl.max_staff,
         (select count(*)::int from public.branches b where b.organization_id = o.id and b.is_active),
         case when r.is_owner_role or app.has_permission_anywhere('staff.manage')  -- for the invite limit message
              then (select count(*)::int from public.profiles x where x.organization_id = o.id and x.is_active) end,
         case when r.is_owner_role then s.trial_ends_at end,
         case when r.is_owner_role then s.paid_until end,
         coalesce(r.is_owner_role, false)
  from public.profiles p
  join public.organizations o on o.id = p.organization_id
  left join public.organization_subscriptions s on s.organization_id = o.id
  left join public.plans pl on pl.code = s.plan_code
  left join public.roles r on r.id = p.role_id
  where p.id = auth.uid() and p.is_active
$$;

-- Plan limits, enforced on every path (invites, reactivation, imports, direct inserts). Existing rows are never removed.
create function app.enforce_plan_limits()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_max int;
  v_used int;
begin
  if not new.is_active or (tg_op = 'UPDATE' and old.is_active) then return new; end if;
  -- Serialize additions per company, or two at once could both see room for one more.
  perform 1 from public.organizations where id = new.organization_id for update;
  if tg_table_name = 'branches' then
    select pl.max_branches into v_max from public.organization_subscriptions s join public.plans pl on pl.code = s.plan_code
     where s.organization_id = new.organization_id;
    select count(*) into v_used from public.branches where organization_id = new.organization_id and is_active and id <> new.id;
  else
    select pl.max_staff into v_max from public.organization_subscriptions s join public.plans pl on pl.code = s.plan_code
     where s.organization_id = new.organization_id;
    select count(*) into v_used from public.profiles where organization_id = new.organization_id and is_active and id <> new.id;
  end if;
  if v_max is not null and v_used >= v_max then perform app.raise('plan_limit'); end if;
  return new;
end;
$$;
create trigger branches_plan_limit before insert or update of is_active on public.branches
  for each row execute function app.enforce_plan_limits();
create trigger profiles_plan_limit before insert or update of is_active on public.profiles
  for each row execute function app.enforce_plan_limits();

-- Owners (branches.manage) add branches within their plan.
create function public.create_branch(p_code text, p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_id uuid;
begin
  if v_org is null or not app.has_permission_anywhere('branches.manage') then perform app.raise('forbidden'); end if;
  if coalesce(p_code, '') !~ '^[A-Za-z0-9-]{1,20}$' or length(trim(coalesce(p_name, ''))) not between 1 and 80 then
    perform app.raise('invalid_input');
  end if;
  if exists (select 1 from public.branches where organization_id = v_org and upper(code) = upper(p_code)) then
    perform app.raise('branch_code_taken');
  end if;
  insert into public.branches (organization_id, code, name) values (v_org, upper(p_code), trim(p_name)) returning id into v_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'create_branch', 'branch', v_id, jsonb_build_object('code', upper(p_code), 'name', trim(p_name)));
  return v_id;
exception
  when unique_violation then perform app.raise('branch_code_taken'); -- the same code added by someone else meanwhile
end;
$$;

-- Platform admins (us) record payments and plan changes.
create function public.am_platform_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

create function public.platform_companies()
returns table (id uuid, name text, created_at timestamptz, status text, plan_code text, trial_ends_at timestamptz, paid_until date,
               branches_used int, staff_used int, owner_email text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.am_platform_admin() then perform app.raise('forbidden'); end if;
  return query
  select o.id, o.name, o.created_at,
         case when not app.org_active(o.id) then 'lapsed'
              when s.paid_until >= (now() at time zone 'Asia/Dubai')::date then 'active' else 'trial' end,
         s.plan_code, s.trial_ends_at, s.paid_until,
         (select count(*)::int from public.branches b where b.organization_id = o.id and b.is_active),
         (select count(*)::int from public.profiles x where x.organization_id = o.id and x.is_active),
         (select min(x.email) from public.profiles x join public.roles r on r.id = x.role_id
           where x.organization_id = o.id and r.is_owner_role and x.is_active)
  from public.organizations o
  left join public.organization_subscriptions s on s.organization_id = o.id
  order by o.name;
end;
$$;

create function public.platform_set_subscription(p_org uuid, p_plan text, p_paid_until date, p_trial_ends_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_before jsonb;
begin
  if not public.am_platform_admin() then perform app.raise('forbidden'); end if;
  if not exists (select 1 from public.plans where code = p_plan) or not exists (select 1 from public.organizations where id = p_org) then
    perform app.raise('invalid_input');
  end if;
  select to_jsonb(s) - 'updated_by' - 'updated_at' into v_before from public.organization_subscriptions s where organization_id = p_org;
  insert into public.organization_subscriptions (organization_id, plan_code, paid_until, trial_ends_at, updated_by, updated_at)
  values (p_org, p_plan, p_paid_until, p_trial_ends_at, auth.uid(), now())
  on conflict (organization_id) do update
    set plan_code = excluded.plan_code, paid_until = excluded.paid_until, trial_ends_at = excluded.trial_ends_at,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
  values (p_org, auth.uid(), 'platform_set_subscription', 'organization', p_org, v_before,
          jsonb_build_object('plan_code', p_plan, 'paid_until', p_paid_until, 'trial_ends_at', p_trial_ends_at));
end;
$$;

-- New companies start a 14-day Growth trial (the subscription exists before the first branch and owner).
create or replace function public.register_company(p_user_id uuid, p_full_name text, p_company text, p_branch_code text, p_branch_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_email text;
begin
  perform pg_advisory_xact_lock(hashtextextended('register_company:' || coalesce(p_user_id::text, ''), 0));
  select organization_id into v_org from public.profiles where id = p_user_id;
  if found then return v_org; end if;
  -- Only a confirmed email may own a new company (defence in depth: the server also checks before calling).
  select email into v_email from auth.users where id = p_user_id and email_confirmed_at is not null;
  if v_email is null
     or length(trim(coalesce(p_company, ''))) not between 2 and 120
     or length(trim(coalesce(p_full_name, ''))) not between 1 and 120
     or length(trim(coalesce(p_branch_name, ''))) not between 1 and 80
     or coalesce(p_branch_code, '') !~ '^[A-Za-z0-9-]{1,20}$' then
    perform app.raise('invalid_input');
  end if;

  insert into public.organizations (name) values (trim(p_company)) returning id into v_org;
  insert into public.organization_subscriptions (organization_id, plan_code, trial_ends_at) values (v_org, 'GROWTH', now() + interval '14 days');
  perform app.create_default_roles(v_org);
  perform app.create_default_payment_methods(v_org);
  insert into public.branches (organization_id, code, name) values (v_org, upper(p_branch_code), trim(p_branch_name));
  insert into public.profiles (id, organization_id, full_name, email, role_id)
  values (p_user_id, v_org, trim(p_full_name), v_email,
          (select id from public.roles where organization_id = v_org and is_owner_role));
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, p_user_id, 'register_company', 'organization', v_org, jsonb_build_object('branch_code', upper(p_branch_code)));
  return v_org;
end;
$$;

grant execute on function public.my_subscription(), public.create_branch(text, text), public.am_platform_admin(),
  public.platform_companies(), public.platform_set_subscription(uuid, text, date, timestamptz) to authenticated;

-- RLS performance: evaluate the access helpers once per query instead of once per row. Same meaning, because
-- has_permission(b, p) is exactly "p in my_permissions() and b in my_branch_ids()".
alter policy branch_inventory_select on public.branch_inventory
  using (branch_id = any ((select app.my_branch_ids())::uuid[]) and (select app.has_permission_anywhere('inventory.view')));
alter policy device_units_select on public.device_units
  using (branch_id = any ((select app.my_branch_ids())::uuid[]) and (select app.has_permission_anywhere('inventory.view')));
alter policy inventory_movements_select on public.inventory_movements
  using (branch_id = any ((select app.my_branch_ids())::uuid[]) and (select app.has_permission_anywhere('inventory.view')));
alter policy stock_adjustments_select on public.stock_adjustments
  using (branch_id = any ((select app.my_branch_ids())::uuid[]) and (select app.has_permission_anywhere('inventory.view')));
alter policy quarantine_releases_select on public.quarantine_releases
  using (branch_id = any ((select app.my_branch_ids())::uuid[]) and (select app.has_permission_anywhere('inventory.view')));
alter policy purchase_receipts_select on public.purchase_receipts
  using (branch_id = any ((select app.my_branch_ids())::uuid[]) and (select app.has_permission_anywhere('inventory.receive')));
alter policy branch_prices_update on public.branch_prices
  using (organization_id = (select app.current_org_id()) and branch_id = any ((select app.my_branch_ids())::uuid[])
         and (select app.has_permission_anywhere('catalog.manage')));
alter policy device_identifiers_select on public.device_identifiers
  using ((select app.has_permission_anywhere('inventory.view')) and app.device_branch(device_unit_id) = any ((select app.my_branch_ids())::uuid[]));
alter policy device_unit_costs_select on public.device_unit_costs
  using ((select app.has_permission_anywhere('costs.view')) and app.device_branch(device_unit_id) = any ((select app.my_branch_ids())::uuid[]));
alter policy inventory_costs_select on public.inventory_costs
  using ((select app.has_permission_anywhere('costs.view')) and app.inventory_branch(branch_inventory_id) = any ((select app.my_branch_ids())::uuid[]));
alter policy purchase_receipt_lines_select on public.purchase_receipt_lines
  using ((select app.has_permission_anywhere('inventory.receive')) and app.receipt_branch(receipt_id) = any ((select app.my_branch_ids())::uuid[]));
alter policy purchase_receipt_line_identifiers_select on public.purchase_receipt_line_identifiers
  using ((select app.has_permission_anywhere('inventory.receive')) and app.receipt_branch(receipt_id) = any ((select app.my_branch_ids())::uuid[]));
alter policy sale_item_costs_select on public.sale_item_costs
  using ((select app.has_permission_anywhere('costs.view')) and app.sale_item_branch(sale_item_id) = any ((select app.my_branch_ids())::uuid[]));
