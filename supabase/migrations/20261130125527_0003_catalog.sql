-- 0003: product catalog (models, SKUs, identifiers, TACs, branch prices).
-- Readable by everyone in the company; written by holders of catalog.manage; never deleted (deactivate).

create type public.tracking_method as enum ('SERIALIZED', 'QUANTITY');
create type public.identifier_type as enum ('IMEI', 'SERIAL', 'GTIN', 'MODEL_NUMBER', 'INTERNAL');

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default app.current_org_id() references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index brands_org_name_uq on public.brands (organization_id, lower(name));

create table public.product_models (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default app.current_org_id() references public.organizations (id) on delete cascade,
  brand_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 120),
  release_year int check (release_year between 2000 and 2100),
  specs jsonb not null default '{}' check (jsonb_typeof(specs) = 'object'),
  spec_source text,
  spec_verified_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, brand_id) references public.brands (organization_id, id)
);
create unique index product_models_org_brand_name_uq on public.product_models (organization_id, brand_id, lower(name));

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default app.current_org_id() references public.organizations (id) on delete cascade,
  model_id uuid not null,
  sku text not null check (sku ~ '^\S{1,64}$'),
  ram_gb int check (ram_gb > 0),
  storage_gb int check (storage_gb > 0),
  color text,
  region text,
  condition text not null default 'NEW' check (condition in ('NEW', 'OPEN_BOX', 'REFURBISHED', 'USED')),
  tracking_method public.tracking_method not null,
  default_price numeric(12,2) not null check (default_price >= 0),
  spec_overrides jsonb not null default '{}' check (jsonb_typeof(spec_overrides) = 'object'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, sku),
  unique (organization_id, id),
  foreign key (organization_id, model_id) references public.product_models (organization_id, id)
);
create index product_variants_model_idx on public.product_variants (model_id);

create table public.product_identifiers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default app.current_org_id() references public.organizations (id) on delete cascade,
  model_id uuid,
  variant_id uuid,
  type public.identifier_type not null,
  value text not null check (length(value) between 1 and 64),
  created_at timestamptz not null default now(),
  check (model_id is not null or variant_id is not null),
  unique (organization_id, type, value),
  foreign key (organization_id, model_id) references public.product_models (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

create table public.device_tacs (
  organization_id uuid not null default app.current_org_id() references public.organizations (id) on delete cascade,
  tac text not null check (tac ~ '^\d{8}$'),
  model_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, tac),
  foreign key (organization_id, model_id) references public.product_models (organization_id, id)
);

create table public.branch_prices (
  organization_id uuid not null default app.current_org_id() references public.organizations (id) on delete cascade,
  branch_id uuid not null,
  variant_id uuid not null,
  price numeric(12,2) not null check (price >= 0),
  updated_at timestamptz not null default now(),
  primary key (branch_id, variant_id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

-- RLS -----------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['brands','product_models','product_variants','product_identifiers','device_tacs','branch_prices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format($p$create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_org_id()))$p$, t || '_select', t);
  end loop;
  foreach t in array array['brands','product_models','product_variants','product_identifiers','device_tacs'] loop
    execute format($p$create policy %I on public.%I for insert to authenticated
                      with check (organization_id = (select app.current_org_id())
                                  and (select app.has_permission_anywhere('catalog.manage')))$p$, t || '_insert', t);
    execute format($p$create policy %I on public.%I for update to authenticated
                      using (organization_id = (select app.current_org_id())
                             and (select app.has_permission_anywhere('catalog.manage')))
                      with check (organization_id = (select app.current_org_id()))$p$, t || '_update', t);
  end loop;
end;
$$;

-- Branch prices: catalog.manage in that specific branch.
create policy branch_prices_insert on public.branch_prices for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and app.has_permission(branch_id, 'catalog.manage'));
create policy branch_prices_update on public.branch_prices for update to authenticated
  using (organization_id = (select app.current_org_id()) and app.has_permission(branch_id, 'catalog.manage'))
  with check (organization_id = (select app.current_org_id()) and app.has_permission(branch_id, 'catalog.manage'));
