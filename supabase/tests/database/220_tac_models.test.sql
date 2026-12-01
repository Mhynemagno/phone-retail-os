begin;
select no_plan();
select tests.rbac_fixture();

-- The free phone-model list (plan 2026-12-01-free-tac-list): global reference data, read only through the lookup.
insert into public.tac_models (tac, brand, model) values ('35000001', 'Samsung', 'Galaxy A16 5G');
select throws_ok($$ insert into public.tac_models values ('3500001', 'X', 'Y') $$, '23514', null, 'a TAC is exactly 8 digits');

select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select results_eq($$ select brand, model from public.lookup_tac_model('35000001') $$,
  $$ values ('Samsung'::text, 'Galaxy A16 5G'::text) $$, 'someone who receives stock can look a TAC up');
select is_empty($$ select * from public.lookup_tac_model('35000002') $$, 'an unknown TAC returns nothing');
select tests.authenticate_as(tests.user_id('ownerB@test.local'));
select isnt_empty($$ select * from public.lookup_tac_model('35000001') $$, 'every company shares the list');
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok($$ select * from public.lookup_tac_model('35000001') $$, 'P0001', 'forbidden', 'salespeople do not receive stock');
select throws_ok($$ select * from public.tac_models $$, '42501', null, 'the table is not readable from the app');
select throws_ok($$ delete from public.tac_models $$, '42501', null, 'nor changeable');

select * from finish();
rollback;
