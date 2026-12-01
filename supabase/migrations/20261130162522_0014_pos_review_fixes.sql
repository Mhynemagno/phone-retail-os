-- 0014: fixes from the Phase 4 review.
--  * Receipt numbers per company (the global identity leaked other tenants' sales volume).
--  * Refunds only to methods used on the sale, capped at what was paid that way.
--  * Partial returns split gross/net/VAT telescopically and store them on the return line.
--  * The sale line keeps the device's IMEI/serial; cashiers (sales.create) see which branch a phone is at.

create table public.org_sequences (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  last_value bigint not null,
  primary key (organization_id, name)
);
alter table public.org_sequences enable row level security; -- no policies: internal counters only

alter table public.sales alter column number drop identity;
alter table public.sales drop constraint sales_number_key;
alter table public.sales add constraint sales_org_number_key unique (organization_id, number);
insert into public.org_sequences (organization_id, name, last_value)
select organization_id, 'sale', max(number) from public.sales group by organization_id;

alter table public.sale_items add column identifiers text[] not null default '{}';
update public.sale_items i set identifiers = array(select value from public.device_identifiers d where d.device_unit_id = i.device_unit_id order by type, value)
where i.device_unit_id is not null;

alter table public.sale_return_items
  add column gross_amount numeric(12,2) not null default 0,
  add column net_amount numeric(12,2) not null default 0,
  add column vat_amount numeric(12,2) not null default 0,
  add constraint sale_return_items_vat_check check (net_amount + vat_amount = gross_amount);

create or replace function public.complete_sale(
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
  v_number bigint;
  v_identifiers text[];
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
  -- Receipt numbers run per company (a shared counter would reveal other tenants' sales volume).
  insert into public.org_sequences (organization_id, name, last_value) values (v_org, 'sale', 1)
  on conflict (organization_id, name) do update set last_value = public.org_sequences.last_value + 1
  returning last_value into v_number;
  insert into public.sales (organization_id, branch_id, number, cashier_id, customer_name, vat_rate, idempotency_key, payload_hash)
  values (v_org, p_branch_id, v_number, auth.uid(), nullif(trim(p_customer_name), ''), v_rate, p_idempotency_key, v_hash)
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
      -- Keep the IMEI/serial on the sale line for warranty, whatever happens to the device later.
      v_identifiers := array(select value from public.device_identifiers where device_unit_id = v_device_id order by type, value);
    else
      if v_device_id is not null then perform app.raise('invalid_input'); end if;
      v_identifiers := '{}';
      v_cost := (select avg_unit_cost from public.inventory_costs where branch_inventory_id = v_inv.id);
    end if;
    if v_inv.on_hand - v_inv.reserved - v_inv.quarantined < v_qty then perform app.raise('insufficient_stock'); end if;
    update public.branch_inventory set on_hand = on_hand - v_qty, updated_at = now() where id = v_inv.id;

    -- VAT-inclusive split per line, half-up to fils (decision D5).
    v_gross := v_price * v_qty - v_disc;
    v_net := round(v_gross / (1 + v_rate), 2);
    insert into public.sale_items (organization_id, sale_id, variant_id, device_unit_id, quantity, unit_price, discount_amount,
                                   gross_amount, net_amount, vat_amount, identifiers)
    values (v_org, v_sale, v_variant.id, v_device_id, v_qty, v_price, v_disc, v_gross, v_net, v_gross - v_net, v_identifiers)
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

create or replace function public.lookup_identifier(p_value text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_value text := trim(coalesce(p_value, ''));
  v_device record;
  v_ident record;
  v_model uuid;
begin
  if v_org is null then perform app.raise('forbidden'); end if;
  if v_value = '' or length(v_value) > 64 then perform app.raise('invalid_input'); end if;

  -- 1) A physical device we already have (IMEI, serial or internal label).
  select di.device_unit_id, d.variant_id, d.branch_id, d.status into v_device
  from public.device_identifiers di join public.device_units d on d.id = di.device_unit_id
  where di.organization_id = v_org and di.value = v_value
  limit 1;
  if found then
    return jsonb_build_object('match', 'device', 'device_id', v_device.device_unit_id, 'variant_id', v_device.variant_id,
      'branch_id', case when app.has_permission(v_device.branch_id, 'inventory.view')
                     or app.has_permission(v_device.branch_id, 'sales.create') then v_device.branch_id end,
      'status', v_device.status);
  end if;

  -- 2) A new IMEI: identify the model by its TAC (first 8 digits).
  if app.imei_valid(v_value) then
    select model_id into v_model from public.device_tacs where organization_id = v_org and tac = left(v_value, 8);
    if found then return app.model_match(v_model, 'TAC'); end if;
    return jsonb_build_object('match', 'none', 'kind', 'IMEI');
  end if;

  -- 3) A catalog alias: GTIN/EAN/UPC, model number or internal SKU barcode.
  select variant_id, model_id, type into v_ident
  from public.product_identifiers
  where organization_id = v_org and type in ('GTIN', 'MODEL_NUMBER', 'INTERNAL') and upper(value) = upper(v_value)
  order by (variant_id is null)
  limit 1;
  if found then
    if v_ident.variant_id is not null then
      return jsonb_build_object('match', 'variant', 'variant_id', v_ident.variant_id, 'via', v_ident.type);
    end if;
    return app.model_match(v_ident.model_id, v_ident.type::text);
  end if;

  return jsonb_build_object('match', 'none', 'kind', case when v_value ~ '^(\d{8}|\d{12,14})$' then 'GTIN' else 'TEXT' end);
end;
$$;

create or replace function app.record_refunds(p_org uuid, p_sale_id uuid, p_return_id uuid, p_refunds jsonb, p_expected numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay jsonb;
  v_amount numeric;
  v_method public.payment_methods;
  v_total numeric := 0;
begin
  if jsonb_typeof(p_refunds) is distinct from 'array' or jsonb_array_length(p_refunds) not between 1 and 5 then
    perform app.raise('invalid_input');
  end if;
  for v_pay in select * from jsonb_array_elements(p_refunds) loop
    v_amount := (v_pay ->> 'amount')::numeric;
    if v_amount is null or v_amount <= 0 or round(v_amount, 2) <> v_amount or length(coalesce(v_pay ->> 'reference', '')) > 120 then
      perform app.raise('invalid_input');
    end if;
    select * into v_method from public.payment_methods where id = (v_pay ->> 'method_id')::uuid;
    if not found or v_method.organization_id <> p_org or not v_method.is_active then perform app.raise('forbidden'); end if;
    insert into public.payments (organization_id, sale_id, return_id, method_id, kind, amount, reference, created_by)
    values (p_org, p_sale_id, p_return_id, v_method.id, 'REFUND', v_amount, nullif(trim(v_pay ->> 'reference'), ''), auth.uid());
    v_total := v_total + v_amount;
    -- Refunds go back the way the customer paid, never more than was paid that way.
    if (select coalesce(sum(case when kind = 'REFUND' then -amount else amount end), 0)
          from public.payments where sale_id = p_sale_id and method_id = v_method.id) < 0 then
      perform app.raise('refund_exceeds_payment');
    end if;
  end loop;
  if v_total <> p_expected then perform app.raise('payment_mismatch'); end if;
end;
$$;

create or replace function public.process_return(p_sale_id uuid, p_items jsonb, p_refunds jsonb, p_reason text, p_idempotency_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_sale public.sales;
  v_existing public.sale_returns;
  v_hash text;
  v_return uuid;
  v_item jsonb;
  v_line public.sale_items;
  v_qty int;
  v_refund numeric := 0;
  v_g numeric;
  v_n numeric;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_org is null or not found or v_sale.organization_id <> v_org or not app.has_permission(v_sale.branch_id, 'sales.return') then
    perform app.raise('forbidden');
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 500
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    perform app.raise('invalid_input');
  end if;
  v_hash := md5(concat_ws('|', p_sale_id, p_items::text, p_refunds::text, trim(p_reason)));
  select * into v_existing from public.sale_returns where organization_id = v_org and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash = v_hash then return v_existing.id; end if;
    perform app.raise('idempotency_key_reused');
  end if;
  if v_sale.status <> 'COMPLETED' then perform app.raise('return_exceeds_sale'); end if;

  insert into public.sale_returns (organization_id, sale_id, branch_id, reason, idempotency_key, payload_hash, created_by)
  values (v_org, p_sale_id, v_sale.branch_id, trim(p_reason), p_idempotency_key, v_hash, auth.uid())
  returning id into v_return;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::int;
    select * into v_line from public.sale_items where id = (v_item ->> 'sale_item_id')::uuid and sale_id = p_sale_id for update;
    if not found or v_qty is null or v_qty <= 0 then perform app.raise('invalid_input'); end if;
    if v_qty > v_line.quantity - v_line.returned_quantity then perform app.raise('return_exceeds_sale'); end if;

    -- Telescoping split: the pieces of a line returned over several visits always add up to the line exactly.
    v_g := round(v_line.gross_amount * (v_line.returned_quantity + v_qty) / v_line.quantity, 2)
         - round(v_line.gross_amount * v_line.returned_quantity / v_line.quantity, 2);
    v_n := round(v_line.net_amount * (v_line.returned_quantity + v_qty) / v_line.quantity, 2)
         - round(v_line.net_amount * v_line.returned_quantity / v_line.quantity, 2);
    update public.sale_items set returned_quantity = returned_quantity + v_qty where id = v_line.id;
    insert into public.sale_return_items (organization_id, return_id, sale_item_id, quantity, gross_amount, net_amount, vat_amount)
    values (v_org, v_return, v_line.id, v_qty, v_g, v_n, v_g - v_n);
    v_refund := v_refund + v_g;

    -- Back into the selling branch, held in quarantine until inspected.
    insert into public.branch_inventory (organization_id, branch_id, variant_id)
    values (v_org, v_sale.branch_id, v_line.variant_id) on conflict (branch_id, variant_id) do nothing;
    update public.branch_inventory
       set on_hand = on_hand + v_qty, quarantined = quarantined + v_qty, updated_at = now()
     where branch_id = v_sale.branch_id and variant_id = v_line.variant_id;
    if v_line.device_unit_id is not null then
      update public.device_units set status = 'QUARANTINE', branch_id = v_sale.branch_id, updated_at = now() where id = v_line.device_unit_id;
    end if;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id, reason)
    values (v_org, v_sale.branch_id, v_line.variant_id, v_line.device_unit_id, 'RETURN', v_qty, 'sale_return', v_return, auth.uid(), trim(p_reason));
  end loop;

  perform app.record_refunds(v_org, p_sale_id, v_return, p_refunds, v_refund);
  update public.sale_returns set refund_total = v_refund where id = v_return;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason, after)
  values (v_org, auth.uid(), 'process_return', 'sale', p_sale_id, trim(p_reason), jsonb_build_object('return_id', v_return, 'refund_total', v_refund));
  return v_return;
exception
  when invalid_text_representation or numeric_value_out_of_range then
    perform app.raise('invalid_input');
end;
$$;
