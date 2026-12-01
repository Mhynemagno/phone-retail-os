begin;
select no_plan();
select tests.rbac_fixture();

-- Catalog and default roles ---------------------------------------------------
select is((select count(*)::int from public.permissions), 23, 'permission catalog has 23 keys');
select set_eq(
  $$ select name from public.roles where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$,
  array['Owner','Area Manager','Branch Manager','Salesperson','Stock Clerk'],
  'company A has the five default roles');
select set_eq(
  $$ select permission_key from public.role_permissions where role_id = tests.role('Company A','Salesperson') $$,
  array['inventory.view','assistant.use','sales.create','sales.discount'],
  'Salesperson default permissions');
select is((select max_discount_pct from public.roles where id = tests.role('Company A','Salesperson')), 5.00::numeric(5,2), 'Salesperson max discount 5%');
select is((select count(*)::int from public.role_permissions where role_id = tests.role('Company A','Owner')), 23, 'Owner has every permission');

-- Branch visibility -------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select count(*)::int from public.branches), 3, 'owner sees all 3 company branches');
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select set_eq($$ select code from public.branches $$, array['A1','A2'], 'area manager sees only assigned A1, A2');
select is(app.has_permission(tests.branch('A3'), 'inventory.view'), false, 'area manager has nothing on A3');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is((select count(*)::int from public.branches), 1, 'salesperson sees one branch');
select tests.authenticate_as(tests.user_id('unassignedA@test.local'));
select lives_ok($$ select count(*) from public.branches $$, 'unassigned user can query branches');
select is((select count(*)::int from public.branches), 0, 'unassigned user sees no branches');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is((select count(*)::int from public.branches where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 0, 'company B user sees none of company A');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select is((select count(*)::int from public.branches), 1, 'company B owner sees only B1');

-- Permission checks -------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is(app.has_permission(tests.branch('A1'), 'sales.create'), true, 'salesperson can sell in A1');
select is(app.has_permission(tests.branch('A1'), 'costs.view'), false, 'salesperson cannot see costs');
select is(app.has_permission(tests.branch('A2'), 'sales.create'), false, 'salesperson cannot sell in A2');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select is(app.has_permission_anywhere('roles.manage'), false, 'branch manager cannot manage roles');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is(app.has_permission_anywhere('roles.manage'), true, 'owner can manage roles');
select is(app.has_permission(tests.branch('B1'), 'sales.create'), false, 'owner A has nothing in company B');

-- Profile visibility ------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is((select count(*)::int from public.profiles), 1, 'salesperson sees only self');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select set_eq($$ select email from public.profiles $$,
  array['mgrA1@test.local','salesA1@test.local','areaA@test.local'],
  'branch manager sees people sharing A1 only');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select count(*)::int from public.profiles), 6, 'owner sees all 6 company A profiles');
select is((select count(*)::int from public.profiles where organization_id = 'bbbbbbbb-0000-0000-0000-000000000000'), 0, 'owner A sees no company B profiles');

-- Direct writes are denied --------------------------------------------------------
select throws_ok($$ insert into public.roles (organization_id, name, branch_scope) values ('aaaaaaaa-0000-0000-0000-000000000000','Hacker','ALL') $$,
  '42501', null, 'owner cannot insert roles directly');
select throws_ok($$ update public.profiles set role_id = null where email = 'salesA1@test.local' $$,
  '42501', null, 'owner cannot update profiles directly');
select throws_ok($$ insert into public.staff_branches (organization_id, user_id, branch_id) values ('aaaaaaaa-0000-0000-0000-000000000000', tests.user_id('salesA1@test.local'), tests.branch('A2')) $$,
  '42501', null, 'owner cannot insert staff_branches directly');
select tests.clear_authentication();

-- Constraints and triggers ----------------------------------------------------------
select throws_ok($$ insert into public.roles (organization_id, name, branch_scope, is_owner_role) values ('aaaaaaaa-0000-0000-0000-000000000000','Owner 2','ALL',true) $$,
  '23505', null, 'only one owner role per company');
select throws_ok($$ insert into public.staff_branches (organization_id, user_id, branch_id) values ('aaaaaaaa-0000-0000-0000-000000000000', tests.user_id('salesA1@test.local'), tests.branch('B1')) $$,
  '23503', null, 'cannot assign a company B branch to a company A user');
select tests.create_user('orphan@test.local');
select is((select count(*)::int from public.profiles where email = 'orphan@test.local'), 0, 'auth user without organization gets no profile');
update public.profiles set is_active = false where email = 'salesA1@test.local';
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is(app.has_permission(tests.branch('A1'), 'sales.create'), false, 'deactivated user loses permissions');
select tests.clear_authentication();

select * from finish();
rollback;
