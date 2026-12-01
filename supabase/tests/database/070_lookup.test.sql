begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- Model c001 (Galaxy A16) gets a 2nd variant so its TAC is ambiguous; QTY (d002, Redmi) gets a GTIN.
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('aaaaaaaa-0000-0000-0000-00000000d004', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000c001', 'SER2', 'SERIALIZED', 729);
insert into public.device_tacs (organization_id, tac, model_id) values ('aaaaaaaa-0000-0000-0000-000000000000', '35012345', 'aaaaaaaa-0000-0000-0000-00000000c001');
insert into public.product_identifiers (organization_id, variant_id, type, value) values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-00000000d002', 'GTIN', '6941812712345');
insert into public.device_identifiers (organization_id, device_unit_id, type, value)
values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000de001', 'IMEI', tests.imei('35012345', '900001'));
insert into public.brands (id, organization_id, name) values ('bbbbbbbb-0000-0000-0000-00000000b001', 'bbbbbbbb-0000-0000-0000-000000000000', 'X');
insert into public.product_models (id, organization_id, brand_id, name) values ('bbbbbbbb-0000-0000-0000-00000000c001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000b001', 'X');
insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price)
values ('bbbbbbbb-0000-0000-0000-00000000d001', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-00000000c001', 'BX', 'QUANTITY', 1);

-- Lookups ---------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is(public.lookup_identifier('6941812712345'),
  '{"match":"variant","variant_id":"aaaaaaaa-0000-0000-0000-00000000d002","via":"GTIN"}'::jsonb, 'GTIN resolves to its variant');
select is(public.lookup_identifier(tests.imei('35012345', '000001')) ->> 'match', 'model', 'IMEI with an ambiguous TAC asks the user to choose');
select is(jsonb_array_length(public.lookup_identifier(tests.imei('35012345', '000001')) -> 'variant_ids'), 2, 'both variants offered');
select is(public.lookup_identifier(tests.imei('35000000', '000001')), '{"match":"none","kind":"IMEI"}'::jsonb, 'unmapped TAC is unknown');
select is(public.lookup_identifier('4901542032375'), '{"match":"none","kind":"GTIN"}'::jsonb, 'unknown GTIN');
select is(public.lookup_identifier('SM-A165F'), '{"match":"none","kind":"TEXT"}'::jsonb, 'unknown text code');
select is(public.lookup_identifier(tests.imei('35012345', '900001')) ->> 'match', 'device', 'IMEI already in stock is a device match');
select is(public.lookup_identifier(tests.imei('35012345', '900001')) ->> 'branch_id', tests.branch('A1')::text, 'branch shown to someone who can see it');
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select is(public.lookup_identifier(tests.imei('35012345', '900001')) ->> 'branch_id', null, 'branch hidden from someone who cannot see it');
select is(public.lookup_identifier(tests.imei('35012345', '900001')) ->> 'match', 'device', 'but it is still reported as already in stock');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is(public.lookup_identifier(tests.imei('35012345', '900001')), '{"match":"none","kind":"IMEI"}'::jsonb, 'another company never sees company A devices or TACs');
select is(public.lookup_identifier('6941812712345'), '{"match":"none","kind":"GTIN"}'::jsonb, 'or company A barcodes');

-- Mapping ---------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select lives_ok($$ select public.map_identifier('GTIN', '9999999999994', 'aaaaaaaa-0000-0000-0000-00000000d002', null) $$, 'clerk saves a barcode mapping');
select is(public.lookup_identifier('9999999999994') ->> 'variant_id', 'aaaaaaaa-0000-0000-0000-00000000d002', 'the new barcode resolves');
select throws_ok($$ select public.map_identifier('GTIN', '9999999999994', 'aaaaaaaa-0000-0000-0000-00000000d002', null) $$,
  'P0001', 'duplicate_identifier', 'mapping the same barcode twice is rejected');
select lives_ok(format($$ select public.map_identifier('TAC', %L, null, 'aaaaaaaa-0000-0000-0000-00000000c002') $$, tests.imei('35077777', '000001')),
  'clerk maps a TAC (from a full IMEI) to a model');
select is(public.lookup_identifier(tests.imei('35077777', '000002')),
  '{"match":"variant","variant_id":"aaaaaaaa-0000-0000-0000-00000000d002","via":"TAC"}'::jsonb, 'TAC with one variant resolves straight to it');
select lives_ok($$ select public.map_identifier('MODEL_NUMBER', 'sm-a165f', null, 'aaaaaaaa-0000-0000-0000-00000000c001') $$, 'model number mapped');
select is(public.lookup_identifier('SM-A165F') ->> 'match', 'model', 'model number resolves case-insensitively');
select throws_ok($$ select public.map_identifier('GTIN', '1234567890128', 'bbbbbbbb-0000-0000-0000-00000000d001', null) $$,
  'P0001', 'forbidden', 'cannot map to another company''s product');
select throws_ok($$ select public.map_identifier('GTIN', '1234567890128', null, null) $$,
  'P0001', 'invalid_input', 'mapping needs a target');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok($$ select public.map_identifier('GTIN', '1234567890128', 'aaaaaaaa-0000-0000-0000-00000000d002', null) $$,
  'P0001', 'forbidden', 'salesperson cannot change mappings');
select tests.clear_authentication();
select is((select count(*)::int from public.audit_logs where action = 'map_identifier' and organization_id = 'aaaaaaaa-0000-0000-0000-000000000000'), 3,
  'each mapping is audited');

select * from finish();
rollback;
