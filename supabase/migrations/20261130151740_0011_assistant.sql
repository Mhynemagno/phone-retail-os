-- 0011: Smart Sales Assistant hard filters (blueprint §6 step 1). Ranking happens in the app (deterministic TS).
-- Only phones actually available in the branch, at the branch's selling price, with verified specs.

create function public.assistant_candidates(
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
           bi.on_hand - bi.reserved as available,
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
      and bi.on_hand - bi.reserved > 0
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
grant execute on function public.assistant_candidates(uuid, numeric, uuid[], int, int, boolean, boolean) to authenticated;
