begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();
-- An IMEI already in stock (on DEV-A1).
insert into public.device_identifiers (organization_id, device_unit_id, type, value)
values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de001', 'IMEI', tests.imei('35111111', '000009'));

create temp table t (name text primary key, v jsonb);
grant all on t to authenticated;
create function pg_temp.r(p jsonb) returns jsonb language sql as $$ select p $$;
create function pg_temp.good() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('line', 2, 'branch_code', 'a1', 'sku', 'QTY', 'quantity', '5', 'unit_cost', '230'),
    jsonb_build_object('line', 3, 'branch_code', 'A1', 'sku', 'NEW-CASE', 'brand', 'Anker', 'model', 'Case X', 'tracking', 'quantity',
                       'price', '49', 'quantity', '10'),
    jsonb_build_object('line', 4, 'branch_code', 'A1', 'sku', 'NEW-PH', 'brand', 'Nokia', 'model', 'G42', 'tracking', 'serialized',
                       'price', '599', 'imei', tests.imei('35222222', '000001'), 'unit_cost', '450'),
    jsonb_build_object('line', 5, 'branch_code', 'A1', 'sku', 'NEW-PH', 'brand', 'Nokia', 'model', 'G42', 'tracking', 'serialized',
                       'price', '599', 'imei', tests.imei('35222222', '000002'), 'unit_cost', '450')) $$;
create function pg_temp.errs(p jsonb) returns setof text language sql as $$
  select (e ->> 'line') || ':' || (e ->> 'field') from jsonb_array_elements(p -> 'errors') e $$;
create function pg_temp.on_hand(p_branch text, p_sku text) returns int language sql as $$
  select bi.on_hand from public.branch_inventory bi join public.product_variants v on v.id = bi.variant_id
  where bi.branch_id = tests.branch(p_branch) and v.sku = p_sku $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Dry run: a full report, nothing written ----------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
insert into t values ('dry', public.import_opening_stock(pg_temp.good(), false, 'stock.csv', null));
select is((select v -> 'errors' from t where name = 'dry'), '[]'::jsonb, 'clean file has no errors');
select is((select (v ->> 'committed')::boolean from t where name = 'dry'), false, 'dry run commits nothing');
select is((select (v ->> 'new_skus')::int from t where name = 'dry'), 2, 'two new SKUs');
select is((select (v ->> 'units')::int from t where name = 'dry'), 17, '5 + 10 + 2 phones');
select is((select (v ->> 'devices')::int from t where name = 'dry'), 2, 'two phones');
select is((select (v ->> 'without_cost')::int from t where name = 'dry'), 1, 'one row has no cost');
select is((select (v ->> 'adds_to_existing')::int from t where name = 'dry'), 1, 'one row adds to existing stock');
select is(pg_temp.on_hand('A1', 'QTY'), 10, 'dry run left stock alone');
select is_empty($$ select 1 from public.product_variants where sku in ('NEW-CASE', 'NEW-PH') $$, 'dry run created no products');

-- Every problem is reported against its row ---------------------------------------------------------------------
insert into t values ('bad', public.import_opening_stock(jsonb_build_array(
  jsonb_build_object('line', 2, 'branch_code', 'ZZ', 'sku', 'QTY', 'quantity', '1'),
  jsonb_build_object('line', 3, 'branch_code', 'A2', 'sku', 'QTY', 'quantity', '1'),
  jsonb_build_object('line', 4, 'branch_code', 'A1', 'sku', 'SER', 'quantity', '3', 'imei', tests.imei('35222222', '000003')),
  jsonb_build_object('line', 5, 'branch_code', 'A1', 'sku', 'SER', 'imei', '123'),
  jsonb_build_object('line', 6, 'branch_code', 'A1', 'sku', 'SER', 'imei', tests.imei('35222222', '000004')),
  jsonb_build_object('line', 7, 'branch_code', 'A1', 'sku', 'SER', 'imei', tests.imei('35222222', '000004')),
  jsonb_build_object('line', 8, 'branch_code', 'A1', 'sku', 'SER', 'imei', tests.imei('35111111', '000009')),
  jsonb_build_object('line', 9, 'branch_code', 'A1', 'sku', 'SER', 'imei', '3.52222E+14'),
  jsonb_build_object('line', 10, 'branch_code', 'A1', 'sku', 'QTY', 'tracking', 'serialized', 'quantity', '1'),
  jsonb_build_object('line', 11, 'branch_code', 'A1', 'sku', 'NEW-X', 'model', 'X', 'tracking', 'quantity', 'price', '10', 'quantity', '1'),
  jsonb_build_object('line', 12, 'branch_code', 'A1', 'sku', 'QTY', 'quantity', 'abc'),
  jsonb_build_object('line', 13, 'branch_code', 'A1', 'sku', 'QTY', 'quantity', '1', 'unit_cost', '-1'),
  jsonb_build_object('line', 14, 'branch_code', 'A1', 'sku', 'SER')), true, 'bad.csv', 'imp-bad-0001'));
select set_eq($$ select pg_temp.errs(v) from t where name = 'bad' $$,
  array['2:branch_code', '3:branch_code', '4:quantity', '5:imei', '7:imei', '8:imei', '9:imei', '10:tracking', '11:brand', '12:quantity', '13:unit_cost', '14:imei'],
  'each bad row is reported (line 6 is fine; its twin on line 7 is the duplicate)');
select ok((select v -> 'errors' from t where name = 'bad') @> '[{"line": 9, "message": "Excel turned this IMEI into a number. Format the column as Text and export again."}]',
  'scientific-notation IMEIs get a specific message');
select is((select (v ->> 'committed')::boolean from t where name = 'bad'), false, 'a file with errors is never committed');
select is(pg_temp.on_hand('A1', 'QTY'), 10, 'nothing changed');

-- Commit: all rows, one batch ------------------------------------------------------------------------------------
insert into t values ('ok', public.import_opening_stock(pg_temp.good(), true, 'stock.csv', 'imp-key-0001'));
select is((select (v ->> 'committed')::boolean from t where name = 'ok'), true, 'committed');
select is(pg_temp.on_hand('A1', 'QTY'), 15, 'existing SKU: 10 + 5');
select tests.clear_authentication();
select is((select ic.avg_unit_cost from public.inventory_costs ic join public.branch_inventory bi on bi.id = ic.branch_inventory_id
           join public.product_variants v on v.id = bi.variant_id where bi.branch_id = tests.branch('A1') and v.sku = 'QTY'),
  216.6667::numeric(12,4), 'average cost blends the imported cost: (10 × 210 + 5 × 230) / 15');
select is_empty($$ select 1 from public.inventory_costs ic join public.branch_inventory bi on bi.id = ic.branch_inventory_id
                   join public.product_variants v on v.id = bi.variant_id where v.sku = 'NEW-CASE' $$, 'no cost is invented');
select is(pg_temp.on_hand('A1', 'NEW-CASE'), 10, 'new quantity SKU in stock');
select is(pg_temp.on_hand('A1', 'NEW-PH'), 2, 'new phones in stock');
select is((select count(*)::int from public.device_units du join public.product_variants v on v.id = du.variant_id
           join public.device_unit_costs c on c.device_unit_id = du.id where v.sku = 'NEW-PH' and du.status = 'IN_STOCK' and c.acquisition_cost = 450), 2,
  'each phone is a device with its cost');
select is((select count(*)::int from public.device_identifiers where value in (tests.imei('35222222', '000001'), tests.imei('35222222', '000002'))), 2, 'IMEIs recorded');
select is((select tracking_method::text || '/' || imei_count from public.product_variants where sku = 'NEW-PH'), 'SERIALIZED/1', 'new phone SKU');
select is((select b.name || ' ' || m.name from public.product_variants v join public.product_models m on m.id = v.model_id join public.brands b on b.id = m.brand_id
           where v.sku = 'NEW-CASE'), 'Anker Case X', 'brand and model created');
select is((select count(*)::int from public.inventory_movements where ref_type = 'import' and movement_type = 'OPENING'), 4, 'one opening movement per row and per phone');
select is((select count(*)::int from public.audit_logs where action = 'import_opening_stock'), 1, 'audited');

-- Retries and key reuse ---------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select is((public.import_opening_stock(pg_temp.good(), true, 'stock.csv', 'imp-key-0001') ->> 'batch_id'), (select v ->> 'batch_id' from t where name = 'ok'),
  'retry with the same key returns the same batch');
select is(pg_temp.on_hand('A1', 'QTY'), 15, 'retry adds nothing');
select throws_ok($$ select public.import_opening_stock('[{"line":2,"branch_code":"A1","sku":"QTY","quantity":"1"}]'::jsonb, true, 'x.csv', 'imp-key-0001') $$,
  'P0001', 'idempotency_key_reused', 'same key, different file');
select throws_ok($$ select public.import_opening_stock('[]'::jsonb, false, 'x.csv', null) $$, 'P0001', 'invalid_input', 'empty file');
select throws_ok($$ select public.import_opening_stock((select jsonb_agg(jsonb_build_object('line', g, 'branch_code', 'A1', 'sku', 'QTY', 'quantity', '1'))
                    from generate_series(1, 5001) g), false, 'x.csv', null) $$, 'P0001', 'invalid_input', 'over 5,000 rows');
select throws_ok($$ select public.import_opening_stock(pg_temp.good(), true, 'x.csv', 'short') $$, 'P0001', 'invalid_input', 'commit needs a proper key');

-- Review fixes ----------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select is((public.import_opening_stock('[{"line":2,"branch_code":"A2","sku":"QTY","quantity":"1"}]'::jsonb, false, 'x.csv', null) -> 'errors' -> 0 ->> 'field'),
  'branch_code', 'sanity: A2 still refused for this manager');
select is((public.import_opening_stock(jsonb_build_array(jsonb_build_object('line', 2, 'branch_code', 'A1', 'sku', 'NEW-RAM', 'brand', 'B', 'model', 'Ram',
  'tracking', 'quantity', 'price', '10', 'quantity', '1', 'unit_cost', '5', 'ram_gb', '4.0', 'storage_gb', '128.0')), true, 'ram.csv', 'imp-ram-0001') ->> 'committed'),
  'true', 'a decimal-looking RAM that passed the check also imports');
select set_eq($$ select pg_temp.errs(public.import_opening_stock(jsonb_build_array(
    jsonb_build_object('line', 2, 'branch_code', 'A1', 'sku', 'NEW-MIX', 'brand', 'B', 'model', 'Mix', 'tracking', 'quantity', 'price', '10', 'quantity', '5', 'unit_cost', '100'),
    jsonb_build_object('line', 3, 'branch_code', 'A1', 'sku', 'NEW-MIX', 'brand', 'B', 'model', 'Mix', 'tracking', 'quantity', 'price', '10', 'quantity', '10'),
    jsonb_build_object('line', 4, 'branch_code', 'A1', 'sku', 'QTY', 'quantity', '1')), false, 'x.csv', null)) $$,
  array['3:unit_cost', '4:unit_cost'], 'cost-less units never take on other units'' cost (in the file, or the stock already there)');
select is((public.import_opening_stock(pg_temp.good(), false, 'again.csv', null) -> 'errors' -> 0 ->> 'field'), 'file',
  'the exact same file again is caught before it doubles stock');
select tests.clear_authentication();
update public.product_variants set imei_count = 0 where sku = 'SER';
insert into public.product_variants (organization_id, model_id, sku, tracking_method, default_price, is_active)
values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'OLD', 'QUANTITY', 1, false);
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select set_eq($$ select pg_temp.errs(public.import_opening_stock(jsonb_build_array(
    jsonb_build_object('line', 2, 'branch_code', 'A1', 'sku', 'SER', 'imei', tests.imei('35222222', '000099')),
    jsonb_build_object('line', 3, 'branch_code', 'A1', 'sku', 'OLD', 'quantity', '1')), false, 'x.csv', null)) $$,
  array['2:imei', '3:sku'], 'products without IMEIs, and archived products, are refused');
select tests.clear_authentication();

-- Permissions -------------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select set_eq($$ select pg_temp.errs(public.import_opening_stock(jsonb_build_array(
    jsonb_build_object('line', 2, 'branch_code', 'A3', 'sku', 'QTY', 'quantity', '1', 'unit_cost', '210'),
    jsonb_build_object('line', 3, 'branch_code', 'A3', 'sku', 'NEW-Y', 'brand', 'B', 'model', 'Y', 'tracking', 'quantity', 'price', '1', 'quantity', '1')),
    false, 'x.csv', null)) $$, array['3:sku'], 'a stock clerk can add stock but not create products');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok($$ select public.import_opening_stock(pg_temp.good(), false, 'x.csv', null) $$, 'P0001', 'forbidden', 'salesperson cannot import');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select set_eq($$ select pg_temp.errs(public.import_opening_stock('[{"line":2,"branch_code":"A1","sku":"QTY","quantity":"1"}]'::jsonb, false, 'x.csv', null)) $$,
  array['2:branch_code', '2:sku'], 'company B cannot see A''s branches or SKUs');
select tests.clear_authentication();

select is_empty($$ select * from app.inventory_reconciliation_issues() $$, 'every balance agrees with the ledger');

select * from finish();
rollback;
