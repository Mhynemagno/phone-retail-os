begin;
select no_plan();

-- Signed-out callers (anon) can execute none of our functions.
select is_empty($$
  select p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app')
    and has_function_privilege('anon', p.oid, 'execute')
$$, 'anon cannot execute any public/app function');

-- Signed-out callers can read or write no table.
select is_empty($$
  select c.oid::regclass::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
         or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'))
$$, 'anon has no table privileges');

-- Every function in our schemas pins search_path.
select is_empty($$
  select p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app')
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
$$, 'every public/app function sets search_path');

-- The API surface signed-in users can call is exactly our RPCs.
select set_eq($$
  select p.proname::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
$$, array['adjust_stock','assign_staff','delete_role','my_access','save_role',
        'create_receipt','add_receipt_item','add_receipt_identifier','set_receipt_line','remove_receipt_line','cancel_receipt','commit_receipt','lookup_identifier','map_identifier','receipt_line_costs','assistant_candidates','complete_sale','process_return','void_sale','release_quarantine',
        'request_transfer','approve_transfer','cancel_transfer','dispatch_transfer','receive_transfer','close_transfer','company_branches',
        'report_sales_daily','report_payments','report_products','report_staff','report_stock','report_stock_integrity','import_opening_stock',
        'my_subscription','create_branch','am_platform_admin','platform_companies','platform_set_subscription',
        'save_company_settings','save_payment_method','take_external_lookup','lookup_tac_model'],
  'authenticated can call only the intended RPCs');

select * from finish();
rollback;
