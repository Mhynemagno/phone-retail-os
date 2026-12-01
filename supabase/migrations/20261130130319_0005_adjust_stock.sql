-- 0005: adjust_stock — the pattern every stock-changing RPC follows:
--   1) permission + company check  2) input validation  3) idempotency (key + payload hash)
--   4) lock the balance row  5) document + balance + ledger + audit in one transaction.

create table public.stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid not null,
  variant_id uuid not null,
  qty_delta int not null check (qty_delta <> 0),
  reason text not null,
  idempotency_key text not null,
  payload_hash text not null,
  actor_id uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

alter table public.stock_adjustments enable row level security;
grant select on public.stock_adjustments to authenticated;
create policy stock_adjustments_select on public.stock_adjustments for select to authenticated
  using (app.has_permission(branch_id, 'inventory.view'));

create function public.adjust_stock(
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
  if v_inv.on_hand + p_qty_delta < v_inv.reserved then perform app.raise('insufficient_stock'); end if;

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
grant execute on function public.adjust_stock(uuid, uuid, int, text, text) to authenticated;

-- Ops/test check: balances whose on_hand differs from the sum of their ledger movements.
create function app.inventory_reconciliation_issues()
returns table (branch_id uuid, variant_id uuid, on_hand int, ledger_sum bigint)
language sql stable security definer set search_path = ''
as $$
  with ledger as (
    select m.branch_id, m.variant_id, sum(m.qty_delta) as s
    from public.inventory_movements m
    group by m.branch_id, m.variant_id
  )
  select coalesce(bi.branch_id, l.branch_id), coalesce(bi.variant_id, l.variant_id),
         coalesce(bi.on_hand, 0), coalesce(l.s, 0)
  from public.branch_inventory bi
  full join ledger l on l.branch_id = bi.branch_id and l.variant_id = bi.variant_id
  where coalesce(bi.on_hand, 0) <> coalesce(l.s, 0)
$$;
revoke execute on function app.inventory_reconciliation_issues() from public, anon, authenticated;
