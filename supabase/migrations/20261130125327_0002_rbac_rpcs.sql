-- 0002: role and staff management RPCs with the safety rules from
-- docs/IMPLEMENTATION_ROADMAP.md "Roles and permissions" (rules 1–7).
-- These are the ONLY write paths for roles, role_permissions, profiles.role_id/is_active and staff_branches.

create function app.raise(p_code text)
returns void
language plpgsql
as $$
begin
  raise exception using errcode = 'P0001', message = p_code;
end;
$$;

create function app.scope_rank(p_scope public.branch_scope)
returns int
language sql immutable
as $$ select case p_scope when 'SINGLE' then 1 when 'MULTIPLE' then 2 when 'ALL' then 3 end $$;

-- Rule 6: one-branch roles have exactly 1 branch, several-branch roles >= 1, all-branch roles none.
create function app.branch_count_fits(p_scope public.branch_scope, p_count int)
returns boolean
language sql immutable
as $$ select case p_scope when 'SINGLE' then p_count = 1 when 'MULTIPLE' then p_count >= 1 when 'ALL' then p_count = 0 end $$;

create function app.role_permissions_of(p_role_id uuid)
returns text[]
language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(permission_key order by permission_key), '{}') from public.role_permissions where role_id = p_role_id $$;

create function app.my_max_discount()
returns numeric
language sql stable security definer set search_path = ''
as $$
  select r.max_discount_pct from public.profiles p join public.roles r on r.id = p.role_id
  where p.id = auth.uid() and p.is_active
$$;

-- save_role -------------------------------------------------------------------------------
create function public.save_role(
  p_role_id uuid,
  p_name text,
  p_description text,
  p_branch_scope public.branch_scope,
  p_max_discount_pct numeric,
  p_permissions text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_my_perms text[] := app.my_permissions();
  v_role public.roles;
  v_perms text[];
  v_before jsonb;
  v_after jsonb;
begin
  if v_org is null or not ('roles.manage' = any (v_my_perms)) then perform app.raise('forbidden'); end if;

  select coalesce(array_agg(distinct x order by x), '{}') into v_perms from unnest(coalesce(p_permissions, '{}')) x;
  if p_name is null or length(trim(p_name)) not between 1 and 50
     or length(coalesce(p_description, '')) > 200
     or p_branch_scope is null
     or p_max_discount_pct is null or p_max_discount_pct not between 0 and 100
     or exists (select 1 from unnest(v_perms) k where k not in (select key from public.permissions)) then
    perform app.raise('invalid_input');
  end if;

  -- Rule 2: no privilege escalation.
  if not (v_perms <@ v_my_perms)
     or app.scope_rank(p_branch_scope) > app.scope_rank(app.my_scope())
     or p_max_discount_pct > app.my_max_discount() then
    perform app.raise('forbidden');
  end if;

  if p_role_id is not null then
    select * into v_role from public.roles where id = p_role_id for update;
    -- Rule 1 (owner role locked) and rule 4 (can't edit a role above you).
    if not found or v_role.organization_id <> v_org or v_role.is_owner_role
       or not (app.role_permissions_of(p_role_id) <@ v_my_perms)
       or app.scope_rank(v_role.branch_scope) > app.scope_rank(app.my_scope()) then
      perform app.raise('forbidden');
    end if;
    -- Rule 6 for existing holders when the scope changes.
    if p_branch_scope <> v_role.branch_scope and exists (
         select 1 from public.profiles p
         where p.role_id = p_role_id
           and not app.branch_count_fits(p_branch_scope,
                 (select count(*)::int from public.staff_branches sb where sb.user_id = p.id))) then
      perform app.raise('invalid_input');
    end if;

    v_before := jsonb_build_object('name', v_role.name, 'description', v_role.description,
      'branch_scope', v_role.branch_scope, 'max_discount_pct', v_role.max_discount_pct,
      'permissions', app.role_permissions_of(p_role_id));

    update public.roles
       set name = trim(p_name), description = coalesce(p_description, ''), branch_scope = p_branch_scope,
           max_discount_pct = p_max_discount_pct, updated_at = now()
     where id = p_role_id;
    delete from public.role_permissions where role_id = p_role_id;
  else
    insert into public.roles (organization_id, name, description, branch_scope, max_discount_pct)
    values (v_org, trim(p_name), coalesce(p_description, ''), p_branch_scope, p_max_discount_pct)
    returning id into p_role_id;
  end if;

  insert into public.role_permissions (organization_id, role_id, permission_key)
  select v_org, p_role_id, unnest(v_perms);

  v_after := jsonb_build_object('name', trim(p_name), 'description', coalesce(p_description, ''),
    'branch_scope', p_branch_scope, 'max_discount_pct', p_max_discount_pct, 'permissions', v_perms);
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
  values (v_org, auth.uid(), 'save_role', 'role', p_role_id, v_before, v_after);

  return p_role_id;
exception
  when unique_violation then
    perform app.raise('invalid_input');  -- duplicate role name in this company
end;
$$;

-- delete_role -----------------------------------------------------------------------------
create function public.delete_role(p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_role public.roles;
begin
  if v_org is null or not app.has_permission_anywhere('roles.manage') then perform app.raise('forbidden'); end if;

  select * into v_role from public.roles where id = p_role_id for update;
  if not found or v_role.organization_id <> v_org or v_role.is_owner_role
     or not (app.role_permissions_of(p_role_id) <@ app.my_permissions()) then
    perform app.raise('forbidden');
  end if;
  if exists (select 1 from public.profiles where role_id = p_role_id) then perform app.raise('role_in_use'); end if;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before)
  values (v_org, auth.uid(), 'delete_role', 'role', p_role_id,
          jsonb_build_object('name', v_role.name, 'branch_scope', v_role.branch_scope,
                             'max_discount_pct', v_role.max_discount_pct, 'permissions', app.role_permissions_of(p_role_id)));
  delete from public.roles where id = p_role_id;
end;
$$;

-- assign_staff ----------------------------------------------------------------------------
create function public.assign_staff(p_user_id uuid, p_role_id uuid, p_branch_ids uuid[], p_is_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_my_perms text[] := app.my_permissions();
  v_my_scope public.branch_scope := app.my_scope();
  v_my_branches uuid[] := app.my_branch_ids();
  v_target public.profiles;
  v_current_role public.roles;
  v_new_role public.roles;
  v_branches uuid[];
  v_before jsonb;
begin
  if v_org is null or not ('staff.manage' = any (v_my_perms)) then perform app.raise('forbidden'); end if;
  -- Rule 5: nobody edits themselves.
  if p_user_id is null or p_user_id = auth.uid() then perform app.raise('forbidden'); end if;

  select * into v_target from public.profiles where id = p_user_id for update;
  if not found or v_target.organization_id <> v_org then perform app.raise('forbidden'); end if;

  -- Rule 4: the target's current role must be within the caller's reach.
  if v_target.role_id is not null then
    select * into v_current_role from public.roles where id = v_target.role_id;
    if not (app.role_permissions_of(v_current_role.id) <@ v_my_perms)
       or app.scope_rank(v_current_role.branch_scope) > app.scope_rank(v_my_scope)
       or (v_current_role.is_owner_role and not app.is_owner()) then
      perform app.raise('forbidden');
    end if;
  end if;
  -- Rule 3: a branch-limited caller can't touch someone who works in branches outside theirs.
  if v_my_scope <> 'ALL' and exists (
       select 1 from public.staff_branches sb where sb.user_id = p_user_id and not (sb.branch_id = any (v_my_branches))) then
    perform app.raise('forbidden');
  end if;

  select coalesce(array_agg(distinct b), '{}') into v_branches from unnest(coalesce(p_branch_ids, '{}')) b;
  if p_is_active is null then perform app.raise('invalid_input'); end if;

  if p_role_id is not null then
    select * into v_new_role from public.roles where id = p_role_id;
    -- Rule 2: can only hand out what you have.
    if not found or v_new_role.organization_id <> v_org
       or not (app.role_permissions_of(p_role_id) <@ v_my_perms)
       or app.scope_rank(v_new_role.branch_scope) > app.scope_rank(v_my_scope)
       or (v_new_role.is_owner_role and not app.is_owner()) then
      perform app.raise('forbidden');
    end if;
    if not app.branch_count_fits(v_new_role.branch_scope, cardinality(v_branches)) then perform app.raise('invalid_input'); end if;
  elsif cardinality(v_branches) > 0 then
    perform app.raise('invalid_input');  -- unassigning: no branches
  end if;
  -- Rule 3: only branches the caller has.
  if not (v_branches <@ v_my_branches) then perform app.raise('forbidden'); end if;

  v_before := jsonb_build_object('role_id', v_target.role_id, 'is_active', v_target.is_active,
    'branch_ids', (select coalesce(array_agg(branch_id order by branch_id), '{}') from public.staff_branches where user_id = p_user_id));

  update public.profiles set role_id = p_role_id, is_active = p_is_active where id = p_user_id;
  delete from public.staff_branches where user_id = p_user_id;
  insert into public.staff_branches (organization_id, user_id, branch_id)
  select v_org, p_user_id, unnest(v_branches);

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before, after)
  values (v_org, auth.uid(), 'assign_staff', 'profile', p_user_id, v_before,
          jsonb_build_object('role_id', p_role_id, 'is_active', p_is_active,
                             'branch_ids', (select coalesce(array_agg(b order by b), '{}') from unnest(v_branches) b)));
end;
$$;

grant execute on function public.save_role(uuid, text, text, public.branch_scope, numeric, text[]) to authenticated;
grant execute on function public.delete_role(uuid) to authenticated;
grant execute on function public.assign_staff(uuid, uuid, uuid[], boolean) to authenticated;
grant execute on function app.raise(text), app.scope_rank(public.branch_scope),
  app.branch_count_fits(public.branch_scope, int), app.role_permissions_of(uuid), app.my_max_discount() to authenticated;

-- Rule 1 backstop: a company never loses its last active owner, even via direct SQL.
create function app.guard_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_active
     and exists (select 1 from public.roles where id = old.role_id and is_owner_role)
     and not (new.is_active and exists (select 1 from public.roles where id = new.role_id and is_owner_role))
     and not exists (
       select 1 from public.profiles p join public.roles r on r.id = p.role_id
       where p.organization_id = new.organization_id and p.is_active and r.is_owner_role) then
    perform app.raise('last_owner');
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_last_owner() from public, anon, authenticated;

create trigger guard_last_owner
after update of role_id, is_active on public.profiles
for each row execute function app.guard_last_owner();
