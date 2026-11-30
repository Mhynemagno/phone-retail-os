begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- SER = aaaa…d001 (SERIALIZED), QTY = aaaa…d002 (QUANTITY, on_hand 10 @ 210 in A1/A2/A3).
insert into public.brands (id, organization_id, name) values ('bbbbbbbb-0000-0000-0000-00000000b001', 'bbbbbbbb-0000-0000-0000-000000000000', 'Xiaomi');
insert into public.product_models (id, organization_id, brand_id, name) values ('bbbbbbbb-0000-0000-0000-00000000c001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000b001', 'Redmi');
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('bbbbbbbb-0000-0000-0000-00000000d001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000c001', 'QTY', 'QUANTITY', 299);

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.ser_on_hand() returns int language sql as $$
  select coalesce((select on_hand from public.branch_inventory where branch_id = tests.branch('A3') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d001'), 0) $$;
create function pg_temp.qty_row() returns public.branch_inventory language sql as $$
  select * from public.branch_inventory where branch_id = tests.branch('A3') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002' $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.authenticate_as(tests.user_id('clerkA3@test.local'));

-- Scenario 1: receive a serialized phone by IMEI; duplicates rejected ------------------------
insert into t values ('r1', public.create_receipt(tests.branch('A3'), 'Gulf Distribution', 'INV-1001'));
insert into t values ('l1', public.add_receipt_item(pg_temp.id('r1'), 'aaaaaaaa-0000-0000-0000-00000000d001', array[tests.imei('35098765','000001')], 520));
select is(pg_temp.ser_on_hand(), 0, 'draft scan does not change stock');
select throws_ok(format($$ select public.add_receipt_item(%L, 'aaaaaaaa-0000-0000-0000-00000000d001', array[%L], 520) $$, pg_temp.id('r1'), tests.imei('35098765','000001')),
  'P0001', 'duplicate_identifier', 'same IMEI twice in one draft rejected');
select is(public.commit_receipt(pg_temp.id('r1'), 'commit-key-0001'), pg_temp.id('r1'), 'commit returns the receipt id');
select is(pg_temp.ser_on_hand(), 1, 'stock +1 after commit');
select is((select count(*)::int from public.device_identifiers where value = tests.imei('35098765','000001')), 1, 'one device identifier created');
select tests.clear_authentication(); -- clerks have no costs.view; check as admin
select is((select dc.acquisition_cost from public.device_unit_costs dc join public.device_identifiers di on di.device_unit_id = dc.device_unit_id where di.value = tests.imei('35098765','000001')), 520.00::numeric(12,2), 'device keeps its acquisition cost');
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select is((select count(*)::int from public.inventory_movements where movement_type = 'RECEIPT' and organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 1, 'one RECEIPT movement');
select is(public.commit_receipt(pg_temp.id('r1'), 'commit-key-0001'), pg_temp.id('r1'), 'retrying the commit returns the same id');
select is(pg_temp.ser_on_hand(), 1, 'retry does not add stock');
insert into t values ('r2', public.create_receipt(tests.branch('A3'), null, null));
select throws_ok(format($$ select public.add_receipt_item(%L, 'aaaaaaaa-0000-0000-0000-00000000d001', array[%L], 520) $$, pg_temp.id('r2'), tests.imei('35098765','000001')),
  'P0001', 'duplicate_identifier', 'IMEI already in stock rejected in a new draft');

-- Scenario 2: dual-SIM is one device with two IMEIs -----------------------------------------
insert into t values ('l2', public.add_receipt_item(pg_temp.id('r2'), 'aaaaaaaa-0000-0000-0000-00000000d001', array[tests.imei('35098765','000002')], 520));
select lives_ok(format($$ select public.add_receipt_identifier(%L, %L) $$, pg_temp.id('l2'), tests.imei('35098765','000003')), 'second IMEI added to the line');
select throws_ok(format($$ select public.add_receipt_identifier(%L, %L) $$, pg_temp.id('l2'), tests.imei('35098765','000004')),
  'P0001', 'invalid_input', 'a phone has at most two IMEIs');
select lives_ok(format($$ select public.commit_receipt(%L, 'commit-key-0002') $$, pg_temp.id('r2')), 'dual-SIM receipt commits');
select is((select count(distinct device_unit_id)::int from public.device_identifiers where value in (tests.imei('35098765','000002'), tests.imei('35098765','000003'))), 1,
  'both IMEIs belong to one device');
select is(pg_temp.ser_on_hand(), 2, 'dual-SIM phone adds one unit, not two');

-- Scenario 3: quantity stock by repeated scans, weighted-average cost ------------------------
insert into t values ('r3', public.create_receipt(tests.branch('A3'), 'Gulf Distribution', 'INV-1003'));
select public.add_receipt_item(pg_temp.id('r3'), 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 200);
select public.add_receipt_item(pg_temp.id('r3'), 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 200);
select public.add_receipt_item(pg_temp.id('r3'), 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 200);
select is((select count(*)::int from public.purchase_receipt_lines where receipt_id = pg_temp.id('r3')), 1, 'three scans merge into one line');
select is((select quantity from public.purchase_receipt_lines where receipt_id = pg_temp.id('r3')), 3, 'line quantity is 3');
select lives_ok(format($$ select public.commit_receipt(%L, 'commit-key-0003') $$, pg_temp.id('r3')), 'quantity receipt commits');
select is((pg_temp.qty_row()).on_hand, 13, 'on_hand 10 -> 13');
select tests.clear_authentication();
select is((select avg_unit_cost from public.inventory_costs where branch_inventory_id = (pg_temp.qty_row()).id), 207.6923::numeric(12,4), 'weighted average cost');
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));

-- Validation ---------------------------------------------------------------------------------
insert into t values ('r4', public.create_receipt(tests.branch('A3'), null, null));
select throws_ok(format($$ select public.add_receipt_item(%L, 'aaaaaaaa-0000-0000-0000-00000000d001', array['490154203237519'], 1) $$, pg_temp.id('r4')),
  'P0001', 'invalid_identifier', 'IMEI failing Luhn rejected');
select throws_ok(format($$ select public.add_receipt_item(%L, 'aaaaaaaa-0000-0000-0000-00000000d001', '{}', 1) $$, pg_temp.id('r4')),
  'P0001', 'invalid_input', 'serialized item needs an identifier');
select throws_ok(format($$ select public.commit_receipt(%L, 'commit-key-0004') $$, pg_temp.id('r4')),
  'P0001', 'invalid_input', 'empty receipt cannot be committed');
select public.add_receipt_item(pg_temp.id('r4'), 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', null);
select throws_ok(format($$ select public.commit_receipt(%L, 'commit-key-0005') $$, pg_temp.id('r4')),
  'P0001', 'missing_cost', 'every line needs a cost');
select throws_ok(format($$ select public.add_receipt_item(%L, 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 1) $$, pg_temp.id('r1')),
  'P0001', 'receipt_not_draft', 'cannot add to a committed receipt');
select lives_ok(format($$ select public.cancel_receipt(%L) $$, pg_temp.id('r4')), 'draft can be cancelled');
select throws_ok(format($$ select public.add_receipt_item(%L, 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 1) $$, pg_temp.id('r4')),
  'P0001', 'receipt_not_draft', 'cannot add to a cancelled receipt');

-- Permissions and company isolation ----------------------------------------------------------
select throws_ok(format($$ select public.create_receipt(%L, null, null) $$, tests.branch('A1')),
  'P0001', 'forbidden', 'clerk cannot receive into another branch');
insert into t values ('r5', public.create_receipt(tests.branch('A3'), null, null));
select throws_ok(format($$ select public.add_receipt_item(%L, 'bbbbbbbb-0000-0000-0000-00000000d001', '{}', 1) $$, pg_temp.id('r5')),
  'P0001', 'forbidden', 'cannot receive another company''s product');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok(format($$ select public.create_receipt(%L, null, null) $$, tests.branch('A1')),
  'P0001', 'forbidden', 'salesperson cannot receive stock');
select is((select count(*)::int from public.purchase_receipts), 0, 'salesperson sees no receipts');
select tests.clear_authentication();

-- Ledger and audit ---------------------------------------------------------------------------
select is_empty($$ select * from app.inventory_reconciliation_issues() r join public.branches b on b.id = r.branch_id
                   where b.organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'balances reconcile with the ledger');
select is((select count(*)::int from public.audit_logs where action = 'commit_receipt' and organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 3,
  'one audit row per committed receipt');

select * from finish();
rollback;
