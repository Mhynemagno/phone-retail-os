-- 0023: the free phone-model list (plan 2026-12-01-free-tac-list). A stored copy of a public, MIT-licensed TAC list
-- (first 8 IMEI digits -> brand and model), shared by every company. Loaded by scripts/load-tac-list.mjs, never by the
-- app; the app only reads it through lookup_tac_model().

create table public.tac_models (
  tac text primary key check (tac ~ '^[0-9]{8}$'),
  brand text not null check (length(brand) between 1 and 60),
  model text not null check (length(model) between 1 and 120)
);
alter table public.tac_models enable row level security; -- no policies
revoke all on public.tac_models from anon, authenticated;

create function public.lookup_tac_model(p_tac text)
returns table (brand text, model text) language plpgsql stable security definer set search_path = ''
as $$
begin
  if app.current_org_id() is null or not app.has_permission_anywhere('inventory.receive') then perform app.raise('forbidden'); end if;
  return query select t.brand, t.model from public.tac_models t where t.tac = p_tac;
end;
$$;
grant execute on function public.lookup_tac_model(text) to authenticated;
