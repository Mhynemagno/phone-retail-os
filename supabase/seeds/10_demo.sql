-- Fictional demo data for LOCAL development and e2e tests only (never pushed to remote projects).
-- All demo accounts share one password, defined once below and in tests/e2e/demo.ts.

create or replace function pg_temp.demo_user(p_email text, p_full_name text, p_org uuid)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
  v_password constant text := 'demo-retail-2026';
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email,
    extensions.crypt(v_password, extensions.gen_salt('bf')), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'),
                       'organization_id', p_org, 'full_name', p_full_name),
    jsonb_build_object('full_name', p_full_name), now(), now(), '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true),
          'email', now(), now(), now());
  return v_id;
end;
$$;

create or replace function pg_temp.demo_assign(p_user uuid, p_role_name text, p_branch_codes text[])
returns void
language plpgsql
as $$
declare
  v_org uuid := (select organization_id from public.profiles where id = p_user);
begin
  update public.profiles
     set role_id = (select id from public.roles where organization_id = v_org and name = p_role_name)
   where id = p_user;
  insert into public.staff_branches (organization_id, user_id, branch_id)
  select v_org, p_user, b.id from public.branches b where b.organization_id = v_org and b.code = any (p_branch_codes);
end;
$$;

do $$
declare
  demo uuid := gen_random_uuid();
  second uuid := gen_random_uuid();
  samsung uuid := gen_random_uuid();
  xiaomi uuid := gen_random_uuid();
  apple uuid := gen_random_uuid();
  a16 uuid := gen_random_uuid();
  s24 uuid := gen_random_uuid();
  redmi uuid := gen_random_uuid();
  ip15 uuid := gen_random_uuid();
begin
  -- Company 1 -----------------------------------------------------------------------------
  insert into public.organizations (id, name) values (demo, 'Demo Mobiles LLC');
  insert into public.branches (organization_id, code, name) values
    (demo, 'DXB-01', 'Deira'), (demo, 'DXB-02', 'Al Barsha'), (demo, 'SHJ-01', 'Sharjah');
  perform app.create_default_roles(demo);

  perform pg_temp.demo_assign(pg_temp.demo_user('owner@demo.test', 'Omar Owner', demo), 'Owner', '{}');
  perform pg_temp.demo_assign(pg_temp.demo_user('area.dubai@demo.test', 'Aisha Area', demo), 'Area Manager', '{DXB-01,DXB-02}');
  perform pg_temp.demo_assign(pg_temp.demo_user('manager.deira@demo.test', 'Mariam Manager', demo), 'Branch Manager', '{DXB-01}');
  perform pg_temp.demo_assign(pg_temp.demo_user('sales.deira@demo.test', 'Sami Sales', demo), 'Salesperson', '{DXB-01}');
  perform pg_temp.demo_assign(pg_temp.demo_user('clerk.barsha@demo.test', 'Karim Clerk', demo), 'Stock Clerk', '{DXB-02}');
  perform pg_temp.demo_assign(pg_temp.demo_user('sales.sharjah@demo.test', 'Sara Sales', demo), 'Salesperson', '{SHJ-01}');
  perform pg_temp.demo_user('new.hire@demo.test', 'Nadia New', demo);

  insert into public.brands (id, organization_id, name) values
    (samsung, demo, 'Samsung'), (xiaomi, demo, 'Xiaomi'), (apple, demo, 'Apple');
  insert into public.product_models (id, organization_id, brand_id, name, release_year) values
    (a16, demo, samsung, 'Galaxy A16', 2024),
    (s24, demo, samsung, 'Galaxy S24', 2024),
    (redmi, demo, xiaomi, 'Redmi 14C', 2024),
    (ip15, demo, apple, 'iPhone 15', 2023);
  insert into public.product_variants (organization_id, model_id, sku, ram_gb, storage_gb, color, tracking_method, default_price) values
    (demo, a16, 'SM-A165-4-128-BLK', 4, 128, 'Black', 'SERIALIZED', 649),
    (demo, a16, 'SM-A165-6-128-BLU', 6, 128, 'Light Blue', 'SERIALIZED', 729),
    (demo, s24, 'SM-S921-8-256-GRY', 8, 256, 'Marble Grey', 'SERIALIZED', 2899),
    (demo, redmi, 'RM-14C-4-128-BLK', 4, 128, 'Midnight Black', 'QUANTITY', 349),
    (demo, redmi, 'RM-14C-8-256-GRN', 8, 256, 'Sage Green', 'QUANTITY', 449),
    (demo, ip15, 'IP15-128-BLK', 6, 128, 'Black', 'SERIALIZED', 2999);
  update public.product_variants set imei_count = 2 where organization_id = demo and sku like 'SM-A165-%'; -- dual SIM

  -- A per-device product identified by serial number only (no IMEI).
  insert into public.product_models (id, organization_id, brand_id, name, release_year)
  values (gen_random_uuid(), demo, samsung, 'Galaxy Watch7', 2024);
  insert into public.product_variants (organization_id, model_id, sku, storage_gb, color, tracking_method, imei_count, default_price)
  select demo, id, 'SM-L310-44-GRN', 32, 'Green', 'SERIALIZED', 0, 1099
  from public.product_models where organization_id = demo and name = 'Galaxy Watch7';

  -- Local lookup data (fictional codes): IMEI TACs -> models, retail-box GTINs -> variants.
  insert into public.device_tacs (organization_id, tac, model_id) values
    (demo, '35012345', a16),  -- Galaxy A16 has two variants: scanning asks which one
    (demo, '35098765', s24);  -- Galaxy S24 has one variant: resolves directly
  insert into public.product_identifiers (organization_id, variant_id, type, value)
  select demo, pv.id, 'GTIN', codes.gtin
  from (values ('RM-14C-4-128-BLK', '6941812712345'), ('RM-14C-8-256-GRN', '6941812798765'),
               ('SM-S921-8-256-GRY', '8806095123456'), ('SM-L310-44-GRN', '8806095654321')) as codes(sku, gtin)
  join public.product_variants pv on pv.organization_id = demo and pv.sku = codes.sku;

  -- Opening stock for quantity-tracked Redmi phones, with costs and OPENING ledger movements.
  insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand)
  select demo, b.id, pv.id, st.qty
  from (values ('DXB-01', 'RM-14C-4-128-BLK', 12), ('DXB-01', 'RM-14C-8-256-GRN', 5), ('DXB-02', 'RM-14C-4-128-BLK', 4))
       as st(code, sku, qty)
  join public.branches b on b.organization_id = demo and b.code = st.code
  join public.product_variants pv on pv.organization_id = demo and pv.sku = st.sku;
  insert into public.inventory_costs (branch_inventory_id, organization_id, avg_unit_cost)
  select bi.id, demo, case pv.sku when 'RM-14C-4-128-BLK' then 230 else 320 end
  from public.branch_inventory bi join public.product_variants pv on pv.id = bi.variant_id
  where bi.organization_id = demo;
  insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
  select demo, bi.branch_id, bi.variant_id, 'OPENING', bi.on_hand, 'opening_balance', gen_random_uuid(),
         (select id from public.profiles where email = 'owner@demo.test'), 'Demo opening stock'
  from public.branch_inventory bi where bi.organization_id = demo;

  -- Company 2 (same branch code on purpose: proves isolation) ------------------------------
  insert into public.organizations (id, name) values (second, 'Second Phones Trading');
  insert into public.branches (organization_id, code, name) values (second, 'DXB-01', 'Karama');
  perform app.create_default_roles(second);
  perform pg_temp.demo_assign(pg_temp.demo_user('owner@second.test', 'Faisal Owner', second), 'Owner', '{}');
  perform pg_temp.demo_assign(pg_temp.demo_user('sales@second.test', 'Huda Sales', second), 'Salesperson', '{DXB-01}');
end;
$$;
