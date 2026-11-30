-- Local-only test helpers. Loaded by `supabase db reset` via config seed paths; never pushed to remote projects.
create extension if not exists pgtap with schema extensions;

create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

create or replace function tests.create_user(p_email text, p_org uuid default null, p_full_name text default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    p_email,
    case when p_org is null then '{}'::jsonb
         else jsonb_build_object('organization_id', p_org, 'full_name', coalesce(p_full_name, p_email)) end,
    '{}'::jsonb,
    now(),
    now()
  );
  return v_id;
end;
$$;

create or replace function tests.authenticate_as(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create or replace function tests.clear_authentication()
returns void
language plpgsql
as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Look up a test user's id even while impersonating `authenticated` (which can't read auth.users).
create or replace function tests.user_id(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select id from auth.users where email = p_email $$;

grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------------
-- RBAC fixture shared by DB tests (call inside a test transaction, then rollback).
-- Company A: branches A1, A2, A3. Company B: branch B1.
-- ---------------------------------------------------------------------------
create or replace function tests.branch(p_code text)
returns uuid language sql stable security definer set search_path = ''
as $$ select id from public.branches where code = p_code and name like 'Branch %' $$;

create or replace function tests.role(p_org_name text, p_role_name text)
returns uuid language sql stable security definer set search_path = ''
as $$ select r.id from public.roles r join public.organizations o on o.id = r.organization_id
      where o.name = p_org_name and r.name = p_role_name $$;

-- Direct SQL assignment for fixtures only; production code must use assign_staff().
create or replace function tests.assign(p_email text, p_role_name text, p_branch_codes text[])
returns void language plpgsql
as $$
declare
  v_user uuid := tests.user_id(p_email);
  v_org uuid := (select organization_id from public.profiles where id = v_user);
begin
  update public.profiles
     set role_id = (select id from public.roles where organization_id = v_org and name = p_role_name)
   where id = v_user;
  delete from public.staff_branches where user_id = v_user;
  insert into public.staff_branches (organization_id, user_id, branch_id)
  select v_org, v_user, b.id from public.branches b
   where b.organization_id = v_org and b.code = any(p_branch_codes);
end;
$$;

create or replace function tests.rbac_fixture()
returns void language plpgsql
as $$
declare
  a uuid := 'aaaaaaaa-0000-0000-0000-000000000000';
  b uuid := 'bbbbbbbb-0000-0000-0000-000000000000';
begin
  insert into public.organizations (id, name) values (a, 'Company A'), (b, 'Company B');
  insert into public.branches (id, organization_id, code, name) values
    ('aaaaaaaa-0000-0000-0000-000000000001', a, 'A1', 'Branch A1'),
    ('aaaaaaaa-0000-0000-0000-000000000002', a, 'A2', 'Branch A2'),
    ('aaaaaaaa-0000-0000-0000-000000000003', a, 'A3', 'Branch A3'),
    ('bbbbbbbb-0000-0000-0000-000000000001', b, 'B1', 'Branch B1');
  perform app.create_default_roles(a);
  perform app.create_default_roles(b);
  perform app.create_default_payment_methods(a);
  perform app.create_default_payment_methods(b);
  insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values (a, 'BUSINESS', '2099-12-31'), (b, 'STARTER', '2099-12-31');

  perform tests.create_user('ownerA@test.local', a);
  perform tests.create_user('areaA@test.local', a);
  perform tests.create_user('mgrA1@test.local', a);
  perform tests.create_user('salesA1@test.local', a);
  perform tests.create_user('clerkA3@test.local', a);
  perform tests.create_user('unassignedA@test.local', a);
  perform tests.create_user('ownerB@test.local', b);
  perform tests.create_user('salesB1@test.local', b);

  perform tests.assign('ownerA@test.local', 'Owner', '{}');
  perform tests.assign('areaA@test.local', 'Area Manager', '{A1,A2}');
  perform tests.assign('mgrA1@test.local', 'Branch Manager', '{A1}');
  perform tests.assign('salesA1@test.local', 'Salesperson', '{A1}');
  perform tests.assign('clerkA3@test.local', 'Stock Clerk', '{A3}');
  perform tests.assign('ownerB@test.local', 'Owner', '{}');
  perform tests.assign('salesB1@test.local', 'Salesperson', '{B1}');
end;
$$;

grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Inventory fixture (requires rbac_fixture). Company A catalog:
--   variant QTY (Xiaomi, QUANTITY) with stock rows at A1, A2, A3
--   variant SER (Samsung, SERIALIZED) with devices DEV-A1 at A1 and DEV-A3 at A3 (with costs)
-- ---------------------------------------------------------------------------
create or replace function tests.inventory_fixture()
returns void language plpgsql
as $$
declare
  a uuid := 'aaaaaaaa-0000-0000-0000-000000000000';
begin
  insert into public.brands (id, organization_id, name) values
    ('aaaaaaaa-0000-0000-0000-00000000b001', a, 'Samsung'),
    ('aaaaaaaa-0000-0000-0000-00000000b002', a, 'Xiaomi');
  insert into public.product_models (id, organization_id, brand_id, name) values
    ('aaaaaaaa-0000-0000-0000-00000000c001', a, 'aaaaaaaa-0000-0000-0000-00000000b001', 'Galaxy A16'),
    ('aaaaaaaa-0000-0000-0000-00000000c002', a, 'aaaaaaaa-0000-0000-0000-00000000b002', 'Redmi 14C');
  insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price) values
    ('aaaaaaaa-0000-0000-0000-00000000d001', a, 'aaaaaaaa-0000-0000-0000-00000000c001', 'SER', 'SERIALIZED', 649),
    ('aaaaaaaa-0000-0000-0000-00000000d002', a, 'aaaaaaaa-0000-0000-0000-00000000c002', 'QTY', 'QUANTITY', 299);
  insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
  select a, tests.branch(c), 'aaaaaaaa-0000-0000-0000-00000000d002', 10 from unnest(array['A1','A2','A3']) c;
  insert into public.inventory_costs (branch_inventory_id, organization_id, avg_unit_cost)
  select id, a, 210 from public.branch_inventory where organization_id = a;
  -- Opening movements so balances reconcile with the ledger.
  insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
  select a, branch_id, variant_id, 'OPENING', on_hand, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local')
  from public.branch_inventory where organization_id = a;
  insert into public.device_units (id, organization_id, variant_id, branch_id) values
    ('aaaaaaaa-0000-0000-0000-0000000de001', a, 'aaaaaaaa-0000-0000-0000-00000000d001', tests.branch('A1')),
    ('aaaaaaaa-0000-0000-0000-0000000de003', a, 'aaaaaaaa-0000-0000-0000-00000000d001', tests.branch('A3'));
  insert into public.device_unit_costs (device_unit_id, organization_id, acquisition_cost) values
    ('aaaaaaaa-0000-0000-0000-0000000de001', a, 520),
    ('aaaaaaaa-0000-0000-0000-0000000de003', a, 515);
end;
$$;
grant execute on all functions in schema tests to anon, authenticated;

-- Fictional Luhn-valid IMEI: 8-digit TAC + 6-digit serial + check digit.
create or replace function tests.imei(p_tac text, p_serial text)
returns text language plpgsql
as $$
declare
  v_body text := p_tac || p_serial;
  c int;
begin
  for c in 0..9 loop
    if app.imei_valid(v_body || c) then return v_body || c; end if;
  end loop;
  return null;
end;
$$;
grant execute on all functions in schema tests to anon, authenticated;

create or replace function tests.payment_method(p_org_name text, p_code text)
returns uuid language sql stable security definer set search_path = ''
as $$ select pm.id from public.payment_methods pm join public.organizations o on o.id = pm.organization_id
      where o.name = p_org_name and pm.code = p_code $$;
grant execute on all functions in schema tests to anon, authenticated;
