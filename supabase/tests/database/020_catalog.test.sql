begin;
select no_plan();
select tests.rbac_fixture();

-- Company B catalog row used for cross-company checks (as postgres).
insert into public.brands (id, organization_id, name)
values ('bbbbbbbb-0000-0000-0000-00000000b001', 'bbbbbbbb-0000-0000-0000-000000000000', 'Samsung');
insert into public.product_models (id, organization_id, brand_id, name)
values ('bbbbbbbb-0000-0000-0000-00000000c001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000b001', 'Galaxy A16');

-- Branch manager (has catalog.manage) can create catalog rows -------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select lives_ok($$ insert into public.brands (id, name) values ('aaaaaaaa-0000-0000-0000-00000000b001', 'Samsung') $$,
  'manager creates a brand (organization defaults to their company)');
select is((select organization_id from public.brands where id = 'aaaaaaaa-0000-0000-0000-00000000b001'),
  'aaaaaaaa-0000-0000-0000-000000000000'::uuid, 'brand belongs to company A');
select lives_ok($$ insert into public.product_models (id, brand_id, name, release_year)
  values ('aaaaaaaa-0000-0000-0000-00000000c001', 'aaaaaaaa-0000-0000-0000-00000000b001', 'Galaxy A16', 2024) $$,
  'manager creates a model');
select lives_ok($$ insert into public.product_variants (id, model_id, sku, ram_gb, storage_gb, color, tracking_method, default_price)
  values ('aaaaaaaa-0000-0000-0000-00000000d001', 'aaaaaaaa-0000-0000-0000-00000000c001', 'SM-A165-4-128-BLK', 4, 128, 'Black', 'SERIALIZED', 649) $$,
  'manager creates a variant');
select lives_ok(format($$ insert into public.branch_prices (branch_id, variant_id, price) values (%L, 'aaaaaaaa-0000-0000-0000-00000000d001', 629) $$, tests.branch('A1')),
  'manager sets a price for their own branch');
select throws_ok(format($$ insert into public.branch_prices (branch_id, variant_id, price) values (%L, 'aaaaaaaa-0000-0000-0000-00000000d001', 599) $$, tests.branch('A2')),
  '42501', null, 'manager cannot set a price for another branch');
select throws_ok($$ insert into public.product_variants (model_id, sku, tracking_method, default_price)
  values ('aaaaaaaa-0000-0000-0000-00000000c001', 'SM-A165-4-128-BLK', 'SERIALIZED', 1) $$,
  '23505', null, 'duplicate SKU in the same company rejected');
select throws_ok($$ insert into public.device_tacs (tac, model_id) values ('3567A901', 'aaaaaaaa-0000-0000-0000-00000000c001') $$,
  '23514', null, 'TAC must be 8 digits');
select lives_ok($$ insert into public.device_tacs (tac, model_id) values ('35672901', 'aaaaaaaa-0000-0000-0000-00000000c001') $$,
  'valid TAC accepted');
select lives_ok($$ insert into public.product_identifiers (variant_id, type, value) values ('aaaaaaaa-0000-0000-0000-00000000d001', 'GTIN', '0194253401230') $$,
  'GTIN with leading zero accepted');
select is((select value from public.product_identifiers where type = 'GTIN'), '0194253401230', 'GTIN leading zero preserved');
select throws_ok($$ insert into public.product_identifiers (type, value) values ('MODEL_NUMBER', 'SM-A165F') $$,
  '23514', null, 'identifier must point at a model or a variant');
select throws_ok($$ insert into public.product_variants (model_id, sku, tracking_method, default_price)
  values ('bbbbbbbb-0000-0000-0000-00000000c001', 'CROSS-1', 'QUANTITY', 1) $$,
  '23503', null, 'variant cannot point at another company''s model');

-- Salesperson (no catalog.manage) can read but not write ---------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is((select count(*)::int from public.product_variants), 1, 'salesperson reads the catalog');
select throws_ok($$ insert into public.product_variants (model_id, sku, tracking_method, default_price)
  values ('aaaaaaaa-0000-0000-0000-00000000c001', 'SALES-1', 'QUANTITY', 1) $$,
  '42501', null, 'salesperson cannot create variants');
select throws_ok($$ delete from public.product_variants $$, '42501', null, 'nobody deletes catalog rows (deactivate instead)');

-- Company isolation ------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is((select count(*)::int from public.product_variants where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 0,
  'company B sees none of company A''s variants');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select lives_ok($$ insert into public.product_variants (model_id, sku, tracking_method, default_price)
  values ('bbbbbbbb-0000-0000-0000-00000000c001', 'SM-A165-4-128-BLK', 'SERIALIZED', 600) $$,
  'same SKU allowed in another company');
select throws_ok($$ insert into public.brands (organization_id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Injected') $$,
  '42501', null, 'cannot insert into another company by setting organization_id');
select tests.clear_authentication();

select * from finish();
rollback;
