begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- Typing a product's own SKU finds it (at Receive and the POS), whatever the case; archived products don't match.
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is(public.lookup_identifier('QTY') ->> 'variant_id', 'aaaaaaaa-0000-0000-0000-00000000d002', 'exact SKU');
select is(public.lookup_identifier('qty') ->> 'via', 'SKU', 'SKU typed in lower case');
select tests.clear_authentication();
update public.product_variants set is_active = false where sku = 'QTY';
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select is(public.lookup_identifier('QTY') ->> 'match', 'none', 'archived products are not offered');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is(public.lookup_identifier('SER') ->> 'match', 'none', 'another company''s SKU is not found');

select * from finish();
rollback;
