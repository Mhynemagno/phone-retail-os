begin;
select no_plan();
select tests.rbac_fixture();

-- Owner creates a custom role and assigns an unassigned employee ----------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select isnt(
  public.save_role(null, 'Cashier', 'Till only', 'SINGLE', 3, array['inventory.view','sales.create']),
  null, 'owner creates custom role Cashier');
select lives_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('unassignedA@test.local'), tests.role('Company A','Cashier'), tests.branch('A2')),
  'owner assigns the new hire to Cashier at A2');
select tests.authenticate_as(tests.user_id('unassignedA@test.local'));
select set_eq($$ select code from public.branches $$, array['A2'], 'cashier sees exactly A2');
select is(app.has_permission(tests.branch('A2'), 'sales.create'), true, 'cashier can sell at A2');
select is(app.has_permission(tests.branch('A2'), 'sales.discount'), false, 'cashier cannot discount');

-- The owner's example: an area manager limited to the first branch -----------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select lives_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('areaA@test.local'), tests.role('Company A','Area Manager'), tests.branch('A1')),
  'owner limits area manager to A1');
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select set_eq($$ select code from public.branches $$, array['A1'], 'area manager now sees only A1');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select lives_ok(
  format($$ select public.assign_staff(%L, %L, array[%L, %L]::uuid[], true) $$,
         tests.user_id('areaA@test.local'), tests.role('Company A','Area Manager'), tests.branch('A1'), tests.branch('A2')),
  'owner gives area manager A1 and A2 again');

-- Escalation blocked (area manager) ------------------------------------------------------
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select throws_ok($$ select public.save_role(null, 'Boss', '', 'SINGLE', 0, array['costs.view','roles.manage']) $$,
  'P0001', 'forbidden', 'area manager cannot create roles (no roles.manage)');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('clerkA3@test.local'), tests.role('Company A','Stock Clerk'), tests.branch('A1')),
  'P0001', 'forbidden', 'area manager cannot touch staff outside their branches');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Salesperson'), tests.branch('A3')),
  'P0001', 'forbidden', 'area manager cannot assign a branch they do not have');
select throws_ok(
  format($$ select public.assign_staff(%L, null, '{}'::uuid[], true) $$, tests.user_id('ownerA@test.local')),
  'P0001', 'forbidden', 'area manager cannot edit the owner');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('areaA@test.local'), tests.role('Company A','Area Manager'), tests.branch('A1')),
  'P0001', 'forbidden', 'nobody can edit themselves');

-- Allowed within the fence (branch manager) -----------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select lives_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Salesperson'), tests.branch('A1')),
  'branch manager manages a salesperson in their own branch');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Area Manager'), tests.branch('A1')),
  'P0001', 'forbidden', 'branch manager cannot grant a wider-scope role');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('areaA@test.local'), tests.role('Company A','Branch Manager'), tests.branch('A1')),
  'P0001', 'forbidden', 'branch manager cannot edit an area manager (wider scope, other branches)');

-- Scope / branch count -------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L, %L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Salesperson'), tests.branch('A1'), tests.branch('A2')),
  'P0001', 'invalid_input', 'one-branch role cannot get two branches');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, '{}'::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Area Manager')),
  'P0001', 'invalid_input', 'several-branch role needs at least one branch');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company A','Owner'), tests.branch('A1')),
  'P0001', 'invalid_input', 'all-branch role takes no branch list');

-- Subset rule for role editing (a non-owner with roles.manage) -------------------------------
select isnt(public.save_role(null, 'Role Admin', '', 'MULTIPLE', 10, array['roles.manage','inventory.view']),
  null, 'owner creates Role Admin role');
select tests.clear_authentication();
select tests.create_user('roleAdminA@test.local', 'aaaaaaaa-0000-0000-0000-000000000000');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select lives_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('roleAdminA@test.local'), tests.role('Company A','Role Admin'), tests.branch('A1')),
  'owner assigns Role Admin');
select tests.authenticate_as(tests.user_id('roleAdminA@test.local'));
select throws_ok($$ select public.save_role(null, 'X1', '', 'SINGLE', 5, array['costs.view']) $$,
  'P0001', 'forbidden', 'cannot grant a permission you lack');
select throws_ok($$ select public.save_role(null, 'X2', '', 'ALL', 5, array['inventory.view']) $$,
  'P0001', 'forbidden', 'cannot create a wider scope than your own');
select throws_ok($$ select public.save_role(null, 'X3', '', 'SINGLE', 50, array['inventory.view']) $$,
  'P0001', 'forbidden', 'cannot allow a higher discount than your own');
select throws_ok(
  format($$ select public.save_role(%L, 'Salesperson', '', 'SINGLE', 5, array['inventory.view']) $$, tests.role('Company A','Salesperson')),
  'P0001', 'forbidden', 'cannot edit a role that has permissions you lack');
select isnt(public.save_role(null, 'Viewer', '', 'SINGLE', 5, array['inventory.view']), null, 'can create a role within own limits');
select throws_ok($$ select public.save_role(null, 'viewer', '', 'SINGLE', 0, array['inventory.view']) $$,
  'P0001', 'invalid_input', 'role names are unique per company (case-insensitive)');
select throws_ok($$ select public.save_role(null, 'Bad', '', 'SINGLE', 0, array['inventory.fly']) $$,
  'P0001', 'invalid_input', 'unknown permission key rejected');

-- Last owner --------------------------------------------------------------------------------
select tests.clear_authentication();
select tests.create_user('ownerA2@test.local', 'aaaaaaaa-0000-0000-0000-000000000000');
select tests.assign('ownerA2@test.local', 'Owner', '{}');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select lives_ok(
  format($$ select public.assign_staff(%L, %L, '{}'::uuid[], false) $$, tests.user_id('ownerA2@test.local'), tests.role('Company A','Owner')),
  'owner deactivates the other owner');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, '{}'::uuid[], false) $$, tests.user_id('ownerA@test.local'), tests.role('Company A','Owner')),
  'P0001', 'forbidden', 'the last owner cannot edit themselves');
select tests.clear_authentication();
select throws_ok($$ update public.profiles set is_active = false where email = 'ownerA@test.local' $$,
  'P0001', 'last_owner', 'trigger blocks deactivating the last active owner');
select throws_ok(
  format($$ update public.profiles set role_id = %L where email = 'ownerA@test.local' $$, tests.role('Company A','Salesperson')),
  'P0001', 'last_owner', 'trigger blocks demoting the last active owner');

-- Role edits ----------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select throws_ok(format($$ select public.delete_role(%L) $$, tests.role('Company A','Salesperson')),
  'P0001', 'role_in_use', 'cannot delete a role people hold');
select throws_ok(format($$ select public.delete_role(%L) $$, tests.role('Company A','Owner')),
  'P0001', 'forbidden', 'cannot delete the owner role');
select throws_ok(
  format($$ select public.save_role(%L, 'Owner', '', 'ALL', 100, array['inventory.view']) $$, tests.role('Company A','Owner')),
  'P0001', 'forbidden', 'cannot edit the owner role');
select throws_ok(
  format($$ select public.save_role(%L, 'Area Manager', '', 'SINGLE', 20, array['inventory.view']) $$, tests.role('Company A','Area Manager')),
  'P0001', 'invalid_input', 'cannot narrow a role to one branch while a holder has two');
select lives_ok(
  format($$ select public.save_role(%L, 'Salesperson', '', 'SINGLE', 5, array['inventory.view','assistant.use','sales.create']) $$,
         tests.role('Company A','Salesperson')),
  'owner removes sales.discount from Salesperson');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is(app.has_permission(tests.branch('A1'), 'sales.discount'), false, 'holder loses the removed permission immediately');

-- Cross-company -----------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesB1@test.local'), tests.role('Company A','Salesperson'), tests.branch('A1')),
  'P0001', 'forbidden', 'cannot assign another company''s user');
select throws_ok(
  format($$ select public.assign_staff(%L, %L, array[%L]::uuid[], true) $$,
         tests.user_id('salesA1@test.local'), tests.role('Company B','Salesperson'), tests.branch('A1')),
  'P0001', 'forbidden', 'cannot use another company''s role');
select throws_ok(
  format($$ select public.save_role(%L, 'Salesperson', '', 'SINGLE', 5, array['inventory.view']) $$, tests.role('Company B','Salesperson')),
  'P0001', 'forbidden', 'cannot edit another company''s role');
select throws_ok(format($$ select public.delete_role(%L) $$, tests.role('Company B','Stock Clerk')),
  'P0001', 'forbidden', 'cannot delete another company''s role');
select tests.clear_authentication();
select is((select count(*)::int from public.role_permissions where role_id = tests.role('Company B','Salesperson')), 4,
  'company B Salesperson permissions untouched');
select is((select role_id from public.profiles where email = 'salesB1@test.local'), tests.role('Company B','Salesperson'),
  'company B user untouched');

-- Audit ------------------------------------------------------------------------------------
-- Successful calls above: save_role x4 (Cashier, Role Admin, Viewer, Salesperson edit), assign_staff x6.
select is((select count(*)::int from public.audit_logs where action in ('save_role','assign_staff','delete_role') and organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 10,
  'each successful change wrote exactly one audit row');
select is((select count(*)::int from public.audit_logs where organization_id = 'bbbbbbbb-0000-0000-0000-000000000000'), 0,
  'no audit rows for company B');

select * from finish();
rollback;
