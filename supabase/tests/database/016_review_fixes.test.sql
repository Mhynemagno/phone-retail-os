begin;
select no_plan();
select tests.rbac_fixture();

-- I1: a role's max discount counts toward "no privilege escalation" when assigning it.
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select public.save_role(null, 'Senior Sales', '', 'SINGLE', 60, array['inventory.view','sales.create','sales.discount']);
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Senior Sales'), tests.branch('A1')),
  'P0001', 'forbidden', 'branch manager (15%) cannot assign a 60% discount role');
select is((select role_id from public.profiles where email = 'salesA1@test.local'), tests.role('Company A','Salesperson'),
  'salesperson keeps their role');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select lives_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Senior Sales'), tests.branch('A1')),
  'owner (100%) can assign it');
select tests.clear_authentication();

select * from finish();
rollback;
