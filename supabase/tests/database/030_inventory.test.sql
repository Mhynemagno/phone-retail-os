begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- Balance constraints -------------------------------------------------------------------------
select throws_ok($$ update public.branch_inventory set on_hand = -1 where branch_id = tests.branch('A1') $$,
  '23514', null, 'on_hand cannot go negative');
select throws_ok($$ update public.branch_inventory set on_hand = 1, reserved = 2 where branch_id = tests.branch('A1') $$,
  '23514', null, 'reserved cannot exceed on_hand');

-- Device identifiers ----------------------------------------------------------------------------
select lives_ok($$ insert into public.device_identifiers (organization_id, device_unit_id, type, value) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de001', 'IMEI', '012345678901237'),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de001', 'IMEI', '356789012345672') $$,
  'dual-SIM device gets two IMEIs');
select is((select count(distinct device_unit_id)::int from public.device_identifiers where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 1, 'two IMEIs, one physical device');
select is((select value from public.device_identifiers where value like '0%'), '012345678901237', 'IMEI leading zero preserved');
select throws_ok($$ insert into public.device_identifiers (organization_id, device_unit_id, type, value) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de003', 'IMEI', '012345678901237') $$,
  '23505', null, 'same IMEI on another device (other branch) rejected');
select throws_ok($$ insert into public.device_identifiers (organization_id, device_unit_id, type, value) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de003', 'IMEI', '12345') $$,
  '23514', null, 'IMEI must be 15 digits');
select throws_ok($$ insert into public.device_identifiers (organization_id, device_unit_id, type, value) values
  ('bbbbbbbb-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de003', 'SERIAL', 'X1') $$,
  '23503', null, 'identifier cannot attach to another company''s device');

-- Append-only ledger and audit log ----------------------------------------------------------------
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d002', 'OPENING', 10,
        'test', gen_random_uuid(), tests.user_id('ownerA@test.local'));
select throws_ok($$ update public.inventory_movements set qty_delta = 5 $$, 'P0001', 'append_only', 'ledger rows cannot be updated');
select throws_ok($$ delete from public.inventory_movements $$, 'P0001', 'append_only', 'ledger rows cannot be deleted');
insert into public.audit_logs (organization_id, action, entity_type) values ('aaaaaaaa-0000-0000-0000-000000000000', 'test', 'test');
select throws_ok($$ update public.audit_logs set action = 'x' $$, 'P0001', 'append_only', 'audit rows cannot be updated');
select throws_ok($$ delete from public.audit_logs $$, 'P0001', 'append_only', 'audit rows cannot be deleted');

-- No client writes --------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok(format($$ insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
  values ('aaaaaaaa-0000-0000-0000-000000000000', %L, 'aaaaaaaa-0000-0000-0000-00000000d001', 5) $$, tests.branch('A1')),
  '42501', null, 'manager cannot write balances directly');
select throws_ok($$ update public.branch_inventory set on_hand = 99 $$, '42501', null, 'manager cannot edit balances directly');
select throws_ok($$ insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
  values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d002', 'ADJUSTMENT', 1, 'x', gen_random_uuid(), auth.uid()) $$,
  '42501', null, 'manager cannot write the ledger directly');

-- Cost visibility -----------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is((select count(*)::int from public.device_unit_costs), 0, 'salesperson sees no device costs');
select is((select count(*)::int from public.inventory_costs), 0, 'salesperson sees no average costs');
select is((select count(*)::int from public.device_units), 1, 'salesperson still sees the device in A1');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select is((select count(*)::int from public.device_unit_costs), 1, 'branch manager sees A1 device cost only');
select is((select count(*)::int from public.inventory_costs), 1, 'branch manager sees A1 average cost only');
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select is((select count(*)::int from public.device_unit_costs), 0, 'stock clerk sees no costs (no costs.view)');
select is((select count(*)::int from public.device_units), 1, 'stock clerk sees the A3 device');

-- Branch fence --------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select set_eq($$ select b.code from public.branch_inventory bi join public.branches b on b.id = bi.branch_id $$,
  array['A1'], 'salesperson sees only A1 stock');
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select set_eq($$ select b.code from public.branch_inventory bi join public.branches b on b.id = bi.branch_id $$,
  array['A1','A2'], 'area manager sees A1 and A2 stock, not A3');
select is((select count(*)::int from public.device_identifiers), 2, 'area manager sees identifiers of devices in their branches');
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select is((select count(*)::int from public.device_identifiers), 0, 'clerk in A3 cannot see A1 device identifiers');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is((select count(*)::int from public.branch_inventory), 0, 'company B sees no company A stock');
select tests.clear_authentication();

select * from finish();
rollback;
