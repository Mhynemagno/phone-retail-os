begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- Company A catalog for the assistant. Samsung model c001 (5G), Xiaomi model c002 (no 5G), c003 no specs.
update public.product_models set specs = '{"network_5g": true, "nfc": true}' where id = 'aaaaaaaa-0000-0000-0000-00000000c001';
update public.product_models set specs = '{"network_5g": false, "nfc": true}' where id = 'aaaaaaaa-0000-0000-0000-00000000c002';
insert into public.product_models (id, organization_id, brand_id, name)
values ('aaaaaaaa-0000-0000-0000-00000000c003', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000b002', 'No Spec Phone');
update public.product_variants set storage_gb = 128 where sku = 'QTY';
insert into public.product_variants (organization_id, model_id, sku, storage_gb, tracking_method, default_price) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'CHEAP-OOS', 64, 'QUANTITY', 250),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'A2ONLY', 64, 'QUANTITY', 280),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'PRICEY', 256, 'QUANTITY', 900),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'OVERRIDE', 256, 'QUANTITY', 349),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c001', 'FIVEG', 64, 'QUANTITY', 290),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c003', 'NOSPEC', null, 'QUANTITY', 270),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c002', 'RESERVED', 64, 'QUANTITY', 200);
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand, reserved)
select 'aaaaaaaa-0000-0000-0000-000000000000', tests.branch(s.code), v.id, s.qty, s.res
from (values ('A2', 'A2ONLY', 3, 0), ('A1', 'PRICEY', 2, 0), ('A1', 'OVERRIDE', 2, 0), ('A1', 'FIVEG', 1, 0),
             ('A1', 'NOSPEC', 1, 0), ('A1', 'RESERVED', 1, 1), ('A1', 'CHEAP-OOS', 0, 0)) as s(code, sku, qty, res)
join public.product_variants v on v.sku = s.sku and v.organization_id = 'aaaaaaaa-0000-0000-0000-000000000000';
insert into public.branch_prices (organization_id, branch_id, variant_id, price)
select 'aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), id, 299 from public.product_variants where sku = 'OVERRIDE';

select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select set_eq($$ select sku from public.assistant_candidates(tests.branch('A1'), 300, null, null, null, null, null) $$,
  array['QTY','OVERRIDE','FIVEG','NOSPEC'],
  'only in-stock, available, within-budget phones in this branch');
select is((select price from public.assistant_candidates(tests.branch('A1'), 300, null, null, null, null, null) where sku = 'OVERRIDE'),
  299.00::numeric, 'branch price override is used for eligibility and shown');
select is((select available from public.assistant_candidates(tests.branch('A1'), 300, null, null, null, null, null) where sku = 'QTY'),
  10, 'available count reported');
select set_eq($$ select sku from public.assistant_candidates(tests.branch('A1'), 300, array['aaaaaaaa-0000-0000-0000-00000000b001']::uuid[], null, null, null, null) $$,
  array['FIVEG'], 'brand filter');
select set_eq($$ select sku from public.assistant_candidates(tests.branch('A1'), 300, null, 128, null, null, null) $$,
  array['QTY','OVERRIDE'], 'minimum storage (unknown storage does not qualify)');
select set_eq($$ select sku from public.assistant_candidates(tests.branch('A1'), 300, null, null, null, true, null) $$,
  array['FIVEG'], 'requiring 5G excludes phones without verified 5G');
select set_eq($$ select sku from public.assistant_candidates(tests.branch('A1'), 360, null, null, null, null, null) where price > 300 $$,
  '{}'::text[], 'nothing between 300 and 360 here');
select is((select specs ->> 'network_5g' from public.assistant_candidates(tests.branch('A1'), 300, null, null, null, null, null) where sku = 'FIVEG'),
  'true', 'merged specs returned');
select throws_ok($$ select * from public.assistant_candidates(tests.branch('A1'), 0, null, null, null, null, null) $$,
  'P0001', 'invalid_input', 'budget must be positive');
select throws_ok($$ select * from public.assistant_candidates(tests.branch('A2'), 300, null, null, null, null, null) $$,
  'P0001', 'forbidden', 'salesperson cannot search another branch');

select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select throws_ok($$ select * from public.assistant_candidates(tests.branch('A3'), 300, null, null, null, null, null) $$,
  'P0001', 'forbidden', 'stock clerk has no assistant.use');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select throws_ok($$ select * from public.assistant_candidates(tests.branch('A1'), 300, null, null, null, null, null) $$,
  'P0001', 'forbidden', 'other company cannot search company A');
select tests.clear_authentication();

select * from finish();
rollback;
