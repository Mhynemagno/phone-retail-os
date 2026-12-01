-- 0016: Business Central reports (blueprint §10). Read-only; definitions in docs/superpowers/plans/2026-11-30-phase-6-business-central.md.
-- Business date = created_at in Asia/Dubai. Revenue belongs to the selling branch; returns land on the return date.
-- Per branch: reports.view to see a report; reports.financial for fees; reports.financial + costs.view for COGS and stock value.
-- Columns the caller may not see are null, never 0.

-- Returns use the split process_return stores on each return line (0014). Fill it in for returns made before 0014.
update public.sale_return_items ri
   set gross_amount = round(i.gross_amount * ri.quantity / i.quantity, 2),
       net_amount = round(i.net_amount * ri.quantity / i.quantity, 2),
       vat_amount = round(i.gross_amount * ri.quantity / i.quantity, 2) - round(i.net_amount * ri.quantity / i.quantity, 2)
  from public.sale_items i
 where i.id = ri.sale_item_id and ri.gross_amount = 0 and i.gross_amount > 0;

-- Say what each reports permission shows, as the reports now implement it.
update public.permissions set description = 'Sales, units, staff sales, stock, low stock and transfer dashboards' where key = 'reports.view';
update public.permissions set description = 'Profit, margin, payment takings and fees, and daily cash' where key = 'reports.financial';

-- The branches the caller may report on, after checking the date range. Null/empty = all branches with reports.view.
create function app.report_branches(p_branch_ids uuid[], p_from date, p_to date)
returns uuid[] language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v uuid[];
begin
  if v_org is null then perform app.raise('forbidden'); end if;
  if (p_from is null) <> (p_to is null) or p_from > p_to or p_to - p_from > 365 then perform app.raise('invalid_input'); end if;
  if coalesce(cardinality(p_branch_ids), 0) = 0 then
    select array_agg(b.id) into v from public.branches b where b.organization_id = v_org and app.has_permission(b.id, 'reports.view');
    if v is null then perform app.raise('forbidden'); end if;
    return v;
  end if;
  if cardinality(p_branch_ids) > 200 or exists (
       select 1 from unnest(p_branch_ids) x(id)
       where not exists (select 1 from public.branches b where b.id = x.id and b.organization_id = v_org)
          or not app.has_permission(x.id, 'reports.view')) then
    perform app.raise('forbidden');
  end if;
  return array(select distinct unnest(p_branch_ids));
end;
$$;

-- What the caller may see in each permitted branch.
create function app.report_scope(p_branch_ids uuid[], p_from date, p_to date)
returns table (branch_id uuid, financial boolean, costs boolean)
language sql stable security definer set search_path = ''
as $$
  select b, app.has_permission(b, 'reports.financial'),
         app.has_permission(b, 'reports.financial') and app.has_permission(b, 'costs.view')
  from unnest(app.report_branches(p_branch_ids, p_from, p_to)) b
$$;

create type public.report_sales_daily_row as (
  business_date date, branch_id uuid,
  sales_count int, units int, sales_gross numeric, discounts numeric, net_sales numeric, vat numeric,
  returns_count int, returned_units int, returns_gross numeric, returns_net numeric, returns_vat numeric,
  cogs numeric, returns_cogs numeric, payment_fees numeric, lines_without_cost int
);

create function public.report_sales_daily(p_branch_ids uuid[], p_from date, p_to date)
returns setof public.report_sales_daily_row language sql stable security definer set search_path = ''
as $$
  with sc as (select * from app.report_scope(p_branch_ids, p_from, p_to)),
  win as (select p_from::timestamp at time zone 'Asia/Dubai' as lo, (p_to + 1)::timestamp at time zone 'Asia/Dubai' as hi),
  s as (
    select (sa.created_at at time zone 'Asia/Dubai')::date as d, sa.branch_id,
           count(distinct sa.id)::int as sales_count, sum(i.quantity)::int as units, sum(i.gross_amount) as sales_gross,
           sum(i.discount_amount) as discounts, sum(i.net_amount) as net_sales, sum(i.vat_amount) as vat,
           round(sum(c.unit_cost * i.quantity), 2) as cogs, (count(*) filter (where c.unit_cost is null))::int as no_cost
    from public.sales sa
    join sc on sc.branch_id = sa.branch_id
    cross join win
    join public.sale_items i on i.sale_id = sa.id
    left join public.sale_item_costs c on c.sale_item_id = i.id
    where sa.status = 'COMPLETED' and sa.created_at >= win.lo and sa.created_at < win.hi
    group by 1, 2),
  f as (
    select (sa.created_at at time zone 'Asia/Dubai')::date as d, sa.branch_id, sum(p.fee_amount) as fees
    from public.sales sa
    join sc on sc.branch_id = sa.branch_id
    cross join win
    join public.payments p on p.sale_id = sa.id and p.kind = 'SALE'
    where sa.status = 'COMPLETED' and sa.created_at >= win.lo and sa.created_at < win.hi
    group by 1, 2),
  r as (
    select (rt.created_at at time zone 'Asia/Dubai')::date as d, rt.branch_id,
           count(distinct rt.id)::int as returns_count, sum(ri.quantity)::int as returned_units,
           sum(ri.gross_amount) as returns_gross,
           sum(ri.net_amount) as returns_net,
           round(sum(c.unit_cost * ri.quantity), 2) as returns_cogs
    from public.sale_returns rt
    join sc on sc.branch_id = rt.branch_id
    cross join win
    join public.sale_return_items ri on ri.return_id = rt.id
    join public.sale_items i on i.id = ri.sale_item_id
    left join public.sale_item_costs c on c.sale_item_id = i.id
    where rt.created_at >= win.lo and rt.created_at < win.hi
    group by 1, 2),
  k as (select d, branch_id from s union select d, branch_id from r)
  select k.d, k.branch_id,
         coalesce(s.sales_count, 0), coalesce(s.units, 0), coalesce(s.sales_gross, 0), coalesce(s.discounts, 0),
         coalesce(s.net_sales, 0), coalesce(s.vat, 0),
         coalesce(r.returns_count, 0), coalesce(r.returned_units, 0), coalesce(r.returns_gross, 0), coalesce(r.returns_net, 0),
         coalesce(r.returns_gross, 0) - coalesce(r.returns_net, 0),
         case when sc.costs then coalesce(s.cogs, 0) end,
         case when sc.costs then coalesce(r.returns_cogs, 0) end,
         case when sc.financial then coalesce(f.fees, 0) end,
         coalesce(s.no_cost, 0)
  from k
  join sc on sc.branch_id = k.branch_id
  left join s on s.d = k.d and s.branch_id = k.branch_id
  left join r on r.d = k.d and r.branch_id = k.branch_id
  left join f on f.d = k.d and f.branch_id = k.branch_id
  order by 1, 2
$$;

-- Every recorded payment (sales, refunds, void refunds) on its own business date. Takings and cash are
-- financial reports: only branches where the caller has reports.financial.
create function public.report_payments(p_branch_ids uuid[], p_from date, p_to date)
returns table (business_date date, branch_id uuid, method_code text, method_name text, received numeric, refunded numeric, fees numeric)
language sql stable security definer set search_path = ''
as $$
  with sc as (select * from app.report_scope(p_branch_ids, p_from, p_to)),
  win as (select p_from::timestamp at time zone 'Asia/Dubai' as lo, (p_to + 1)::timestamp at time zone 'Asia/Dubai' as hi)
  select (p.created_at at time zone 'Asia/Dubai')::date, sa.branch_id, m.code, m.name,
         coalesce(sum(p.amount) filter (where p.kind = 'SALE'), 0),
         coalesce(sum(p.amount) filter (where p.kind = 'REFUND'), 0),
         coalesce(sum(p.fee_amount), 0)
  from public.payments p
  join public.sales sa on sa.id = p.sale_id
  join sc on sc.branch_id = sa.branch_id
  cross join win
  join public.payment_methods m on m.id = p.method_id
  where sc.financial and p.created_at >= win.lo and p.created_at < win.hi
  group by 1, 2, 3, 4
  order by 1, 2, 3
$$;

-- Units and net sales per SKU, net of returns in the period.
create function public.report_products(p_branch_ids uuid[], p_from date, p_to date)
returns table (variant_id uuid, sku text, brand text, model text, units int, net_sales numeric)
language sql stable security definer set search_path = ''
as $$
  with sc as (select * from app.report_scope(p_branch_ids, p_from, p_to)),
  win as (select p_from::timestamp at time zone 'Asia/Dubai' as lo, (p_to + 1)::timestamp at time zone 'Asia/Dubai' as hi),
  x as (
    select i.variant_id, i.quantity as q, i.net_amount as n
    from public.sales sa join sc on sc.branch_id = sa.branch_id cross join win
    join public.sale_items i on i.sale_id = sa.id
    where sa.status = 'COMPLETED' and sa.created_at >= win.lo and sa.created_at < win.hi
    union all
    select i.variant_id, -ri.quantity, -ri.net_amount
    from public.sale_returns rt join sc on sc.branch_id = rt.branch_id cross join win
    join public.sale_return_items ri on ri.return_id = rt.id
    join public.sale_items i on i.id = ri.sale_item_id
    where rt.created_at >= win.lo and rt.created_at < win.hi)
  select v.id, v.sku, b.name, m.name, sum(x.q)::int, sum(x.n)
  from x
  join public.product_variants v on v.id = x.variant_id
  join public.product_models m on m.id = v.model_id
  join public.brands b on b.id = m.brand_id
  group by v.id, v.sku, b.name, m.name
  order by 6 desc, 2
$$;

-- Sales each person rang up in the period (voided excluded; later returns are not deducted).
create function public.report_staff(p_branch_ids uuid[], p_from date, p_to date)
returns table (branch_id uuid, cashier_id uuid, full_name text, sales_count int, units int, net_sales numeric, discounts numeric)
language sql stable security definer set search_path = ''
as $$
  with sc as (select * from app.report_scope(p_branch_ids, p_from, p_to)),
  win as (select p_from::timestamp at time zone 'Asia/Dubai' as lo, (p_to + 1)::timestamp at time zone 'Asia/Dubai' as hi)
  select sa.branch_id, sa.cashier_id, coalesce(nullif(pr.full_name, ''), pr.email),
         count(distinct sa.id)::int, sum(i.quantity)::int, sum(i.net_amount), sum(i.discount_amount)
  from public.sales sa join sc on sc.branch_id = sa.branch_id cross join win
  join public.sale_items i on i.sale_id = sa.id
  left join public.profiles pr on pr.id = sa.cashier_id
  where sa.status = 'COMPLETED' and sa.created_at >= win.lo and sa.created_at < win.hi
  group by 1, 2, 3
  order by 6 desc
$$;

-- Current stock per branch and SKU, with value at cost, last sale and the date aging counts from.
create function public.report_stock(p_branch_ids uuid[])
returns table (branch_id uuid, variant_id uuid, sku text, brand text, model text, tracking_method text,
               on_hand int, reserved int, quarantined int, in_transit_out int, available int,
               stock_value numeric, last_sold_at timestamptz, aging_since timestamptz)
language sql stable security definer set search_path = ''
as $$
  with sc as (select * from app.report_scope(p_branch_ids, null, null)),
  sold as (
    select sa.branch_id, i.variant_id, max(sa.created_at) as at
    from public.sales sa join sc on sc.branch_id = sa.branch_id join public.sale_items i on i.sale_id = sa.id
    where sa.status = 'COMPLETED' group by 1, 2),
  dev as (
    select du.branch_id, du.variant_id, sum(dc.acquisition_cost) as value,
           min(du.created_at) filter (where du.status = 'IN_STOCK') as oldest
    from public.device_units du join sc on sc.branch_id = du.branch_id
    left join public.device_unit_costs dc on dc.device_unit_id = du.id
    where du.status in ('IN_STOCK', 'QUARANTINE', 'RESERVED') group by 1, 2),
  arrived as (
    select mv.branch_id, mv.variant_id, max(mv.created_at) as at
    from public.inventory_movements mv join sc on sc.branch_id = mv.branch_id
    where mv.movement_type in ('RECEIPT', 'OPENING', 'TRANSFER_IN') group by 1, 2)
  select bi.branch_id, v.id, v.sku, b.name, m.name, v.tracking_method::text,
         bi.on_hand, bi.reserved, bi.quarantined, bi.in_transit_out, bi.on_hand - bi.reserved - bi.quarantined,
         case when sc.costs then
           case when v.tracking_method = 'SERIALIZED' then coalesce(dev.value, 0) else round(bi.on_hand * coalesce(ic.avg_unit_cost, 0), 2) end
         end,
         sold.at,
         case when v.tracking_method = 'SERIALIZED' then dev.oldest else arrived.at end
  from public.branch_inventory bi
  join sc on sc.branch_id = bi.branch_id
  join public.product_variants v on v.id = bi.variant_id
  join public.product_models m on m.id = v.model_id
  join public.brands b on b.id = m.brand_id
  left join public.inventory_costs ic on ic.branch_inventory_id = bi.id
  left join sold on sold.branch_id = bi.branch_id and sold.variant_id = bi.variant_id
  left join dev on dev.branch_id = bi.branch_id and dev.variant_id = bi.variant_id
  left join arrived on arrived.branch_id = bi.branch_id and arrived.variant_id = bi.variant_id
  order by bi.branch_id, v.sku
$$;

-- Balances that disagree with the ledger (should always be empty).
create function public.report_stock_integrity(p_branch_ids uuid[])
returns table (branch_id uuid, variant_id uuid, on_hand int, ledger_sum bigint)
language sql stable security definer set search_path = ''
as $$
  select r.branch_id, r.variant_id, r.on_hand, r.ledger_sum
  from app.inventory_reconciliation_issues() r
  where r.branch_id = any (app.report_branches(p_branch_ids, null, null))
$$;

grant execute on function
  public.report_sales_daily(uuid[], date, date),
  public.report_payments(uuid[], date, date),
  public.report_products(uuid[], date, date),
  public.report_staff(uuid[], date, date),
  public.report_stock(uuid[]),
  public.report_stock_integrity(uuid[])
to authenticated;
