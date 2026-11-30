begin;
select no_plan();
select tests.rbac_fixture();
select tests.inventory_fixture();

insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 1);
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d001', 'OPENING', 1, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local'));

create temp table t (name text primary key, id uuid);
grant all on t to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where name = p $$;
create function pg_temp.inv(p_branch text, p_variant uuid) returns public.branch_inventory language sql as $$
  select * from public.branch_inventory where branch_id = tests.branch(p_branch) and variant_id = p_variant $$;
create function pg_temp.avg(p_branch text) returns numeric language sql as $$
  select ic.avg_unit_cost from public.inventory_costs ic join public.branch_inventory bi on bi.id = ic.branch_inventory_id
  where bi.branch_id = tests.branch(p_branch) and bi.variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002' $$;
create function pg_temp.item(p_transfer uuid, p_variant uuid) returns uuid language sql as $$
  select id from public.stock_transfer_items where transfer_id = p_transfer and variant_id = p_variant $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Costs travel with the units: snapshot at dispatch, not re-read at receipt -----------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
insert into t values ('c', public.request_transfer(tests.branch('A1'), tests.branch('A2'),
  jsonb_build_array(jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d002', 'quantity', 10)), null, 'tf-key-0001'));
select public.approve_transfer(pg_temp.id('c'));
select public.dispatch_transfer(pg_temp.id('c'), '{}'::uuid[], 'tf-dis-0001');
select tests.clear_authentication();
update public.inventory_costs set avg_unit_cost = 400
 where branch_inventory_id = (pg_temp.inv('A1', 'aaaaaaaa-0000-0000-0000-00000000d002')).id; -- the source's average moves on
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select public.receive_transfer(pg_temp.id('c'), jsonb_build_array(jsonb_build_object('item_id', pg_temp.item(pg_temp.id('c'), 'aaaaaaaa-0000-0000-0000-00000000d002'), 'quantity', 10)),
  '{}'::uuid[], 'tf-rec-0001');
select tests.clear_authentication();
select is(pg_temp.avg('A2'), 210.0000::numeric(12,4), 'destination valued at the cost the units left with (10 @210 + 10 @210)');

-- Closing counts what physically came back; the rest is a recorded write-off ----------------------------
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
insert into t values ('r', public.request_transfer(tests.branch('A1'), tests.branch('A2'), jsonb_build_array(
  jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d002', 'quantity', 3),
  jsonb_build_object('variant_id', 'aaaaaaaa-0000-0000-0000-00000000d001', 'quantity', 1)), null, 'tf-key-0002'));
select tests.clear_authentication();
update public.branch_inventory set on_hand = on_hand + 10 where branch_id = tests.branch('A1') and variant_id = 'aaaaaaaa-0000-0000-0000-00000000d002';
insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
values ('aaaaaaaa-0000-0000-0000-000000000000', tests.branch('A1'), 'aaaaaaaa-0000-0000-0000-00000000d002', 'OPENING', 10, 'fixture', gen_random_uuid(), tests.user_id('ownerA@test.local'));
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select public.approve_transfer(pg_temp.id('r'));
select public.dispatch_transfer(pg_temp.id('r'), array['aaaaaaaa-0000-0000-0000-0000000de001']::uuid[], 'tf-dis-0002');
select tests.authenticate_as(tests.user_id('areaA@test.local'));
select public.receive_transfer(pg_temp.id('r'), jsonb_build_array(jsonb_build_object('item_id', pg_temp.item(pg_temp.id('r'), 'aaaaaaaa-0000-0000-0000-00000000d002'), 'quantity', 1)),
  '{}'::uuid[], 'tf-rec-0002');
select tests.authenticate_as(tests.user_id('mgrA1@test.local'));
select throws_ok(format($$ select public.close_transfer(%L, '[]'::jsonb, array['aaaaaaaa-0000-0000-0000-0000000de003']::uuid[], 'Wrong phone') $$, pg_temp.id('r')),
  'P0001', 'transfer_device_mismatch', 'only phones on this transfer can be scanned back in');
select throws_ok(format($$ select public.close_transfer(%L, jsonb_build_array(jsonb_build_object('item_id', %L, 'quantity', 3)), '{}'::uuid[], 'Too many') $$,
  pg_temp.id('r'), pg_temp.item(pg_temp.id('r'), 'aaaaaaaa-0000-0000-0000-00000000d002')), 'P0001', 'invalid_input', 'cannot count back more than is outstanding');
select lives_ok(format($$ select public.close_transfer(%L, jsonb_build_array(jsonb_build_object('item_id', %L, 'quantity', 1)),
  array['aaaaaaaa-0000-0000-0000-0000000de001']::uuid[], 'Van came back with one box and the phone') $$,
  pg_temp.id('r'), pg_temp.item(pg_temp.id('r'), 'aaaaaaaa-0000-0000-0000-00000000d002')), 'closed: 1 box and the phone counted back, 1 box written off');
select lives_ok(format($$ select public.close_transfer(%L, '[]'::jsonb, '{}'::uuid[], 'Retry') $$, pg_temp.id('r')), 'retrying a close is harmless');
select tests.clear_authentication();
select is((pg_temp.inv('A1', 'aaaaaaaa-0000-0000-0000-00000000d002')).on_hand, 8, 'source: 10 − 10 (first transfer) + 10 restocked − 3 sent + 1 counted back');
select is((pg_temp.inv('A1', 'aaaaaaaa-0000-0000-0000-00000000d002')).in_transit_out, 0, 'nothing left in transit');
select is((select status::text || '@' || (branch_id = tests.branch('A1'))::text from public.device_units where id = 'aaaaaaaa-0000-0000-0000-0000000de001'),
  'IN_STOCK@true', 'scanned phone is back in stock at the source');
select is((select sum(qty_delta)::int from public.inventory_movements where ref_id = pg_temp.id('r') and movement_type = 'ADJUSTMENT'), -1,
  'the unaccounted box is a recorded write-off');

select is_empty($$ select * from app.inventory_reconciliation_issues() r join public.branches b on b.id = r.branch_id
                   where b.organization_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'every branch reconciles with the ledger');

select * from finish();
rollback;
