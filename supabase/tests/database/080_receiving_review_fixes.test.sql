begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Variants know how many IMEIs one unit carries (0 = serial-number device, 1, or 2 for dual SIM).
select col_default_is('public', 'product_variants', 'imei_count', '1', 'imei_count defaults to 1');
select throws_ok($$ update public.product_variants set imei_count = 3 where sku = 'SER' $$, '23514', null, 'imei_count is 0, 1 or 2');

-- I4: tracking method can't change while stock, devices or draft lines exist ------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok($$ update public.product_variants set tracking_method = 'SERIALIZED' where sku = 'QTY' $$,
  'P0001', 'tracking_method_locked', 'cannot switch a product with stock to per-device tracking');

-- ...and commit re-checks lines against the current method (defence in depth, trigger bypassed).
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
insert into t values ('q', public.create_receipt(tests.branch('A3'), null, null));
select public.add_receipt_item(pg_temp.id('q'), 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 200);
select public.add_receipt_item(pg_temp.id('q'), 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 200);
select tests.clear_authentication();
set local session_replication_role = replica;
update public.product_variants set tracking_method = 'SERIALIZED' where sku = 'QTY';
set local session_replication_role = origin;
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select throws_ok(format($$ select public.commit_receipt(%L, 'commit-key-q001') $$, pg_temp.id('q')),
  'P0001', 'tracking_method_mismatch', 'commit refuses quantity lines for a now-serialized product');
select tests.clear_authentication();
set local session_replication_role = replica;
update public.product_variants set tracking_method = 'QUANTITY' where sku = 'QTY';
set local session_replication_role = origin;

-- I5: clerks enter costs on drafts but can't read costs of received deliveries ----------------------
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
insert into t values ('c', public.create_receipt(tests.branch('A3'), null, null));
select public.add_receipt_item(pg_temp.id('c'), 'aaaaaaaa-0000-0000-0000-00000000d002', '{}', 199);
select is((select count(*)::int from public.receipt_line_costs(pg_temp.id('c'))), 1, 'clerk sees the cost they are entering on a draft');
select throws_ok($$ select unit_cost from public.purchase_receipt_lines $$, '42501', null, 'unit_cost column is not directly readable');
select lives_ok($$ select id, quantity from public.purchase_receipt_lines $$, 'other line columns stay readable');
select public.commit_receipt(pg_temp.id('c'), 'commit-key-c001');
select is((select count(*)::int from public.receipt_line_costs(pg_temp.id('c'))), 0, 'clerk cannot read costs once received');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((select unit_cost from public.receipt_line_costs(pg_temp.id('c'))), 199.00::numeric(12,2), 'owner (costs.view) can');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is((select count(*)::int from public.receipt_line_costs(pg_temp.id('c'))), 0, 'other company sees nothing');
select tests.clear_authentication();

select * from finish();
rollback;
