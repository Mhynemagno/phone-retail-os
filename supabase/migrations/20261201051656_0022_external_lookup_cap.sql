-- 0022: outside IMEI model lookups (plan 2026-12-01-imei-lookup). Providers' terms forbid storing their results, so
-- only a per-company daily count is kept, to cap cost. The server asks for one allowance before each outside call.

create table public.external_lookup_usage (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (organization_id, day)
);
alter table public.external_lookup_usage enable row level security; -- no policies: not readable from the app

create function public.take_external_lookup()
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_count int;
begin
  if v_org is null or not app.has_permission_anywhere('inventory.receive') then perform app.raise('forbidden'); end if;
  insert into public.external_lookup_usage as u (organization_id, day, count)
  values (v_org, (now() at time zone 'Asia/Dubai')::date, 1)
  on conflict (organization_id, day) do update set count = u.count + 1 where u.count < 50
  returning count into v_count;
  return v_count is not null; -- null: the update was skipped because today's 50 are used
end;
$$;
grant execute on function public.take_external_lookup() to authenticated;
