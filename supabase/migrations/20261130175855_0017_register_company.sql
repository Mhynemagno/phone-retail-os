-- 0017: company sign-up (roadmap D2). The server calls this with the service role once the founder's email is
-- confirmed. It creates the company, its default roles and payment methods, the first branch, and the founder
-- as Owner. Someone who already belongs to a company keeps it: this never joins or takes over a company.
create function public.register_company(p_user_id uuid, p_full_name text, p_company text, p_branch_code text, p_branch_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_email text;
begin
  perform pg_advisory_xact_lock(hashtextextended('register_company:' || coalesce(p_user_id::text, ''), 0));
  select organization_id into v_org from public.profiles where id = p_user_id;
  if found then return v_org; end if;
  -- Only a confirmed email may own a new company (defence in depth: the server also checks before calling).
  select email into v_email from auth.users where id = p_user_id and email_confirmed_at is not null;
  if v_email is null
     or length(trim(coalesce(p_company, ''))) not between 2 and 120
     or length(trim(coalesce(p_full_name, ''))) not between 1 and 120
     or length(trim(coalesce(p_branch_name, ''))) not between 1 and 80
     or coalesce(p_branch_code, '') !~ '^[A-Za-z0-9-]{1,20}$' then
    perform app.raise('invalid_input');
  end if;

  insert into public.organizations (name) values (trim(p_company)) returning id into v_org;
  perform app.create_default_roles(v_org);
  perform app.create_default_payment_methods(v_org);
  insert into public.branches (organization_id, code, name) values (v_org, upper(p_branch_code), trim(p_branch_name));
  insert into public.profiles (id, organization_id, full_name, email, role_id)
  values (p_user_id, v_org, trim(p_full_name), v_email,
          (select id from public.roles where organization_id = v_org and is_owner_role));
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after)
  values (v_org, p_user_id, 'register_company', 'organization', v_org, jsonb_build_object('branch_code', upper(p_branch_code)));
  return v_org;
end;
$$;
revoke execute on function public.register_company(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_company(uuid, text, text, text, text) to service_role;
