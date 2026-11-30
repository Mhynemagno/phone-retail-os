begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- A1 stock: CASE39 ×5, TEN (10.00) ×3, plus a phone (de002) with an IMEI.
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price) values
  ('aaaaaaaa-0000-0000-0000-00000000d039', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'CASE39', 'QUANTITY', 39),
  ('aaaaaaaa-0000-0000-0000-00000000d010', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'TEN', 'QUANTITY', 10);
insert into public.device_units (id, organization_id, variant_id, branch_id) values
  ('aaaaaaaa-0000-0000-0000-0000000de002', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000d001', tests.branch('A1'));
insert into public.device_identifiers (organization_id, device_unit_id, type, value)
values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de002', 'IMEI', tests.imei('35012345', '700001'));
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand) values
  ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d039', 5),
  ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d010', 3),
  ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 1);
-- Company B: a product in stock at B1.
insert into public.brands (id, organization_id, name) values ('bbbbbbbb-0000-0000-0000-00000000b001', 'bbbbbbbb-0000-0000-0000-000000000000', 'X');
insert into public.product_models (id, organization_id, brand_id, name) values ('bbbbbbbb-0000-0000-0000-00000000c001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000b001', 'X');
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('bbbbbbbb-0000-0000-0000-00000000d001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000c001', 'BX', 'QUANTITY', 20);
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
values ('bbbbbbbb-0000-0000-0000-000000000000', tests.branch('B1'), 'bbbbbbbb-0000-0000-0000-00000000d001', 2);

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.pay(p_org text, p_code text, p_amount numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('method_id', tests.payment_method(p_org, p_code), 'amount', p_amount)) $$;
create function pg_temp.line(p_sale uuid, p_variant uuid) returns uuid language sql as $$
  select id from public.sale_items where sale_id = p_sale and variant_id = p_variant $$;
create function pg_temp.ret(p_sale uuid, p_variant uuid, p_q int, p_code text, p_amount numeric, p_key text) returns uuid language sql as $$
  select public.process_return(p_sale, jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line(p_sale, p_variant), 'quantity', p_q)),
                               pg_temp.pay('Company A', p_code, p_amount), 'Customer return', p_key) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Receipt numbers are per company -----------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('tabby', public.complete_sale(tests.branch('A1'),
  jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d039', 'quantity', 1, 'discount', 0)),
  pg_temp.pay('Company A', 'TABBY', 39), null, 'fix-key-0001'));
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
insert into t values ('b', public.complete_sale(tests.branch('B1'),
  jsonb_build_array(jsonb_build_object('variant_id', 'bbbbbbbb-0000-0000-0000-00000000d001', 'quantity', 1, 'discount', 0)),
  pg_temp.pay('Company B', 'CASH', 20), null, 'fix-key-0002'));
select tests.clear_authentication();
select is((select number from public.sales where id = pg_temp.id('tabby')), 1::bigint, 'company A starts at receipt 1');
select is((select number from public.sales where id = pg_temp.id('b')), 1::bigint, 'company B also starts at 1 (no cross-company counter)');

-- Refunds go back to how the customer paid, never more than was paid that way ----------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok($$ select pg_temp.ret(pg_temp.id('tabby'), 'aaaaaaaa-0000-0000-0000-00000000d039', 1, 'CASH', 39, 'fix-ret-0001') $$,
  'P0001', 'refund_exceeds_payment', 'a Tabby sale cannot be refunded in cash');
select lives_ok($$ select pg_temp.ret(pg_temp.id('tabby'), 'aaaaaaaa-0000-0000-0000-00000000d039', 1, 'TABBY', 39, 'fix-ret-0002') $$,
  'refund to the original method');

-- Partial returns add up exactly to what was paid, with VAT recorded per return ---------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
insert into t values ('ten', public.complete_sale(tests.branch('A1'),
  jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d010', 'quantity', 3, 'discount', 0.01)),
  pg_temp.pay('Company A', 'CASH', 29.99), null, 'fix-key-0003'));
select lives_ok($$ select pg_temp.ret(pg_temp.id('ten'), 'aaaaaaaa-0000-0000-0000-00000000d010', 1, 'CASH', 10.00, 'fix-ret-0003') $$, '1st unit refunds 10.00');
select lives_ok($$ select pg_temp.ret(pg_temp.id('ten'), 'aaaaaaaa-0000-0000-0000-00000000d010', 1, 'CASH', 9.99, 'fix-ret-0004') $$, '2nd unit refunds 9.99');
select lives_ok($$ select pg_temp.ret(pg_temp.id('ten'), 'aaaaaaaa-0000-0000-0000-00000000d010', 1, 'CASH', 10.00, 'fix-ret-0005') $$, '3rd unit refunds 10.00');
select tests.clear_authentication();
select is((select sum(refund_total) from public.sale_returns where sale_id = pg_temp.id('ten')), 29.99::numeric, 'refunds total exactly what was paid');
select is((select sum(ri.gross_amount) from public.sale_return_items ri join public.sale_returns r on r.id = ri.return_id where r.sale_id = pg_temp.id('ten')),
  29.99::numeric, 'returned gross recorded per return');
select is((select sum(ri.net_amount) + sum(ri.vat_amount) from public.sale_return_items ri join public.sale_returns r on r.id = ri.return_id where r.sale_id = pg_temp.id('ten')),
  (select net_amount + vat_amount from public.sale_items where sale_id = pg_temp.id('ten')), 'returned net + VAT equal the line');
select is((select sum(ri.vat_amount) from public.sale_return_items ri join public.sale_returns r on r.id = ri.return_id where r.sale_id = pg_temp.id('ten')),
  (select vat_amount from public.sale_items where sale_id = pg_temp.id('ten')), 'returned VAT equals the line VAT');

-- A cashier role (sales.create only) can sell phones, and receipts keep the IMEI -------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select public.save_role(null, 'Cashier', '', 'SINGLE', 0, array['sales.create']);
select tests.clear_authentication();
select tests.assign('unassignedA@test.local', 'Cashier', '{A1}');
select tests.authenticate_as(tests.user_id('unassignedA@test.local'));
select is(public.lookup_identifier(tests.imei('35012345', '700001')) ->> 'branch_id', tests.branch('A1')::text,
  'a cashier sees that the phone is at their branch');
insert into t values ('phone', public.complete_sale(tests.branch('A1'),
  jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d001', 'device_unit_id', 'aaaaaaaa-0000-0000-0000-0000000de002', 'quantity', 1, 'discount', 0)),
  pg_temp.pay('Company A', 'CARD', 649), null, 'fix-key-0004'));
select is((select identifiers from public.sale_items where sale_id = pg_temp.id('phone')), array[tests.imei('35012345', '700001')],
  'the IMEI is kept on the sale line');
select tests.clear_authentication();

select * from finish();
rollback;
