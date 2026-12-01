begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- A second QUANTITY variant with no stock rows yet, and a company B variant.
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('aaaaaaaa-0000-0000-0000-00000000d003', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'QTY2', 'QUANTITY', 349);
insert into public.brands (id, organization_id, name) values ('bbbbbbbb-0000-0000-0000-00000000b001', 'bbbbbbbb-0000-0000-0000-000000000000', 'Xiaomi');
insert into public.product_models (id, organization_id, brand_id, name) values ('bbbbbbbb-0000-0000-0000-00000000c001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000b001', 'Redmi 14C');
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('bbbbbbbb-0000-0000-0000-00000000d001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000c001', 'QTY', 'QUANTITY', 299);

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;

-- Happy path + idempotency (stock clerk at A3; QTY starts at 10) --------------------------------
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
insert into t values ('adj1', public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 5, 'count correction', 'key-00000001'));
select isnt((select id from t where name = 'adj1'), null, 'adjustment returns an id');
select is((select on_hand from public.branch_inventory where branch_id = tests.branch('A3') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002'), 15, 'on_hand 10 -> 15');
select is(public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 5, 'count correction', 'key-00000001'),
  (select id from t where name = 'adj1'), 'identical retry returns the same adjustment');
select is((select on_hand from public.branch_inventory where branch_id = tests.branch('A3') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002'), 15, 'retry does not change stock');
select is((select count(*)::int from public.inventory_movements where movement_type = 'ADJUSTMENT' and organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 1, 'retry does not add a movement');
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 6, 'count correction', 'key-00000001') $$,
  'P0001', 'idempotency_key_reused', 'same key with different payload rejected');
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', -16, 'damaged', 'key-00000002') $$,
  'P0001', 'insufficient_stock', 'cannot go below zero');
select is((select on_hand from public.branch_inventory where branch_id = tests.branch('A3') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002'), 15, 'failed adjustment leaves stock unchanged');
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 1, 'x', 'key-00000003') $$,
  'P0001', 'invalid_input', 'reason is required');
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 0, 'nothing', 'key-00000004') $$,
  'P0001', 'invalid_input', 'zero delta rejected');
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 1, 'found one', 'short') $$,
  'P0001', 'invalid_input', 'idempotency key too short');
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d001', 1, 'found one', 'key-00000005') $$,
  'P0001', 'tracking_method_mismatch', 'serialized variant cannot be adjusted by quantity');

-- Permissions and branch fence -----------------------------------------------------------------
select throws_ok($$ select public.adjust_stock(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d002', 1, 'found one', 'key-00000006') $$,
  'P0001', 'forbidden', 'clerk cannot adjust another branch');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok($$ select public.adjust_stock(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d002', 1, 'found one', 'key-00000007') $$,
  'P0001', 'forbidden', 'salesperson has no inventory.adjust');
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select lives_ok($$ select public.adjust_stock(tests.branch('A2'), 'aaaaaaaa-0000-0000-0000-00000000d003', 3, 'first delivery', 'key-00000008') $$,
  'area manager adjusts in A2; balance row is created on demand');
select is((select on_hand from public.branch_inventory where branch_id = tests.branch('A2') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d003'), 3, 'new balance row has 3');
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 1, 'found one', 'key-00000009') $$,
  'P0001', 'forbidden', 'area manager cannot adjust A3');
select throws_ok($$ select public.adjust_stock(tests.branch('A1'), 'bbbbbbbb-0000-0000-0000-00000000d001', 1, 'found one', 'key-00000010') $$,
  'P0001', 'forbidden', 'cannot adjust another company''s variant');
select tests.clear_authentication();
update public.branch_inventory set reserved = 2 where branch_id = tests.branch('A1') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002';
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select throws_ok($$ select public.adjust_stock(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d002', -9, 'damaged', 'key-00000011') $$,
  'P0001', 'insufficient_stock', 'cannot adjust into reserved stock');

-- Role edits apply immediately ----------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select public.save_role(tests.role('Company A','Stock Clerk'), 'Stock Clerk', '', 'SINGLE', 0,
  array['inventory.view','inventory.receive','transfers.request','transfers.dispatch','transfers.receive']);
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select throws_ok($$ select public.adjust_stock(tests.branch('A3'), 'aaaaaaaa-0000-0000-0000-00000000d002', 1, 'found one', 'key-00000012') $$,
  'P0001', 'forbidden', 'clerk loses inventory.adjust when the role changes');

-- Side effects and reconciliation -------------------------------------------------------------
select tests.clear_authentication();
select is((select count(*)::int from public.stock_adjustments where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 2, 'two adjustments recorded');
select is((select count(*)::int from public.audit_logs where action = 'adjust_stock' and organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 2, 'two audit rows');
select is((select count(*)::int from public.stock_adjustments where organization_id = 'bbbbbbbb-0000-0000-0000-000000000000'), 0, 'nothing written for company B');
select is_empty($$ select * from app.inventory_reconciliation_issues() r join public.branches b on b.id = r.branch_id where b.organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'balances reconcile with the ledger');

select * from finish();
rollback;
