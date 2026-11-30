-- 0009: local-first identifier lookup and mapping (blueprint §4). No external providers yet.
-- Input is normalized by normalizeScan() in the app; IMEI/GTIN rules mirror src/domains/lookup/identifiers.ts.

create function app.variants_of_model(p_model_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(id order by sku), '[]'::jsonb)
  from public.product_variants where model_id = p_model_id and is_active
$$;

-- A model match with a single active variant resolves straight to that variant.
create function app.model_match(p_model_id uuid, p_via text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when jsonb_array_length(app.variants_of_model(p_model_id)) = 1
    then jsonb_build_object('match', 'variant', 'variant_id', app.variants_of_model(p_model_id) ->> 0, 'via', p_via)
    else jsonb_build_object('match', 'model', 'model_id', p_model_id, 'variant_ids', app.variants_of_model(p_model_id), 'via', p_via)
  end
$$;

create function public.lookup_identifier(p_value text)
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
      'branch_id', case when app.has_permission(v_device.branch_id, 'inventory.view') then v_device.branch_id end,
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

-- Save a local mapping chosen by a person (TAC -> model; GTIN / model number / internal code -> variant or model).
create function public.map_identifier(p_kind text, p_value text, p_variant_id uuid, p_model_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_value text := trim(coalesce(p_value, ''));
  v_model uuid := p_model_id;
begin
  if v_org is null or not (app.has_permission_anywhere('inventory.receive') or app.has_permission_anywhere('catalog.manage')) then
    perform app.raise('forbidden');
  end if;
  if p_kind is null or p_kind not in ('TAC', 'GTIN', 'MODEL_NUMBER', 'INTERNAL') or v_value = '' or length(v_value) > 64
     or (p_variant_id is null and p_model_id is null) or (p_variant_id is not null and p_model_id is not null) then
    perform app.raise('invalid_input');
  end if;
  if p_variant_id is not null then
    select model_id into v_model from public.product_variants where id = p_variant_id and organization_id = v_org;
  else
    select id into v_model from public.product_models where id = p_model_id and organization_id = v_org;
  end if;
  if v_model is null then perform app.raise('forbidden'); end if;

  if p_kind = 'TAC' then
    if app.imei_valid(v_value) then v_value := left(v_value, 8); end if;
    if v_value !~ '^\d{8}$' then perform app.raise('invalid_identifier'); end if;
    insert into public.device_tacs (organization_id, tac, model_id) values (v_org, v_value, v_model);
  else
    if p_kind = 'GTIN' and v_value !~ '^(\d{8}|\d{12,14})$' then perform app.raise('invalid_identifier'); end if;
    insert into public.product_identifiers (organization_id, variant_id, model_id, type, value)
    values (v_org, p_variant_id, case when p_variant_id is null then v_model end,
            p_kind::public.identifier_type, case when p_kind = 'GTIN' then v_value else upper(v_value) end);
  end if;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, auth.uid(), 'map_identifier', coalesce(case when p_variant_id is not null then 'variant' end, 'model'),
          coalesce(p_variant_id, v_model), jsonb_build_object('kind', p_kind, 'value', v_value));
exception
  when unique_violation then
    perform app.raise('duplicate_identifier');
end;
$$;

grant execute on function public.lookup_identifier(text), public.map_identifier(text, text, uuid, uuid) to authenticated;
