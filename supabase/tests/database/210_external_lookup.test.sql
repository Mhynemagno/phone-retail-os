begin;
select no_plan();
select tests.rbac_fixture();

-- Each company gets 50 outside IMEI lookups a day; only people who receive stock can use them.
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select is(public.take_external_lookup(), true, 'first lookup of the day allowed');
select is((select count(*)::int from generate_series(2, 50) g where public.take_external_lookup()), 49, 'up to 50 a day');
select is(public.take_external_lookup(), false, 'the 51st is refused');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select is(public.take_external_lookup(), true, 'other companies have their own allowance');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok($$ select public.take_external_lookup() $$, 'P0001', 'forbidden', 'salespeople do not receive stock');
select throws_ok($$ select * from public.external_lookup_usage $$, '42501', null, 'the counter is not readable from the app');
select tests.clear_authentication();
select is((select count from public.external_lookup_usage where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 50,
  'only a count is stored, never results');

select * from finish();
rollback;
