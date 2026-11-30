begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.sell(p_key text, p_method text) returns uuid language sql as $$
  select public.complete_sale(tests.branch('A1'),
    '[{"variant_id":"aaaaaaaa-0000-0000-0000-00000000d002","quantity":1,"discount":0}]'::jsonb,
    jsonb_build_array(jsonb_build_object('method_id', (select id from public.payment_methods
                                                       where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' and code = p_method), 'amount',
      coalesce((select price from public.branch_prices where branch_id = tests.branch('A1') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002'),
               (select default_price from public.product_variants where id = 'aaaaaaaa-0000-0000-0000-00000000d002')))),
    null, p_key) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Company-wide catalog changes are for all-branch roles; a branch manager sets their own branch's price ---------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok($$ update public.product_variants set default_price = 1 where sku = 'QTY' $$, 'P0001', 'forbidden',
  'a branch manager cannot change the price at every branch');
select throws_ok($$ update public.product_variants set is_active = false where sku = 'QTY' $$, 'P0001', 'forbidden',
  'nor archive a product company-wide');
select throws_ok($$ update public.product_models set specs = '{"nfc": true}' where name = 'Redmi Note' or true $$, 'P0001', 'forbidden',
  'nor change verified specs');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
update public.product_variants set default_price = 350 where sku = 'QTY';
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
insert into public.branch_prices (branch_id, variant_id, price) values (tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d002', 279);
update public.branch_prices set price = 289 where branch_id = tests.branch('A1');
update public.branch_prices set price = 289 where branch_id = tests.branch('A1'); -- saved again unchanged: no audit row
delete from public.branch_prices where branch_id = tests.branch('A1');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
update public.product_variants set color = 'Blue' where sku = 'QTY'; -- not price/archive: not audited
select tests.clear_authentication();
select is((select (before ->> 'default_price') || '>' || (after ->> 'default_price') from public.audit_logs where action = 'update_product'),
  '299.00>350.00', 'default price change audited with before and after');
select is((select string_agg(coalesce(before ->> 'price', '-') || '>' || coalesce(after ->> 'price', '-'), ',' order by id)
           from public.audit_logs where action = 'set_branch_price' and actor_id = tests.user_id('mgrA1@test.local')), '->279.00,279.00>289.00,289.00>-', 'branch price set, changed and cleared');
select is((select actor_id from public.audit_logs where action = 'update_product'), tests.user_id('ownerA@test.local'), 'who changed it');
select is((select after ->> 'sku' || ' @ ' || (after ->> 'branch') from public.audit_logs
           where action = 'set_branch_price' and actor_id = tests.user_id('mgrA1@test.local') order by id limit 1),
  'QTY @ Branch A1', 'branch price rows name the product and branch');
select is((select count(*)::int from public.audit_logs where action = 'update_product'), 1, 'colour edits are not audit noise');

-- Archived products can't be sold or received ------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
insert into t values ('rc', public.create_receipt(tests.branch('A1'), 'Supplier', 'INV-1'));
select public.add_receipt_item(pg_temp.id('rc'), 'aaaaaaaa-0000-0000-0000-00000000d002', null, 200); -- added while active
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
update public.product_variants set is_active = false where sku = 'QTY';
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok($$ select pg_temp.sell('bo-sale-0001', 'CASH') $$, 'P0001', 'product_archived', 'archived: no sale');
select throws_ok($$ select public.commit_receipt(pg_temp.id('rc'), 'bo-rcpt-0001') $$, 'P0001', 'product_archived', 'archived: no receiving');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
update public.product_variants set is_active = true where sku = 'QTY';
select tests.clear_authentication();
select is((select count(*)::int from public.audit_logs where action = 'archive_product' or action = 'restore_product'), 2, 'archive and restore audited');

-- VAT and fee changes leave history alone ----------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s1', pg_temp.sell('bo-sale-0002', 'TABBY'));
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select lives_ok($$ select public.save_company_settings('Company A Trading', 0) $$, 'owner sets VAT to 0%');
insert into t values ('tabby', (select id from public.payment_methods where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' and code = 'TABBY'));
select lives_ok($$ select public.save_payment_method(pg_temp.id('tabby'), 'TABBY', 'Tabby', 5, true) $$, 'owner sets Tabby fee to 5%');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
insert into t values ('s2', pg_temp.sell('bo-sale-0003', 'TABBY'));
select tests.clear_authentication();
select is((select vat_total from public.sales where id = pg_temp.id('s1')), 16.67::numeric(12,2), 'old sale keeps its 5% VAT (350 incl.)');
select is((select vat_total from public.sales where id = pg_temp.id('s2')), 0.00::numeric(12,2), 'new sale has no VAT');
select is((select fee_amount from public.payments where sale_id = pg_temp.id('s1')), 0.00::numeric(12,2), 'old payment keeps its fee');
select is((select fee_amount from public.payments where sale_id = pg_temp.id('s2')), 17.50::numeric(12,2), 'new payment gets 5%');
select is((select name from public.organizations where id = 'aaaaaaaa-0000-0000-0000-000000000000'), 'Company A Trading', 'renamed');
select is((select count(*)::int from public.audit_logs where action in ('save_company_settings', 'save_payment_method')), 2, 'settings changes audited');

-- Payment methods --------------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select isnt(public.save_payment_method(null, 'APPLE_PAY', 'Apple Pay', 1.5, true), null, 'new method');
select throws_ok($$ select public.save_payment_method(null, 'CASH', 'Cash again', 0, true) $$, 'P0001', 'invalid_input', 'codes are unique');
select throws_ok($$ select public.save_payment_method(pg_temp.id('tabby'), 'TABBY2', 'Tabby', 5, true) $$, 'P0001', 'invalid_input',
  'a used method keeps its code');
select public.save_payment_method(id, code, name, fee_pct, false) from public.payment_methods
 where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' and code <> 'CASH';
-- A method switched off at the till can still refund what was paid with it.
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select lives_ok($$ select public.process_return(pg_temp.id('s1'),
  jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('s1')), 'quantity', 1)),
  jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('tabby'), 'amount', 350)), 'Changed mind', 'bo-ret-0001') $$,
  'refund to a method no longer offered at the till');
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select throws_ok(format($$ select public.save_payment_method(%L, 'CASH', 'Cash', 0, false) $$,
  (select id from public.payment_methods where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' and code = 'CASH')),
  'P0001', 'last_payment_method', 'one method must stay active');
select throws_ok($$ select public.save_company_settings('Company A', 0.3) $$, 'P0001', 'invalid_input', 'VAT over 25% refused');
select throws_ok($$ select public.save_company_settings(' ', 0.05) $$, 'P0001', 'invalid_input', 'name required');

-- Permissions and isolation ------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok($$ select public.save_company_settings('Mine', 0.05) $$, 'P0001', 'forbidden', 'managers cannot change company settings');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok($$ select public.save_payment_method(null, 'X1', 'X', 0, true) $$, 'P0001', 'forbidden', 'salespeople cannot add methods');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select throws_ok($$ select public.save_payment_method(pg_temp.id('tabby'), 'TABBY', 'Mine now', 0, true) $$, 'P0001', 'forbidden',
  'another company''s method');
update public.product_variants set default_price = 1 where sku = 'QTY';
select tests.clear_authentication();
select is((select default_price from public.product_variants where sku = 'QTY'), 350.00::numeric(12,2), 'another company cannot touch A''s prices');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select throws_ok(format($$ insert into public.branch_prices (branch_id, variant_id, price) values (%L, 'aaaaaaaa-0000-0000-0000-00000000d002', 1) $$, tests.branch('A1')),
  '42501', null, 'nor set branch prices on A''s branches');

-- Import carry-over: a dual-SIM row missing its second IMEI is told so ------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select is((public.import_opening_stock(jsonb_build_array(
    jsonb_build_object('line', 2, 'branch_code', 'A1', 'sku', 'DUAL-1', 'brand', 'B', 'model', 'Dual', 'tracking', 'serialized', 'price', '500',
                       'imei', tests.imei('35333333', '000001'), 'imei2', tests.imei('35333333', '000002')),
    jsonb_build_object('line', 3, 'branch_code', 'A1', 'sku', 'DUAL-1', 'brand', 'B', 'model', 'Dual', 'tracking', 'serialized', 'price', '500',
                       'imei', tests.imei('35333333', '000003'))), false, 'dual.csv', null) -> 'errors'),
  '[{"line": 3, "field": "imei2", "message": "This model has two IMEIs on an earlier row: add imei2."}]'::jsonb, 'missing second IMEI named');
select tests.clear_authentication();

-- The audit log is append-only -----------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select throws_ok($$ update public.audit_logs set reason = 'x' $$, '42501', null, 'no edits from the app');
select tests.clear_authentication();
select throws_ok($$ delete from public.audit_logs $$, 'P0001', 'append_only', 'not even as admin');

select * from finish();
rollback;
