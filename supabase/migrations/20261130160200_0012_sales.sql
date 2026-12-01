-- 0012: point of sale (blueprint §8). complete_sale records a sale atomically: server-side prices, role
-- discount limits, VAT-inclusive split per line, exact devices, stock deduction, cost snapshots, recorded payments.

-- Company VAT rate (UAE standard 5%; confirm registration with the accountant) and payment methods.
alter table public.organizations
  add column vat_rate numeric(6,4) not null default 0.05 check (vat_rate >= 0 and vat_rate < 1);

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9_]{2,20}$'),
  name text not null check (length(trim(name)) between 1 and 40),
  fee_pct numeric(5,2) not null default 0 check (fee_pct between 0 and 100),
  is_active boolean not null default true,
  unique (organization_id, code),
  unique (organization_id, id)
);
alter table public.payment_methods enable row level security;
grant select on public.payment_methods to authenticated;
create policy payment_methods_select on public.payment_methods for select to authenticated
  using (organization_id = (select app.current_org_id()));

create function app.create_default_payment_methods(p_org uuid)
returns void language sql security definer set search_path = ''
as $$
  insert into public.payment_methods (organization_id, code, name)
  values (p_org, 'CASH', 'Cash'), (p_org, 'CARD', 'Card'), (p_org, 'TABBY', 'Tabby'), (p_org, 'TAMARA', 'Tamara')
  on conflict (organization_id, code) do nothing
$$;
revoke execute on function app.create_default_payment_methods(uuid) from public, anon, authenticated;
select app.create_default_payment_methods(id) from public.organizations;

-- Returned stock waits in quarantine (inspected before it is sellable again). Available = on_hand - reserved - quarantined.
alter table public.branch_inventory
  add column quarantined int not null default 0 check (quarantined >= 0),
  add constraint branch_inventory_unsellable_le_on_hand check (reserved + quarantined <= on_hand);

create or replace function public.assistant_candidates(
  p_branch_id uuid,
  p_max_price numeric,
  p_brand_ids uuid[],
  p_min_storage_gb int,
  p_min_ram_gb int,
  p_require_5g boolean,
  p_require_nfc boolean
)
returns table (
  variant_id uuid,
  sku text,
  brand text,
  model text,
  ram_gb int,
  storage_gb int,
  color text,
  price numeric,
  available int,
  specs jsonb,
  spec_source text,
  spec_verified_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if app.current_org_id() is null or p_branch_id is null or not app.has_permission(p_branch_id, 'assistant.use') then
    perform app.raise('forbidden');
  end if;
  if p_max_price is null or p_max_price <= 0 or p_max_price > 1000000 then perform app.raise('invalid_input'); end if;

  return query
  with pool as (
    select v.id, v.sku, b.name as brand, m.name as model, m.brand_id, v.ram_gb, v.storage_gb, v.color,
           coalesce(bp.price, v.default_price) as price,
           bi.on_hand - bi.reserved - bi.quarantined as available,
           m.specs || v.spec_overrides as specs,
           m.spec_source, m.spec_verified_at
    from public.branch_inventory bi
    join public.product_variants v on v.id = bi.variant_id
    join public.product_models m on m.id = v.model_id
    join public.brands b on b.id = m.brand_id
    left join public.branch_prices bp on bp.branch_id = bi.branch_id and bp.variant_id = v.id
    where bi.branch_id = p_branch_id
      and v.organization_id = app.current_org_id()
      and v.is_active and m.is_active
      and bi.on_hand - bi.reserved - bi.quarantined > 0
  )
  select p.id, p.sku, p.brand, p.model, p.ram_gb, p.storage_gb, p.color, p.price, p.available, p.specs,
         p.spec_source, p.spec_verified_at
  from pool p
  where p.price <= p_max_price
    and (p_brand_ids is null or cardinality(p_brand_ids) = 0 or p.brand_id = any (p_brand_ids))
    and (p_min_storage_gb is null or p.storage_gb >= p_min_storage_gb)
    and (p_min_ram_gb is null or p.ram_gb >= p_min_ram_gb)
    and (p_require_5g is not true or (p.specs ->> 'network_5g') = 'true')
    and (p_require_nfc is not true or (p.specs ->> 'nfc') = 'true')
  order by p.price, p.sku;
end;
$$;

create or replace function public.adjust_stock(
  p_branch_id uuid,
  p_variant_id uuid,
  p_qty_delta int,
  p_reason text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_variant public.product_variants;
  v_existing public.stock_adjustments;
  v_inv public.branch_inventory;
  v_hash text;
  v_id uuid;
begin
  -- 1) Permission in this branch; variant must belong to the caller's company.
  if v_org is null or p_branch_id is null or not app.has_permission(p_branch_id, 'inventory.adjust') then
    perform app.raise('forbidden');
  end if;
  select * into v_variant from public.product_variants where id = p_variant_id;
  if not found or v_variant.organization_id <> v_org then perform app.raise('forbidden'); end if;

  -- 2) Input.
  if p_qty_delta is null or p_qty_delta = 0
     or p_reason is null or length(trim(p_reason)) not between 3 and 500
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    perform app.raise('invalid_input');
  end if;

  -- 3) Idempotency: serialize same-key retries, then replay or reject.
  v_hash := md5(concat_ws('|', p_branch_id, p_variant_id, p_qty_delta, trim(p_reason)));
  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || p_idempotency_key, 0));
  select * into v_existing from public.stock_adjustments
   where organization_id = v_org and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash = v_hash then return v_existing.id; end if;
    perform app.raise('idempotency_key_reused');
  end if;

  if v_variant.tracking_method <> 'QUANTITY' then perform app.raise('tracking_method_mismatch'); end if;

  -- 4) Lock the balance row (create it on first use).
  insert into public.branch_inventory (organization_id, branch_id, variant_id)
  values (v_org, p_branch_id, p_variant_id)
  on conflict (branch_id, variant_id) do nothing;
  select * into v_inv from public.branch_inventory
   where branch_id = p_branch_id and variant_id = p_variant_id
   for update;
  if v_inv.on_hand + p_qty_delta < v_inv.reserved + v_inv.quarantined then perform app.raise('insufficient_stock'); end if;

  -- 5) Document, balance, ledger, audit.
  update public.branch_inventory set on_hand = on_hand + p_qty_delta, updated_at = now() where id = v_inv.id;

  insert into public.stock_adjustments (organization_id, branch_id, variant_id, qty_delta, reason, idempotency_key, payload_hash, actor_id)
  values (v_org, p_branch_id, p_variant_id, p_qty_delta, trim(p_reason), p_idempotency_key, v_hash, auth.uid())
  returning id into v_id;

  insert into public.inventory_movements (organization_id, branch_id, variant_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
  values (v_org, p_branch_id, p_variant_id, 'ADJUSTMENT', p_qty_delta, 'stock_adjustment', v_id, auth.uid(), trim(p_reason));

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason, before, after)
  values (v_org, auth.uid(), 'adjust_stock', 'stock_adjustment', v_id, trim(p_reason),
          jsonb_build_object('on_hand', v_inv.on_hand), jsonb_build_object('on_hand', v_inv.on_hand + p_qty_delta));

  return v_id;
end;
$$;

create type public.sale_status as enum ('COMPLETED', 'VOIDED');
create type public.payment_kind as enum ('SALE', 'REFUND');

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid not null,
  number bigint generated always as identity unique,
  status public.sale_status not null default 'COMPLETED',
  cashier_id uuid not null,
  customer_name text check (length(customer_name) <= 120),
  vat_rate numeric(6,4) not null,
  subtotal numeric(12,2) not null default 0,
  discount_total numeric(12,2) not null default 0,
  net_total numeric(12,2) not null default 0,
  vat_total numeric(12,2) not null default 0,
  gross_total numeric(12,2) not null default 0,
  idempotency_key text not null,
  payload_hash text not null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  check (net_total + vat_total = gross_total),
  unique (organization_id, idempotency_key),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create index sales_branch_created_idx on public.sales (branch_id, created_at desc);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  sale_id uuid not null,
  variant_id uuid not null,
  device_unit_id uuid,
  quantity int not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  gross_amount numeric(12,2) not null check (gross_amount >= 0),
  net_amount numeric(12,2) not null,
  vat_amount numeric(12,2) not null,
  returned_quantity int not null default 0,
  check (net_amount + vat_amount = gross_amount),
  check (device_unit_id is null or quantity = 1),
  check (returned_quantity between 0 and quantity),
  unique (organization_id, id),
  foreign key (organization_id, sale_id) references public.sales (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, device_unit_id) references public.device_units (organization_id, id)
);
create index sale_items_sale_idx on public.sale_items (sale_id);

-- Cost snapshot at the time of sale: costs.view only (decision D4).
create table public.sale_item_costs (
  sale_item_id uuid primary key,
  organization_id uuid not null,
  unit_cost numeric(12,4),
  foreign key (organization_id, sale_item_id) references public.sale_items (organization_id, id) on delete cascade
);

-- Payments are RECORDED with the method and external reference; the app doesn't process or verify them.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  sale_id uuid not null,
  return_id uuid,
  method_id uuid not null,
  kind public.payment_kind not null,
  amount numeric(12,2) not null check (amount > 0),
  reference text check (length(reference) <= 120),
  fee_pct numeric(5,2) not null default 0,
  fee_amount numeric(12,2) not null default 0,
  status text not null default 'RECORDED' check (status = 'RECORDED'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, sale_id) references public.sales (organization_id, id) on delete cascade,
  foreign key (organization_id, method_id) references public.payment_methods (organization_id, id)
);
create index payments_sale_idx on public.payments (sale_id);

create function app.can_view_sale(p_sale_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.sales s
    where s.id = p_sale_id and s.organization_id = app.current_org_id()
      and (app.has_permission(s.branch_id, 'sales.view_branch')
           or (s.cashier_id = auth.uid() and app.has_permission(s.branch_id, 'sales.create'))))
$$;
create function app.sale_item_branch(p_sale_item_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select s.branch_id from public.sale_items i join public.sales s on s.id = i.sale_id where i.id = p_sale_item_id $$;
grant execute on function app.can_view_sale(uuid), app.sale_item_branch(uuid) to authenticated;

alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_item_costs enable row level security;
alter table public.payments enable row level security;
grant select on public.sales, public.sale_items, public.sale_item_costs, public.payments to authenticated;
create policy sales_select on public.sales for select to authenticated using (app.can_view_sale(id));
create policy sale_items_select on public.sale_items for select to authenticated using (app.can_view_sale(sale_id));
create policy payments_select on public.payments for select to authenticated using (app.can_view_sale(sale_id));
create policy sale_item_costs_select on public.sale_item_costs for select to authenticated
  using (app.has_permission(app.sale_item_branch(sale_item_id), 'costs.view'));

create function public.complete_sale(
  p_branch_id uuid,
  p_items jsonb,
  p_payments jsonb,
  p_customer_name text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_rate numeric;
  v_hash text;
  v_existing public.sales;
  v_sale uuid;
  v_item jsonb;
  v_pay jsonb;
  v_variant public.product_variants;
  v_device public.device_units;
  v_inv public.branch_inventory;
  v_method public.payment_methods;
  v_device_id uuid;
  v_devices uuid[] := '{}';
  v_price numeric; v_qty int; v_disc numeric; v_gross numeric; v_net numeric; v_cost numeric; v_amount numeric;
  v_max_pct numeric := coalesce(app.my_max_discount(), 0);
  v_can_discount boolean := app.has_permission(p_branch_id, 'sales.discount');
  v_item_id uuid;
  v_sub numeric := 0; v_disc_total numeric := 0; v_gross_total numeric := 0; v_net_total numeric := 0; v_paid numeric := 0;
begin
  if v_org is null or p_branch_id is null or not app.has_permission(p_branch_id, 'sales.create') then perform app.raise('forbidden'); end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50
     or jsonb_typeof(p_payments) is distinct from 'array' or jsonb_array_length(p_payments) not between 1 and 5
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or length(coalesce(p_customer_name, '')) > 120 then
    perform app.raise('invalid_input');
  end if;

  -- Idempotency: a retried request returns the original sale; a reused key with other content is rejected.
  v_hash := md5(concat_ws('|', p_branch_id, p_items::text, p_payments::text, coalesce(p_customer_name, '')));
  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':sale:' || p_idempotency_key, 0));
  select * into v_existing from public.sales where organization_id = v_org and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash = v_hash then return v_existing.id; end if;
    perform app.raise('idempotency_key_reused');
  end if;

  select vat_rate into v_rate from public.organizations where id = v_org;
  insert into public.sales (organization_id, branch_id, cashier_id, customer_name, vat_rate, idempotency_key, payload_hash)
  values (v_org, p_branch_id, auth.uid(), nullif(trim(p_customer_name), ''), v_rate, p_idempotency_key, v_hash)
  returning id into v_sale;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::int;
    v_disc := coalesce((v_item ->> 'discount')::numeric, 0);
    if v_qty is null or v_qty <= 0 or v_qty > 1000 or v_disc < 0 or round(v_disc, 2) <> v_disc then
      perform app.raise('invalid_input');
    end if;
    select * into v_variant from public.product_variants where id = (v_item ->> 'variant_id')::uuid;
    if not found or v_variant.organization_id <> v_org then perform app.raise('forbidden'); end if;

    -- The selling price is always read here, never taken from the client.
    v_price := coalesce((select price from public.branch_prices where branch_id = p_branch_id and variant_id = v_variant.id),
                        v_variant.default_price);
    if v_disc > 0 and not v_can_discount then perform app.raise('forbidden'); end if;
    if v_disc > round(v_price * v_qty * v_max_pct / 100, 2) or v_disc > v_price * v_qty then
      perform app.raise('discount_too_high');
    end if;

    insert into public.branch_inventory (organization_id, branch_id, variant_id)
    values (v_org, p_branch_id, v_variant.id)
    on conflict (branch_id, variant_id) do nothing;
    select * into v_inv from public.branch_inventory where branch_id = p_branch_id and variant_id = v_variant.id for update;

    v_device_id := (v_item ->> 'device_unit_id')::uuid;
    if v_variant.tracking_method = 'SERIALIZED' then
      if v_qty <> 1 or v_device_id is null or v_device_id = any (v_devices) then perform app.raise('invalid_input'); end if;
      select * into v_device from public.device_units where id = v_device_id for update;
      if not found or v_device.organization_id <> v_org or v_device.branch_id <> p_branch_id
         or v_device.variant_id <> v_variant.id or v_device.status <> 'IN_STOCK' then
        perform app.raise('device_unavailable');
      end if;
      v_devices := v_devices || v_device_id;
      v_cost := (select acquisition_cost from public.device_unit_costs where device_unit_id = v_device_id);
      update public.device_units set status = 'SOLD', updated_at = now() where id = v_device_id;
    else
      if v_device_id is not null then perform app.raise('invalid_input'); end if;
      v_cost := (select avg_unit_cost from public.inventory_costs where branch_inventory_id = v_inv.id);
    end if;
    if v_inv.on_hand - v_inv.reserved - v_inv.quarantined < v_qty then perform app.raise('insufficient_stock'); end if;
    update public.branch_inventory set on_hand = on_hand - v_qty, updated_at = now() where id = v_inv.id;

    -- VAT-inclusive split per line, half-up to fils (decision D5).
    v_gross := v_price * v_qty - v_disc;
    v_net := round(v_gross / (1 + v_rate), 2);
    insert into public.sale_items (organization_id, sale_id, variant_id, device_unit_id, quantity, unit_price, discount_amount,
                                   gross_amount, net_amount, vat_amount)
    values (v_org, v_sale, v_variant.id, v_device_id, v_qty, v_price, v_disc, v_gross, v_net, v_gross - v_net)
    returning id into v_item_id;
    insert into public.sale_item_costs (sale_item_id, organization_id, unit_cost) values (v_item_id, v_org, v_cost);
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
    values (v_org, p_branch_id, v_variant.id, v_device_id, 'SALE', -v_qty, 'sale', v_sale, auth.uid());

    v_sub := v_sub + v_price * v_qty;
    v_disc_total := v_disc_total + v_disc;
    v_gross_total := v_gross_total + v_gross;
    v_net_total := v_net_total + v_net;
  end loop;

  update public.sales
     set subtotal = v_sub, discount_total = v_disc_total, gross_total = v_gross_total,
         net_total = v_net_total, vat_total = v_gross_total - v_net_total
   where id = v_sale;

  for v_pay in select * from jsonb_array_elements(p_payments) loop
    v_amount := (v_pay ->> 'amount')::numeric;
    if v_amount is null or v_amount <= 0 or round(v_amount, 2) <> v_amount or length(coalesce(v_pay ->> 'reference', '')) > 120 then
      perform app.raise('invalid_input');
    end if;
    select * into v_method from public.payment_methods where id = (v_pay ->> 'method_id')::uuid;
    if not found or v_method.organization_id <> v_org or not v_method.is_active then perform app.raise('forbidden'); end if;
    insert into public.payments (organization_id, sale_id, method_id, kind, amount, reference, fee_pct, fee_amount, created_by)
    values (v_org, v_sale, v_method.id, 'SALE', v_amount, nullif(trim(v_pay ->> 'reference'), ''), v_method.fee_pct,
            round(v_amount * v_method.fee_pct / 100, 2), auth.uid());
    v_paid := v_paid + v_amount;
  end loop;
  if v_paid <> v_gross_total then perform app.raise('payment_mismatch'); end if;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'complete_sale', 'sale', v_sale,
          jsonb_build_object('branch_id', p_branch_id, 'gross_total', v_gross_total, 'discount_total', v_disc_total,
                             'lines', jsonb_array_length(p_items)));
  return v_sale;
exception
  when invalid_text_representation or numeric_value_out_of_range then
    perform app.raise('invalid_input');
end;
$$;
grant execute on function public.complete_sale(uuid, jsonb, jsonb, text, text) to authenticated;
