-- 0021: typing a product's SKU at Receive or the POS finds it (found on dev walkthrough, 2026-12-01).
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

  -- 4) The product's own SKU, as staff type it (exact case first; archived products are not offered).
  select id into v_model from public.product_variants
  where organization_id = v_org and is_active and upper(sku) = upper(v_value)
  order by (sku = v_value) desc
  limit 1;
  if found then return jsonb_build_object('match', 'variant', 'variant_id', v_model, 'via', 'SKU'); end if;

  return jsonb_build_object('match', 'none', 'kind', case when v_value ~ '^(\d{8}|\d{12,14})$' then 'GTIN' else 'TEXT' end);
end;
$$;

