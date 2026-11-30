begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- A second phone at A1 (cost 500) and a balance row for SER at A1; Tabby charges a 5% fee.
insert into public.device_units (id, organization_id, variant_id, branch_id) values
  ('aaaaaaaa-0000-0000-0000-0000000de002', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000d001', tests.branch('A1'));
insert into public.device_unit_costs (device_unit_id, organization_id, acquisition_cost)
values ('aaaaaaaa-0000-0000-0000-0000000de002', 'aaaaaaaa-0000-0000-0000-000000000000', 500);
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 2);
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 'OPENING', 2, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local'));
update public.payment_methods set fee_pct = 5 where code = 'TABBY';

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.qty(p_qty int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d002', 'quantity', p_qty, 'discount', 0)) $$;
create function pg_temp.pay(p_code text, p_amount numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('method_id', tests.payment_method('Company A', p_code), 'amount', p_amount)) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Sales ---------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s1', public.complete_sale(tests.branch('A1'), pg_temp.qty(2), pg_temp.pay('CASH', 598), null, 'rep-sale-0001'));
select tests.authenticate_as(tests.user_id('mgrA1@test.local')); -- 49 off 649 is above a salesperson's 5%
insert into t values ('s2', public.complete_sale(tests.branch('A1'), jsonb_build_array(jsonb_build_object(
  'variant_id', 'aaaaaaaa-0000-0000-0000-00000000d001', 'device_unit_id', 'aaaaaaaa-0000-0000-0000-0000000de001', 'quantity', 1, 'discount', 49)),
  pg_temp.pay('TABBY', 600), null, 'rep-sale-0002'));
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s3', public.complete_sale(tests.branch('A1'), pg_temp.qty(1), pg_temp.pay('CASH', 299), null, 'rep-sale-0003'));
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select public.void_sale(pg_temp.id('s3'), 'Rang up twice', 'rep-void-0003');
select public.process_return(pg_temp.id('s1'),
  jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('s1')), 'quantity', 1)),
  pg_temp.pay('CASH', 299), 'Changed mind', 'rep-ret-0001');
select tests.authenticate_as(tests.user_id('areaA@test.local'));
insert into t values ('s4', public.complete_sale(tests.branch('A2'), pg_temp.qty(1), pg_temp.pay('CASH', 299), null, 'rep-sale-0004'));
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s5', public.complete_sale(tests.branch('A1'), pg_temp.qty(3), pg_temp.pay('CASH', 897), null, 'rep-sale-0005'));
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select public.process_return(pg_temp.id('s5'),
  jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('s5')), 'quantity', 1)),
  pg_temp.pay('CASH', 299), 'Return ' || n, 'rep-ret-10' || n) from generate_series(1, 3) n;
select tests.clear_authentication();
update public.sales set created_at = '2026-10-05 08:00Z' where id = pg_temp.id('s5');
update public.payments set created_at = '2026-10-05 08:00Z' where sale_id = pg_temp.id('s5') and return_id is null;
update public.sale_returns set created_at = '2026-10-06 08:00Z' where sale_id = pg_temp.id('s5');
update public.payments set created_at = '2026-10-06 08:00Z' where sale_id = pg_temp.id('s5') and return_id is not null;

-- Put them on known business dates (Asia/Dubai = UTC+4). s2 at 21:30 UTC is the next Dubai day.
update public.sales set created_at = '2026-11-10 08:00Z' where id in (pg_temp.id('s1'), pg_temp.id('s3'), pg_temp.id('s4'));
update public.sales set created_at = '2026-11-10 21:30Z' where id = pg_temp.id('s2');
update public.payments p set created_at = s.created_at from public.sales s where s.id = p.sale_id and p.return_id is null;
update public.sale_returns set created_at = '2026-11-12 06:00Z' where sale_id = pg_temp.id('s1');
update public.payments set created_at = '2026-11-12 06:00Z' where return_id is not null and sale_id = pg_temp.id('s1');

create function pg_temp.row(p_branch text, p_date date) returns public.report_sales_daily_row language sql as $$
  select r from public.report_sales_daily(null, '2026-11-01', '2026-11-30') r where r.branch_id = tests.branch(p_branch) and r.business_date = p_date $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Owner: daily sales -----------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((pg_temp.row('A1', '2026-11-10')).sales_count, 1, 'voided sale left out; 21:30 UTC sale is not on the 10th');
select is((pg_temp.row('A1', '2026-11-10')).net_sales, 569.52::numeric, '2 × 299 incl. 5% VAT = 569.52 net');
select is((pg_temp.row('A1', '2026-11-10')).vat, 28.48::numeric, 'VAT 28.48');
select is((pg_temp.row('A1', '2026-11-10')).cogs, 420.00::numeric, 'COGS 2 × 210');
select is((pg_temp.row('A1', '2026-11-11')).sales_count, 1, '21:30 UTC on the 10th is the 11th in Dubai');
select is((pg_temp.row('A1', '2026-11-11')).discounts, 49.00::numeric, 'discount recorded');
select is((pg_temp.row('A1', '2026-11-11')).cogs, 520.00::numeric, 'phone COGS is its own acquisition cost');
select is((pg_temp.row('A1', '2026-11-11')).payment_fees, 30.00::numeric, 'Tabby 5% of 600');
select is((pg_temp.row('A1', '2026-11-12')).sales_count, 0, 'return day has no sales');
select is((pg_temp.row('A1', '2026-11-12')).returns_gross, 299.00::numeric, 'return gross on the return day');
select is((pg_temp.row('A1', '2026-11-12')).returns_net, 284.76::numeric, 'return net is half the line net');
select is((pg_temp.row('A1', '2026-11-12')).returns_cogs, 210.00::numeric, 'returned unit cost');
select is((pg_temp.row('A2', '2026-11-10')).net_sales, 284.76::numeric, 'A2 sale by its selling branch');
select is((select count(*)::int from public.report_sales_daily(null, '2026-11-01', '2026-11-30')), 4, 'one row per branch-day with activity');
select is((select sum(net_sales) from public.report_sales_daily(null, '2026-11-01', '2026-11-30')),
          (select sum(i.net_amount) from public.sale_items i join public.sales s on s.id = i.sale_id
            where s.status = 'COMPLETED' and s.created_at >= '2026-10-31 20:00Z'),
          'daily net sales add up to the completed sale lines (no join double counting)');

select is((select sum(net_sales) - sum(returns_net) from public.report_sales_daily(null, '2026-10-01', '2026-10-31')), 0.00::numeric,
  'a line returned over three visits nets to exactly zero (stored return split, not re-rounded)');
select is((select sum(vat) - sum(returns_vat) from public.report_sales_daily(null, '2026-10-01', '2026-10-31')), 0.00::numeric, 'and so does its VAT');
select is((select net_sales from public.report_products(null, '2026-10-01', '2026-10-31') where sku = 'QTY'), 0.00::numeric, 'product net after full return is 0');

-- Payments, products, staff, stock --------------------------------------------------------------------------
select is((select sum(received - refunded) from public.report_payments(array[tests.branch('A1')], '2026-11-01', '2026-11-30') where method_code = 'CASH'),
  299.00::numeric, 'A1 cash: 598 + 299 (voided) − 299 (void refund) − 299 (return)');
select is((select sum(fees) from public.report_payments(null, '2026-11-01', '2026-11-30')), 30.00::numeric, 'fees in the payments report');
select is((select units from public.report_products(null, '2026-11-01', '2026-11-30') where sku = 'QTY'), 2, 'QTY units: 2 + 1 − 1 returned (void excluded)');
select is((select units from public.report_products(null, '2026-11-01', '2026-11-30') where sku = 'SER'), 1, 'SER units');
select is((select sales_count from public.report_staff(null, '2026-11-01', '2026-11-30') where cashier_id = tests.user_id('salesA1@test.local')), 1,
  'staff: sales rung up, voided excluded');
select is((select on_hand from public.report_stock(array[tests.branch('A1')]) where sku = 'QTY'), 9, 'A1 QTY on hand 10 − 2 + 1 returned');
select is((select quarantined from public.report_stock(array[tests.branch('A1')]) where sku = 'QTY'), 4, 'returned boxes wait in quarantine (1 in November, 3 in October)');
select is((select stock_value from public.report_stock(array[tests.branch('A1')]) where sku = 'QTY'), 1890.00::numeric, '9 × 210');
select is((select stock_value from public.report_stock(array[tests.branch('A1')]) where sku = 'SER'), 500.00::numeric, 'the unsold phone at its cost');
select isnt((select aging_since from public.report_stock(array[tests.branch('A1')]) where sku = 'QTY'), null, 'aging date known');
select is_empty($$ select * from public.report_stock_integrity(null) $$, 'every branch reconciles');

-- Permissions -------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select set_eq($$ select distinct branch_id from public.report_sales_daily(null, '2026-11-01', '2026-11-30') $$,
  array[tests.branch('A1')], 'branch manager sees only A1');
select throws_ok(format($$ select * from public.report_sales_daily(array[%L]::uuid[], '2026-11-01', '2026-11-30') $$, tests.branch('A2')),
  'P0001', 'forbidden', 'branch manager cannot ask for A2');
select throws_ok($$ select * from public.report_sales_daily(null, '2026-11-30', '2026-11-01') $$, 'P0001', 'invalid_input', 'from after to');
select throws_ok($$ select * from public.report_sales_daily(null, '2025-01-01', '2026-11-30') $$, 'P0001', 'invalid_input', 'range over 366 days');

select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select isnt(public.save_role(null, 'Reporter', '', 'SINGLE', 0, array['reports.view']), null, 'reports-only role');
select public.assign_staff(tests.user_id('unassignedA@test.local'), tests.role('Company A', 'Reporter'), array[tests.branch('A1')], true);
select tests.authenticate_as(tests.user_id('unassignedA@test.local'));
select is((select count(*)::int from public.report_sales_daily(null, '2026-11-01', '2026-11-30') where net_sales is not null), 3, 'reporter sees sales');
select is((select count(*)::int from public.report_sales_daily(null, '2026-11-01', '2026-11-30')
           where cogs is not null or returns_cogs is not null or payment_fees is not null), 0, 'reporter gets no COGS or fees');
select is((select count(*)::int from public.report_payments(null, '2026-11-01', '2026-11-30')), 0, 'payments and cash need financial reports');
select is((select count(*)::int from public.report_stock(null) where stock_value is not null), 0, 'reporter gets no stock value');

select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok($$ select * from public.report_sales_daily(null, '2026-11-01', '2026-11-30') $$, 'P0001', 'forbidden', 'salesperson has no reports');
select throws_ok($$ select * from public.report_stock(null) $$, 'P0001', 'forbidden', 'salesperson has no stock report');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select throws_ok(format($$ select * from public.report_sales_daily(array[%L]::uuid[], '2026-11-01', '2026-11-30') $$, tests.branch('A1')),
  'P0001', 'forbidden', 'company B cannot report on A1');
select is((select count(*)::int from public.report_sales_daily(null, '2026-11-01', '2026-11-30')), 0, 'company B has no A data');

select * from finish();
rollback;
