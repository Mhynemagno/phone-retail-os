begin;
select no_plan();
select tests.rbac_fixture();   -- A: BUSINESS, B: STARTER, both paid until 2099
select tests.inventory_fixture();
select tests.create_user('platform@test.local');
insert into public.platform_admins (user_id) values (tests.user_id('platform@test.local'));

create function pg_temp.sub(p_org text, p_plan text, p_paid date, p_trial timestamptz) returns void language sql as $$
  update public.organization_subscriptions set plan_code = p_plan, paid_until = p_paid, trial_ends_at = p_trial
  where organization_id = case p_org when 'A' then 'aaaaaaaa-0000-0000-0000-000000000000'::uuid else 'bbbbbbbb-0000-0000-0000-000000000000'::uuid end $$;
create function pg_temp.dubai_today() returns date language sql as $$ select (now() at time zone 'Asia/Dubai')::date $$;

-- Active company --------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select status || '/' || plan_code || '/' || is_owner::text || '/' || branches_used from public.my_subscription()),
  'active/BUSINESS/true/3', 'owner sees an active plan and usage');

select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is((select coalesce(monthly_price::text, '-') || '/' || coalesce(paid_until::text, '-') || '/' || coalesce(staff_used::text, '-')
           from public.my_subscription()), '-/-/-', 'staff don''t see price, dates or staff counts');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select isnt((select staff_used from public.my_subscription()), null, 'staff managers see the staff count (for the invite limit)');
select tests.clear_authentication();

-- Lapsed: fully blocked, but the billing status still answers ---------------------------------------------------------
select tests.clear_authentication();
select pg_temp.sub('A', 'BUSINESS', pg_temp.dubai_today() - 1, null);
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is_empty($$ select * from public.branches $$, 'lapsed: no branches');
select is_empty($$ select * from public.product_variants $$, 'lapsed: no catalog');
select is((select cardinality(permissions) from public.my_access()), 0, 'lapsed: no permissions');
select throws_ok(format($$ select public.adjust_stock(%L, 'aaaaaaaa-0000-0000-0000-00000000d002', 1, 'Count fix', 'adj-key-0001') $$, tests.branch('A1')),
  'P0001', 'forbidden', 'lapsed: no stock changes');
select throws_ok($$ select * from public.report_sales_daily(null, '2026-11-01', '2026-11-30') $$, 'P0001', 'forbidden', 'lapsed: no reports');
select is((select status || '/' || is_owner::text from public.my_subscription()), 'lapsed/true', 'owner still sees the billing status');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is((select status || '/' || is_owner::text from public.my_subscription()), 'lapsed/false', 'staff see it has ended');
select is_empty($$ select * from public.sales $$, 'lapsed: staff see nothing either');

-- Dates: paid-until runs through the Dubai day; trials end at their exact moment ----------------------------------------
select tests.clear_authentication();
select pg_temp.sub('A', 'BUSINESS', pg_temp.dubai_today(), null);
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select status from public.my_subscription()), 'active', 'paid until today is still active today');
select tests.clear_authentication();
select pg_temp.sub('A', 'GROWTH', null, now() + interval '1 day');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select status || '/' || plan_code from public.my_subscription()), 'trial/GROWTH', 'trial is active');
select tests.clear_authentication();
select pg_temp.sub('A', 'GROWTH', null, now() - interval '1 second');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select status from public.my_subscription()), 'lapsed', 'trial over');
select tests.clear_authentication();
delete from public.organization_subscriptions where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000';
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is_empty($$ select * from public.branches $$, 'no subscription row: blocked (fail closed)');
select tests.clear_authentication();
insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values ('aaaaaaaa-0000-0000-0000-000000000000', 'BUSINESS', '2099-12-31');

-- Staff limit (B is on Starter: 5 people, has 2) ----------------------------------------------------------------------
select tests.create_user('b3@test.local', 'bbbbbbbb-0000-0000-0000-000000000000');
select tests.create_user('b4@test.local', 'bbbbbbbb-0000-0000-0000-000000000000');
select tests.create_user('b5@test.local', 'bbbbbbbb-0000-0000-0000-000000000000');
select throws_ok($$ select tests.create_user('b6@test.local', 'bbbbbbbb-0000-0000-0000-000000000000') $$, 'P0001', 'plan_limit',
  'a 6th person on Starter is refused');
update public.profiles set is_active = false where email = 'b5@test.local';
select lives_ok($$ select tests.create_user('b6@test.local', 'bbbbbbbb-0000-0000-0000-000000000000') $$, 'after deactivating one, there is room');
select throws_ok($$ update public.profiles set is_active = true where email = 'b5@test.local' $$, 'P0001', 'plan_limit',
  'reactivating past the limit is refused');

-- Branch limit and create_branch ------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select throws_ok($$ select public.create_branch('B2', 'Second') $$, 'P0001', 'plan_limit', 'Starter allows one branch');
select tests.authenticate_as(tests.user_id('platform@test.local'));
select lives_ok($$ select public.platform_set_subscription('bbbbbbbb-0000-0000-0000-000000000000', 'GROWTH', '2099-12-31', null) $$, 'platform admin upgrades B');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select isnt(public.create_branch('b2', 'Second Branch'), null, 'Growth: second branch added');
select set_eq($$ select code from public.branches $$, array['B1', 'B2'], 'owner sees the new branch (code upper-cased)');
select throws_ok($$ select public.create_branch('B2', 'Again') $$, 'P0001', 'branch_code_taken', 'codes are unique per company');
select throws_ok($$ select public.create_branch('bad code!', 'X') $$, 'P0001', 'invalid_input', 'code format checked');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select throws_ok($$ select public.create_branch('B3', 'Nope') $$, 'P0001', 'forbidden', 'only branch managers of the company');

-- Downgrade keeps what exists, blocks additions -----------------------------------------------------------------------
select tests.clear_authentication();
select pg_temp.sub('A', 'STARTER', '2099-12-31', null);
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select count(*)::int from public.branches), 3, 'downgraded: existing branches stay');
select throws_ok($$ select public.create_branch('A9', 'More') $$, 'P0001', 'plan_limit', 'downgraded: no more branches');

-- Platform admin powers ---------------------------------------------------------------------------------------------------
select is(public.am_platform_admin(), false, 'an owner is not a platform admin');
select throws_ok($$ select * from public.platform_companies() $$, 'P0001', 'forbidden', 'owners cannot list companies');
select throws_ok($$ select public.platform_set_subscription('aaaaaaaa-0000-0000-0000-000000000000', 'BUSINESS', '2100-01-01', null) $$,
  'P0001', 'forbidden', 'owners cannot extend themselves');
select throws_ok($$ update public.organization_subscriptions set paid_until = '2100-01-01' $$, '42501', null, 'no direct writes');
select tests.authenticate_as(tests.user_id('platform@test.local'));
select is(public.am_platform_admin(), true, 'platform admin');
select is((select plan_code || '/' || branches_used || '/' || staff_used from public.platform_companies() where name = 'Company B'), 'GROWTH/2/5',
  'companies listed with plan and usage');
select throws_ok($$ select public.platform_set_subscription('bbbbbbbb-0000-0000-0000-000000000000', 'GOLD', '2099-12-31', null) $$,
  'P0001', 'invalid_input', 'unknown plan');
select tests.clear_authentication();
select is((select count(*)::int from public.audit_logs where action = 'platform_set_subscription'), 1, 'audited');

-- New companies start a 14-day Growth trial -------------------------------------------------------------------------------
select tests.create_user('founder@test.local');
update auth.users set email_confirmed_at = now() where email = 'founder@test.local';
select public.register_company(tests.user_id('founder@test.local'), 'Fatima', 'Fatima Phones', 'FP-01', 'Main');
select is((select s.plan_code || '/' || (s.trial_ends_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour')::text
           from public.organization_subscriptions s join public.profiles p on p.organization_id = s.organization_id where p.email = 'founder@test.local'),
  'GROWTH/true', 'sign-up starts a 14-day Growth trial');

select * from finish();
rollback;
