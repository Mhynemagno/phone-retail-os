begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- SER (d001) has devices DEV-A1 (de001 @A1, cost 520) and DEV-A3; give A1 a balance row for it, plus a 2nd A1 device.
insert into public.device_units (id, organization_id, variant_id, branch_id) values
  ('aaaaaaaa-0000-0000-0000-0000000de002', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000d001', tests.branch('A1'));
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 2);
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 'OPENING', 2, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local'));
-- A 39 AED item to check the VAT example, 5 in stock at A1.
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('aaaaaaaa-0000-0000-0000-00000000d039', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'CASE39', 'QUANTITY', 39);
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', 5);
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', 'OPENING', 5, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local'));

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.items(p_device uuid, p_disc numeric, p_qty int) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d001', 'device_unit_id', p_device, 'quantity', 1, 'discount', p_disc),
    jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d002', 'quantity', p_qty, 'discount', 0)) $$;
create function pg_temp.pay(p_code text, p_amount numeric) returns jsonb language sql as $$
  select jsonb_build_object('method_id', tests.payment_method('Company A', p_code), 'amount', p_amount, 'reference', 'REF-' || p_code) $$;
create function pg_temp.on_hand(p_branch text, p_variant uuid) returns int language sql as $$
  select on_hand from public.branch_inventory where branch_id = tests.branch(p_branch) and variant_id = p_variant $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Happy path: device (649 − 30) + 2 × 299 = 1217, split Cash 500 + Tabby 717 ---------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s1', public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de001', 30, 2),
  jsonb_build_array(pg_temp.pay('CASH', 500), pg_temp.pay('TABBY', 717)), 'Walk-in', 'sale-key-0001'));
select isnt(pg_temp.id('s1'), null, 'sale recorded');
select is((select gross_total from public.sales where id = pg_temp.id('s1')), 1217.00::numeric(12,2), 'gross total');
select is((select vat_total from public.sales where id = pg_temp.id('s1')), 57.96::numeric(12,2), 'VAT is the sum of line VATs (29.48 + 28.48)');
select is((select net_total + vat_total - gross_total from public.sales where id = pg_temp.id('s1')), 0::numeric, 'net + VAT = gross');
select is((select discount_total from public.sales where id = pg_temp.id('s1')), 30.00::numeric(12,2), 'discount recorded');
select is((select count(*)::int from public.payments where sale_id = pg_temp.id('s1')), 2, 'split payment recorded');
select is((select status from public.payments where sale_id = pg_temp.id('s1') limit 1), 'RECORDED', 'payments are recorded, not verified');
select tests.clear_authentication();
select is((select status::text from public.device_units where id = 'aaaaaaaa-0000-0000-0000-0000000de001'), 'SOLD', 'device sold');
select is(pg_temp.on_hand('A1', 'aaaaaaaa-0000-0000-0000-00000000d001'), 1, 'serialized stock −1');
select is(pg_temp.on_hand('A1', 'aaaaaaaa-0000-0000-0000-00000000d002'), 8, 'quantity stock −2');
select is((select count(*)::int from public.inventory_movements where movement_type = 'SALE' and ref_id = pg_temp.id('s1')), 2, 'two SALE movements');
select is((select sum(c.unit_cost)::numeric from public.sale_item_costs c join public.sale_items i on i.id = c.sale_item_id where i.sale_id = pg_temp.id('s1')),
  730.0000::numeric, 'cost snapshot: device 520 + average 210');

-- VAT example: AED 39 = 37.14 + 1.86 ------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s39', public.complete_sale(tests.branch('A1'),
  jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d039', 'quantity', 1, 'discount', 0)),
  jsonb_build_array(pg_temp.pay('CASH', 39)), null, 'sale-key-0039'));
select is((select vat_amount from public.sale_items where sale_id = pg_temp.id('s39')), 1.86::numeric(12,2), 'AED 39 includes 1.86 VAT');

-- Idempotency -----------------------------------------------------------------------------------------
select is(public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de001', 30, 2),
  jsonb_build_array(pg_temp.pay('CASH', 500), pg_temp.pay('TABBY', 717)), 'Walk-in', 'sale-key-0001'), pg_temp.id('s1'), 'retry returns the same sale');
select is(pg_temp.on_hand('A1', 'aaaaaaaa-0000-0000-0000-00000000d002'), 8, 'retry deducts nothing');

-- Rejections ------------------------------------------------------------------------------------------
select throws_ok($$ select public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de002', 40, 1),
  jsonb_build_array(pg_temp.pay('CASH', 908)), null, 'sale-key-0002') $$, 'P0001', 'discount_too_high', 'salesperson discount over 5% rejected');
select throws_ok($$ select public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de001', 0, 1),
  jsonb_build_array(pg_temp.pay('CASH', 948)), null, 'sale-key-0003') $$, 'P0001', 'device_unavailable', 'sold device cannot be sold again');
select throws_ok($$ select public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de003', 0, 1),
  jsonb_build_array(pg_temp.pay('CASH', 948)), null, 'sale-key-0004') $$, 'P0001', 'device_unavailable', 'device at another branch cannot be sold here');
select throws_ok($$ select public.complete_sale(tests.branch('A1'), jsonb_build_array(
    jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d001', 'device_unit_id', 'aaaaaaaa-0000-0000-0000-0000000de002', 'quantity', 1, 'discount', 0),
    jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d001', 'device_unit_id', 'aaaaaaaa-0000-0000-0000-0000000de002', 'quantity', 1, 'discount', 0)),
  jsonb_build_array(pg_temp.pay('CASH', 1298)), null, 'sale-key-0005') $$, 'P0001', 'invalid_input', 'same device twice rejected');
select throws_ok($$ select public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de002', 0, 9),
  jsonb_build_array(pg_temp.pay('CASH', 3340)), null, 'sale-key-0006') $$, 'P0001', 'insufficient_stock', 'cannot sell more than available');
select throws_ok($$ select public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de002', 0, 1),
  jsonb_build_array(pg_temp.pay('CASH', 900)), null, 'sale-key-0007') $$, 'P0001', 'payment_mismatch', 'payments must equal the total');
select throws_ok(format($$ select public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de002', 0, 1),
  jsonb_build_array(jsonb_build_object('method_id', %L, 'amount', 948)), null, 'sale-key-0008') $$, tests.payment_method('Company B', 'CASH')),
  'P0001', 'forbidden', 'another company''s payment method rejected');
select throws_ok($$ select public.complete_sale(tests.branch('A1'), pg_temp.items('aaaaaaaa-0000-0000-0000-0000000de002', 0, 1),
  jsonb_build_array(pg_temp.pay('CASH', 948)), null, 'sale-key-0001') $$, 'P0001', 'idempotency_key_reused', 'key reuse with different items rejected');
select is((select status::text from public.device_units where id = 'aaaaaaaa-0000-0000-0000-0000000de002'), 'IN_STOCK', 'rejected sales changed nothing');

-- Permissions -----------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select public.save_role(null, 'Cashier', '', 'SINGLE', 0, array['sales.create']);
select tests.clear_authentication();
select tests.assign('unassignedA@test.local', 'Cashier', '{A1}');
select tests.authenticate_as(tests.user_id('unassignedA@test.local'));
select throws_ok($$ select public.complete_sale(tests.branch('A1'), jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d039', 'quantity', 1, 'discount', 1)),
  jsonb_build_array(pg_temp.pay('CASH', 38)), null, 'sale-key-0009') $$, 'P0001', 'forbidden', 'no discount without sales.discount');
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select throws_ok($$ select public.complete_sale(tests.branch('A3'), jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d039', 'quantity', 1, 'discount', 0)),
  '[{"method_id":"00000000-0000-0000-0000-000000000000","amount":39}]'::jsonb, null, 'sale-key-0010') $$, 'P0001', 'forbidden', 'stock clerk cannot sell');

-- Quarantined units are not sellable -----------------------------------------------------------------
select tests.clear_authentication();
update public.branch_inventory set quarantined = 4 where branch_id = tests.branch('A1') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d039';
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok($$ select public.complete_sale(tests.branch('A1'), jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d039', 'quantity', 1, 'discount', 0)),
  jsonb_build_array(pg_temp.pay('CASH', 39)), null, 'sale-key-0011') $$, 'P0001', 'insufficient_stock', 'quarantined units are excluded');
insert into t values ('m1', public.complete_sale(tests.branch('A1'),
  jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d002', 'quantity', 1, 'discount', 0)),
  jsonb_build_array(pg_temp.pay('CARD', 299)), null, 'sale-key-0012'));

-- Visibility ------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select set_eq($$ select id from public.sales $$, array[pg_temp.id('s1'), pg_temp.id('s39')], 'salesperson sees only their own sales');
select is((select count(*)::int from public.sale_item_costs), 0, 'salesperson cannot see cost snapshots');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select is((select count(*)::int from public.sales), 3, 'branch manager sees all branch sales');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is((select count(*)::int from public.sales), 0, 'other company sees nothing');
select tests.clear_authentication();

select is_empty($$ select * from app.inventory_reconciliation_issues() r join public.branches b on b.id = r.branch_id
                   where b.organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'balances reconcile with the ledger');
select is((select count(*)::int from public.audit_logs where action = 'complete_sale' and organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 3, 'one audit row per sale');

select * from finish();
rollback;
