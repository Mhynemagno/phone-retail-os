begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- A1 stock: SER device de002 (1 on hand) and CASE39 ×5.
insert into public.device_units (id, organization_id, variant_id, branch_id) values
  ('aaaaaaaa-0000-0000-0000-0000000de002', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000d001', tests.branch('A1'));
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('aaaaaaaa-0000-0000-0000-00000000d039', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'CASE39', 'QUANTITY', 39);
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand) values
  ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 1),
  ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', 5);
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
select 'aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), v, 'OPENING', q, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local')
from (values ('aaaaaaaa-0000-0000-0000-00000000d001'::uuid, 1), ('aaaaaaaa-0000-0000-0000-00000000d039'::uuid, 5)) as x(v, q);

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.pay(p_code text, p_amount numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('method_id', tests.payment_method('Company A', p_code), 'amount', p_amount)) $$;
create function pg_temp.line(p_sale uuid, p_variant uuid) returns uuid language sql as $$
  select id from public.sale_items where sale_id = p_sale and variant_id = p_variant $$;
create function pg_temp.inv(p_variant uuid) returns public.branch_inventory language sql as $$
  select * from public.branch_inventory where branch_id = tests.branch('A1') and variant_id = p_variant $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Sale: phone 649 + 3 × CASE39 = 766 cash.
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s1', public.complete_sale(tests.branch('A1'), jsonb_build_array(
    jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d001', 'device_unit_id', 'aaaaaaaa-0000-0000-0000-0000000de002', 'quantity', 1, 'discount', 0),
    jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d039', 'quantity', 3, 'discount', 0)),
  pg_temp.pay('CASH', 766), null, 'sale-key-r001'));
select throws_ok(format($$ select public.process_return(%L, '[]'::jsonb, '[]'::jsonb, 'nope', 'ret-key-0000') $$, pg_temp.id('s1')),
  'P0001', 'forbidden', 'salesperson cannot process returns');

-- Returns ---------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select lives_ok(format($$ select public.process_return(%L, jsonb_build_array(jsonb_build_object('sale_item_id', %L, 'quantity', 1)),
  pg_temp.pay('CASH', 39), 'Wrong colour', 'ret-key-0001') $$, pg_temp.id('s1'), pg_temp.line(pg_temp.id('s1'), 'aaaaaaaa-0000-0000-0000-00000000d039')),
  'partial quantity return');
select is((pg_temp.inv('aaaaaaaa-0000-0000-0000-00000000d039')).on_hand, 3, 'returned unit back on hand (5 − 3 + 1)');
select is((pg_temp.inv('aaaaaaaa-0000-0000-0000-00000000d039')).quarantined, 1, '…but in quarantine until inspected');
select throws_ok(format($$ select public.process_return(%L, jsonb_build_array(jsonb_build_object('sale_item_id', %L, 'quantity', 3)),
  pg_temp.pay('CASH', 117), 'Too many', 'ret-key-0002') $$, pg_temp.id('s1'), pg_temp.line(pg_temp.id('s1'), 'aaaaaaaa-0000-0000-0000-00000000d039')),
  'P0001', 'return_exceeds_sale', 'cannot return more than is left');
select throws_ok(format($$ select public.process_return(%L, jsonb_build_array(jsonb_build_object('sale_item_id', %L, 'quantity', 1)),
  pg_temp.pay('CASH', 30), 'Short refund', 'ret-key-0003') $$, pg_temp.id('s1'), pg_temp.line(pg_temp.id('s1'), 'aaaaaaaa-0000-0000-0000-00000000d039')),
  'P0001', 'payment_mismatch', 'refund must match the returned lines');
select lives_ok(format($$ select public.process_return(%L, jsonb_build_array(jsonb_build_object('sale_item_id', %L, 'quantity', 1)),
  pg_temp.pay('CASH', 649), 'Screen fault', 'ret-key-0004') $$, pg_temp.id('s1'), pg_temp.line(pg_temp.id('s1'), 'aaaaaaaa-0000-0000-0000-00000000d001')),
  'phone returned');
select tests.clear_authentication();
select is((select status::text from public.device_units where id = 'aaaaaaaa-0000-0000-0000-0000000de002'), 'QUARANTINE', 'returned phone is quarantined');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is((select count(*)::int from public.assistant_candidates(tests.branch('A1'), 1000, null, null, null, null, null) where sku = 'SER'), 0,
  'quarantined phone is not offered for sale');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok(format($$ select public.void_sale(%L, 'Changed mind', 'void-key-0001') $$, pg_temp.id('s1')),
  'P0001', 'sale_not_voidable', 'a sale with returns cannot be voided');

-- Voids -----------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s2', public.complete_sale(tests.branch('A1'),
  jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d039', 'quantity', 1, 'discount', 0)),
  pg_temp.pay('CARD', 39), null, 'sale-key-r002'));
select throws_ok(format($$ select public.void_sale(%L, 'Changed mind', 'void-key-0002') $$, pg_temp.id('s2')),
  'P0001', 'forbidden', 'salesperson cannot void');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select is(public.void_sale(pg_temp.id('s2'), 'Changed mind', 'void-key-0003'), pg_temp.id('s2'), 'manager voids a same-day sale');
select is(public.void_sale(pg_temp.id('s2'), 'Changed mind', 'void-key-0003'), pg_temp.id('s2'), 'retrying the void is harmless');
select is((select status::text from public.sales where id = pg_temp.id('s2')), 'VOIDED', 'sale marked void (not deleted)');
select is((pg_temp.inv('aaaaaaaa-0000-0000-0000-00000000d039')).on_hand, 3, 'void restores stock exactly');
select is((select count(*)::int from public.payments where sale_id = pg_temp.id('s2') and kind = 'REFUND' and amount = 39), 1, 'payment mirrored as a refund');
select tests.clear_authentication();
update public.sales set created_at = now() - interval '2 days' where id = pg_temp.id('s1');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok(format($$ select public.void_sale(%L, 'Too late', 'void-key-0004') $$, pg_temp.id('s1')),
  'P0001', 'sale_not_voidable', 'only same-day sales can be voided');

-- Quarantine release ----------------------------------------------------------------------------------
select lives_ok($$ select public.release_quarantine(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 'aaaaaaaa-0000-0000-0000-0000000de002', 1, true, 'Inspected OK', 'rel-key-0001') $$,
  'inspected phone back to stock');
select tests.clear_authentication();
select is((select status::text from public.device_units where id = 'aaaaaaaa-0000-0000-0000-0000000de002'), 'IN_STOCK', 'phone sellable again');
select is((pg_temp.inv('aaaaaaaa-0000-0000-0000-00000000d001')).quarantined, 0, 'quarantine cleared');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select lives_ok($$ select public.release_quarantine(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', null, 1, false, 'Box damaged', 'rel-key-0002') $$,
  'damaged unit written off');
select is((pg_temp.inv('aaaaaaaa-0000-0000-0000-00000000d039')).on_hand, 2, 'write-off reduces on hand');
select is((pg_temp.inv('aaaaaaaa-0000-0000-0000-00000000d039')).quarantined, 0, 'and clears quarantine');
select throws_ok($$ select public.release_quarantine(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', null, 1, true, 'Again', 'rel-key-0003') $$,
  'P0001', 'insufficient_stock', 'cannot release more than is quarantined');
select throws_ok($$ select public.release_quarantine(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', null, 1, true, 'x', 'rel-key-0004') $$,
  'P0001', 'invalid_input', 'reason required');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select throws_ok($$ select public.release_quarantine(tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', null, 1, true, 'Hack', 'rel-key-0005') $$,
  'P0001', 'forbidden', 'other company cannot release');
select throws_ok(format($$ select public.void_sale(%L, 'Hack', 'void-key-0005') $$, pg_temp.id('s1')),
  'P0001', 'forbidden', 'other company cannot void');
select tests.clear_authentication();

select is_empty($$ select * from app.inventory_reconciliation_issues() r join public.branches b on b.id = r.branch_id
                   where b.organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'balances reconcile with the ledger');

select * from finish();
rollback;
