-- 0010: fixes from the Phase 2 review.
--  I4: a product's tracking method is locked once it has stock, devices or draft receipt lines, and
--      commit_receipt re-checks every line against the current method.
--  I5: purchase costs on receipt lines are readable only while entering a draft, or with costs.view (decision D4).
--  I2: variants record how many IMEIs one unit carries, so the scanner can attach a dual-SIM phone's 2nd IMEI.

alter table public.product_variants
  add column imei_count smallint not null default 1 check (imei_count between 0 and 2);
comment on column public.product_variants.imei_count is
  'IMEIs per physical unit for SERIALIZED products: 0 = serial number only, 1 = single SIM, 2 = dual SIM.';

create function app.guard_tracking_method()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tracking_method is distinct from old.tracking_method and (
       exists (select 1 from public.branch_inventory
               where variant_id = old.id and (on_hand > 0 or reserved > 0 or in_transit_out > 0))
       or exists (select 1 from public.device_units where variant_id = old.id)
       or exists (select 1 from public.purchase_receipt_lines l join public.purchase_receipts r on r.id = l.receipt_id
                  where l.variant_id = old.id and r.status = 'DRAFT')) then
    perform app.raise('tracking_method_locked');
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_tracking_method() from public, anon, authenticated;

create trigger product_variants_guard_tracking_method
before update of tracking_method on public.product_variants
for each row execute function app.guard_tracking_method();

create or replace function public.commit_receipt(p_receipt_id uuid, p_idempotency_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_receipt public.purchase_receipts;
  v_line record;
  v_inv public.branch_inventory;
  v_avg numeric;
  v_device uuid;
  v_units int := 0;
  v_constraint text;
begin
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then perform app.raise('invalid_input'); end if;
  select * into v_receipt from public.purchase_receipts where id = p_receipt_id for update;
  if not found or v_receipt.organization_id <> v_org or not app.has_permission(v_receipt.branch_id, 'inventory.receive') then
    perform app.raise('forbidden');
  end if;
  if v_receipt.status = 'COMMITTED' and v_receipt.idempotency_key = p_idempotency_key then return v_receipt.id; end if;
  if v_receipt.status <> 'DRAFT' then perform app.raise('receipt_not_draft'); end if;
  if not exists (select 1 from public.purchase_receipt_lines where receipt_id = p_receipt_id) then perform app.raise('invalid_input'); end if;
  if exists (select 1 from public.purchase_receipt_lines where receipt_id = p_receipt_id and unit_cost is null) then
    perform app.raise('missing_cost');
  end if;
  if exists (
       select 1 from public.purchase_receipt_line_identifiers li
       join public.device_identifiers di on di.organization_id = v_org and di.type = li.type and di.value = li.value
       where li.receipt_id = p_receipt_id) then
    perform app.raise('duplicate_identifier');
  end if;

  for v_line in
    select l.*, v.tracking_method
    from public.purchase_receipt_lines l join public.product_variants v on v.id = l.variant_id
    where l.receipt_id = p_receipt_id order by l.created_at, l.id
  loop
    insert into public.branch_inventory (organization_id, branch_id, variant_id)
    values (v_org, v_receipt.branch_id, v_line.variant_id)
    on conflict (branch_id, variant_id) do nothing;
    select * into v_inv from public.branch_inventory
     where branch_id = v_receipt.branch_id and variant_id = v_line.variant_id for update;

    -- Re-check each line against the product's current tracking method (defence in depth; see the lock below).
    if (v_line.tracking_method = 'SERIALIZED'
          and (v_line.quantity <> 1 or not exists (select 1 from public.purchase_receipt_line_identifiers where line_id = v_line.id)))
       or (v_line.tracking_method = 'QUANTITY'
          and exists (select 1 from public.purchase_receipt_line_identifiers where line_id = v_line.id)) then
      perform app.raise('tracking_method_mismatch');
    end if;

    if v_line.tracking_method = 'SERIALIZED' then
      insert into public.device_units (organization_id, variant_id, branch_id)
      values (v_org, v_line.variant_id, v_receipt.branch_id) returning id into v_device;
      insert into public.device_identifiers (organization_id, device_unit_id, type, value)
      select v_org, v_device, type, value from public.purchase_receipt_line_identifiers where line_id = v_line.id;
      insert into public.device_unit_costs (device_unit_id, organization_id, acquisition_cost)
      values (v_device, v_org, v_line.unit_cost);
    else
      v_device := null;
      -- Weighted-average cost (decision D1); unknown prior cost counts as this delivery's cost.
      select avg_unit_cost into v_avg from public.inventory_costs where branch_inventory_id = v_inv.id;
      insert into public.inventory_costs (branch_inventory_id, organization_id, avg_unit_cost)
      values (v_inv.id, v_org, round((v_inv.on_hand * coalesce(v_avg, v_line.unit_cost) + v_line.quantity * v_line.unit_cost)
                                     / (v_inv.on_hand + v_line.quantity), 4))
      on conflict (branch_inventory_id) do update set avg_unit_cost = excluded.avg_unit_cost, updated_at = now();
    end if;

    update public.branch_inventory set on_hand = on_hand + v_line.quantity, updated_at = now() where id = v_inv.id;
    insert into public.inventory_movements (organization_id, branch_id, variant_id, device_unit_id, movement_type, qty_delta, ref_type, ref_id, actor_id)
    values (v_org, v_receipt.branch_id, v_line.variant_id, v_device, 'RECEIPT', v_line.quantity, 'purchase_receipt', p_receipt_id, auth.uid());
    v_units := v_units + v_line.quantity;
  end loop;

  update public.purchase_receipts
     set status = 'COMMITTED', committed_at = now(), committed_by = auth.uid(), idempotency_key = p_idempotency_key
   where id = p_receipt_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'commit_receipt', 'purchase_receipt', p_receipt_id,
          jsonb_build_object('branch_id', v_receipt.branch_id, 'units', v_units,
                             'lines', (select count(*) from public.purchase_receipt_lines where receipt_id = p_receipt_id)));
  return p_receipt_id;
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    -- A concurrent commit took the same IMEI/serial first; or the key belongs to another receipt.
    if v_constraint like 'device_identifiers%' then perform app.raise('duplicate_identifier'); end if;
    perform app.raise('idempotency_key_reused');
end;
$$;

-- Costs on receipt lines: no direct column access; read through receipt_line_costs().
revoke select on public.purchase_receipt_lines from authenticated;
grant select (id, organization_id, receipt_id, variant_id, quantity, created_at) on public.purchase_receipt_lines to authenticated;

create function public.receipt_line_costs(p_receipt_id uuid)
returns table (line_id uuid, unit_cost numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.unit_cost
  from public.purchase_receipt_lines l
  join public.purchase_receipts r on r.id = l.receipt_id
  where r.id = p_receipt_id
    and r.organization_id = app.current_org_id()
    and ((r.status = 'DRAFT' and app.has_permission(r.branch_id, 'inventory.receive'))
         or app.has_permission(r.branch_id, 'costs.view'))
$$;
grant execute on function public.receipt_line_costs(uuid) to authenticated;
