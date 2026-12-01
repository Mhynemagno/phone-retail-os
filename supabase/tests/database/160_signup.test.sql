begin;
select no_plan();
select tests.rbac_fixture();
select tests.create_user('founder@test.local'); -- signed up and confirmed, no company yet
select tests.create_user('bad@test.local');
update auth.users set email_confirmed_at = now() where email in ('founder@test.local', 'bad@test.local');
select tests.create_user('unconfirmed@test.local');
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

create function pg_temp.register(p_email text, p_company text, p_code text) returns uuid language sql as $$
  select public.register_company(tests.user_id(p_email), 'Fatima Founder', p_company, p_code, 'Main Street') $$;
grant execute on all functions in schema pg_temp to service_role;

-- Before registration the account can see and do nothing ---------------------------------------------------
select tests.authenticate_as(tests.user_id('founder@test.local'));
select is_empty($$ select * from public.branches $$, 'no company yet: no branches');
select is_empty($$ select * from public.my_access() where cardinality(permissions) > 0 $$, 'no permissions');
select throws_ok($$ select public.register_company(auth.uid(), 'X', 'Mine', 'M-1', 'Main') $$,
  '42501', null, 'browsers cannot call register_company');
select tests.clear_authentication();

-- The server registers the company (service role) ----------------------------------------------------------
set local role service_role;
select isnt(pg_temp.register('founder@test.local', 'Fatima Phones', 'FP-01'), null, 'company registered');
select is(pg_temp.register('founder@test.local', 'Fatima Phones', 'FP-01'),
          (select organization_id from public.profiles where email = 'founder@test.local'), 'registering again returns the same company');
select is(pg_temp.register('ownerA@test.local', 'Hijack Ltd', 'HJ-01'), 'aaaaaaaa-0000-0000-0000-000000000000'::uuid,
  'an existing staff member keeps their company; nothing new is created');
select throws_ok($$ select public.register_company(tests.user_id('nobody@test.local'), 'N', 'Ghost', 'G-1', 'Main') $$,
  'P0001', 'invalid_input', 'unknown user');
select throws_ok($$ select pg_temp.register('unconfirmed@test.local', 'Sneaky Co', 'S-1') $$, 'P0001', 'invalid_input',
  'no company until the email is confirmed');
select throws_ok($$ select pg_temp.register('bad@test.local', 'Bad Co', 'bad code!') $$, 'P0001', 'invalid_input', 'branch code checked');
select throws_ok($$ select pg_temp.register('bad@test.local', '  ', 'B-1') $$, 'P0001', 'invalid_input', 'company name required');
reset role;

select is((select count(*)::int from public.organizations where name = 'Fatima Phones'), 1, 'exactly one company');
select is((select count(*)::int from public.organizations where name = 'Hijack Ltd'), 0, 'no hijack company');
select is((select count(*)::int from public.roles r join public.profiles p on p.organization_id = r.organization_id
           where p.email = 'founder@test.local'), 5, 'default roles');
select is((select count(*)::int from public.payment_methods m join public.profiles p on p.organization_id = m.organization_id
           where p.email = 'founder@test.local'), 4, 'default payment methods');
select is((select r.name from public.profiles p join public.roles r on r.id = p.role_id where p.email = 'founder@test.local'), 'Owner', 'founder is Owner');
select is((select full_name from public.profiles where email = 'founder@test.local'), 'Fatima Founder', 'name kept');
select is((select count(*)::int from public.audit_logs a join public.profiles p on p.organization_id = a.organization_id
           where p.email = 'founder@test.local' and a.action = 'register_company'), 1, 'audited once');

-- After registration: their own company only ------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('founder@test.local'));
select set_eq($$ select code from public.branches $$, array['FP-01'], 'sees only their new branch');
select ok(app.has_permission((select id from public.branches where code = 'FP-01'), 'roles.manage'), 'owner can manage roles');
select is_empty($$ select * from public.roles where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'nothing of Company A');

select * from finish();
rollback;
