begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

-- A1 has the phone DEV-A1 (de001) on a balance row; QTY (d002) is 10 in A1, A2 and A3.
insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 1);
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 'OPENING', 1, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local'));

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.inv(p_branch text, p_variant uuid) returns public.branch_inventory language sql as $$
  select * from public.branch_inventory where branch_id = tests.branch(p_branch) and variant_id = p_variant $$;
create function pg_temp.item(p_transfer uuid, p_variant uuid) returns uuid language sql as $$
  select id from public.stock_transfer_items where transfer_id = p_transfer and variant_id = p_variant $$;
grant execute on all functions in schema pg_temp to authenticated;
-- shorthand
create function pg_temp.qty() returns uuid language sql as $$ select 'aaaaaaaa-0000-0000-0000-00000000d002'::uuid $$;
create function pg_temp.ser() returns uuid language sql as $$ select 'aaaaaaaa-0000-0000-0000-00000000d001'::uuid $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Request A1 → A2: 3 × QTY and the phone -----------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
insert into t values ('t1', public.request_transfer(tests.branch('A1'), tests.branch('A2'), jsonb_build_array(
  jsonb_build_object('variant_id', pg_temp.qty(), 'quantity', 3), jsonb_build_object('variant_id', pg_temp.ser(), 'quantity', 1)),
  'Weekend stock', 'tr-key-0001'));
select is((select status::text from public.stock_transfers where id = pg_temp.id('t1')), 'REQUESTED', 'requested');
select is((select number from public.stock_transfers where id = pg_temp.id('t1')), 1::bigint, 'numbered per company');

select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok(format($$ select public.approve_transfer(%L) $$, pg_temp.id('t1')), 'P0001', 'forbidden', 'salesperson cannot approve');

select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select lives_ok(format($$ select public.approve_transfer(%L) $$, pg_temp.id('t1')), 'source manager approves');
select is((pg_temp.inv('A1', pg_temp.qty())).reserved, 3, 'approval reserves stock at the source');
select lives_ok(format($$ select public.approve_transfer(%L) $$, pg_temp.id('t1')), 'approving again is harmless');
select is((pg_temp.inv('A1', pg_temp.qty())).reserved, 3, '…and reserves nothing more');

-- Reserved stock can't be sold or adjusted away.
select tests.authenticate_as(tests.user_id('salesA1@test.local'));
select throws_ok(format($$ select public.complete_sale(%L, jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 8, 'discount', 0)),
  jsonb_build_array(jsonb_build_object('method_id', %L, 'amount', 2392)), null, 'tr-sale-0001') $$,
  tests.branch('A1'), pg_temp.qty(), tests.payment_method('Company A', 'CASH')), 'P0001', 'insufficient_stock', 'reserved units cannot be sold');

-- Dispatch --------------------------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok(format($$ select public.dispatch_transfer(%L, '{}'::uuid[], 'tr-dis-0001') $$, pg_temp.id('t1')),
  'P0001', 'transfer_device_mismatch', 'phones must be scanned to dispatch');
select throws_ok(format($$ select public.dispatch_transfer(%L, array['aaaaaaaa-0000-0000-0000-0000000de003']::uuid[], 'tr-dis-0002') $$, pg_temp.id('t1')),
  'P0001', 'transfer_device_mismatch', 'a phone from another branch cannot be dispatched');
select lives_ok(format($$ select public.dispatch_transfer(%L, array['aaaaaaaa-0000-0000-0000-0000000de001']::uuid[], 'tr-dis-0003') $$, pg_temp.id('t1')),
  'dispatched');
select is((pg_temp.inv('A1', pg_temp.qty())).on_hand, 7, 'stock leaves the source on dispatch');
select is((pg_temp.inv('A1', pg_temp.qty())).reserved, 0, 'reservation consumed');
select is((pg_temp.inv('A1', pg_temp.qty())).in_transit_out, 3, 'and is in transit');
select tests.clear_authentication(); -- A2 isn't visible to the A1 manager; check as admin
select is((pg_temp.inv('A2', pg_temp.qty())).on_hand, 10, 'nothing arrives at the destination yet');
select is((select status::text from public.device_units where id = 'aaaaaaaa-0000-0000-0000-0000000de001'), 'IN_TRANSIT', 'phone in transit');

-- Receive (partial, then the rest) --------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok(format($$ select public.receive_transfer(%L, '[]'::jsonb, '{}'::uuid[], 'tr-rec-0000') $$, pg_temp.id('t1')),
  'P0001', 'forbidden', 'only the destination can receive');
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select lives_ok(format($$ select public.receive_transfer(%L, jsonb_build_array(jsonb_build_object('item_id', %L, 'quantity', 2)),
  array['aaaaaaaa-0000-0000-0000-0000000de001']::uuid[], 'tr-rec-0001') $$, pg_temp.id('t1'), pg_temp.item(pg_temp.id('t1'), pg_temp.qty())),
  'partial receipt');
select lives_ok(format($$ select public.receive_transfer(%L, jsonb_build_array(jsonb_build_object('item_id', %L, 'quantity', 2)),
  array['aaaaaaaa-0000-0000-0000-0000000de001']::uuid[], 'tr-rec-0001') $$, pg_temp.id('t1'), pg_temp.item(pg_temp.id('t1'), pg_temp.qty())),
  'retrying the same receipt is harmless');
select is((select status::text from public.stock_transfers where id = pg_temp.id('t1')), 'PARTIALLY_RECEIVED', 'partially received');
select is((pg_temp.inv('A2', pg_temp.qty())).on_hand, 12, 'only received units become available at the destination');
select is((pg_temp.inv('A1', pg_temp.qty())).in_transit_out, 1, 'one still in transit');
select is((pg_temp.inv('A2', pg_temp.ser())).on_hand, 1, 'phone received at the destination');
select throws_ok(format($$ select public.receive_transfer(%L, jsonb_build_array(jsonb_build_object('item_id', %L, 'quantity', 2)),
  '{}'::uuid[], 'tr-rec-0002') $$, pg_temp.id('t1'), pg_temp.item(pg_temp.id('t1'), pg_temp.qty())),
  'P0001', 'invalid_input', 'cannot receive more than is in transit');
select throws_ok(format($$ select public.receive_transfer(%L, '[]'::jsonb, array['aaaaaaaa-0000-0000-0000-0000000de001']::uuid[], 'tr-rec-0003') $$, pg_temp.id('t1')),
  'P0001', 'transfer_device_mismatch', 'the same phone cannot be received twice');
select tests.clear_authentication();
select is((select status::text || '@' || (branch_id = tests.branch('A2'))::text from public.device_units where id = 'aaaaaaaa-0000-0000-0000-0000000de001'),
  'IN_STOCK@true', 'phone is in stock at the destination');

-- Close the remainder back to the source ---------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select lives_ok(format($$ select public.close_transfer(%L, jsonb_build_array(jsonb_build_object('item_id', %L, 'quantity', 1)), '{}'::uuid[], 'One box was left behind') $$,
  pg_temp.id('t1'), pg_temp.item(pg_temp.id('t1'), pg_temp.qty())), 'remainder counted back in at the source');
select is((pg_temp.inv('A1', pg_temp.qty())).on_hand, 8, 'returned remainder is back at the source');
select is((pg_temp.inv('A1', pg_temp.qty())).in_transit_out, 0, 'nothing left in transit');
select is((select status::text from public.stock_transfers where id = pg_temp.id('t1')), 'CLOSED', 'closed');

-- Cancel releases the reservation --------------------------------------------------------------------------
insert into t values ('t2', public.request_transfer(tests.branch('A1'), tests.branch('A2'),
  jsonb_build_array(jsonb_build_object('variant_id', pg_temp.qty(), 'quantity', 2)), null, 'tr-key-0002'));
select public.approve_transfer(pg_temp.id('t2'));
select lives_ok(format($$ select public.cancel_transfer(%L, 'Not needed') $$, pg_temp.id('t2')), 'cancelled before dispatch');
select is((pg_temp.inv('A1', pg_temp.qty())).reserved, 0, 'cancelling releases the reservation');
select throws_ok(format($$ select public.cancel_transfer(%L, 'Again') $$, pg_temp.id('t2')), 'P0001', 'transfer_invalid_state', 'cannot cancel twice');

-- Write-off of an undelivered remainder ----------------------------------------------------------------------
insert into t values ('t3', public.request_transfer(tests.branch('A1'), tests.branch('A2'),
  jsonb_build_array(jsonb_build_object('variant_id', pg_temp.qty(), 'quantity', 1)), null, 'tr-key-0003'));
select public.approve_transfer(pg_temp.id('t3'));
select public.dispatch_transfer(pg_temp.id('t3'), '{}'::uuid[], 'tr-dis-0004');
select throws_ok(format($$ select public.cancel_transfer(%L, 'Too late') $$, pg_temp.id('t3')), 'P0001', 'transfer_invalid_state', 'cannot cancel after dispatch');
select lives_ok(format($$ select public.close_transfer(%L, '[]'::jsonb, '{}'::uuid[], 'Lost in transit') $$, pg_temp.id('t3')), 'remainder written off');
select is((pg_temp.inv('A1', pg_temp.qty())).on_hand, 7, 'written-off unit stays gone');
select is((pg_temp.inv('A1', pg_temp.qty())).in_transit_out, 0, 'and is no longer in transit');

-- Isolation and branch list ---------------------------------------------------------------------------------
select tests.authenticate_as(tests.user_id('ownerA@test.local'));
select throws_ok(format($$ select public.request_transfer(%L, %L, jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), null, 'tr-key-0004') $$,
  tests.branch('A1'), tests.branch('B1'), pg_temp.qty()), 'P0001', 'forbidden', 'cannot transfer to another company');
select tests.authenticate_as(tests.user_id('clerkA3@test.local'));
select is((select count(*)::int from public.company_branches()), 3, 'staff can see their company''s branch names to pick a transfer partner');
select tests.authenticate_as(tests.user_id('salesB1@test.local'));
select is((select count(*)::int from public.stock_transfers), 0, 'other company sees no transfers');
select tests.clear_authentication();

select is_empty($$ select * from app.inventory_reconciliation_issues() r join public.branches b on b.id = r.branch_id
                   where b.organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'every branch reconciles with the ledger');

select * from finish();
rollback;
