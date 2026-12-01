-- 0007: fixes from the Phase 1 review.
--  I1: assign_staff now also refuses roles whose max discount exceeds the caller's (safety rule 2).
--      (Also locks the new role row `for share` so a concurrent save_role can't change its scope mid-assignment.)
--  I2: the last-owner guard locks the company row first, so two owners deactivating each other
--      concurrently can't both succeed and leave the company with no owner.

create or replace function public.assign_staff(p_user_id uuid, p_role_id uuid, p_branch_ids uuid[], p_is_active boolean)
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
    select * into v_new_role from public.roles where id = p_role_id for share;
    -- Rule 2: can only hand out what you have (permissions, scope and discount).
    if not found or v_new_role.organization_id <> v_org
       or not (app.role_permissions_of(p_role_id) <@ v_my_perms)
       or app.scope_rank(v_new_role.branch_scope) > app.scope_rank(v_my_scope)
       or v_new_role.max_discount_pct > app.my_max_discount()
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

create or replace function app.guard_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_active
     and exists (select 1 from public.roles where id = old.role_id and is_owner_role)
     and not (new.is_active and exists (select 1 from public.roles where id = new.role_id and is_owner_role)) then
    -- Serialize owner removals per company; the check below then runs on a fresh snapshot.
    perform 1 from public.organizations where id = new.organization_id for update;
    if not exists (
         select 1 from public.profiles p join public.roles r on r.id = p.role_id
         where p.organization_id = new.organization_id and p.is_active and r.is_owner_role) then
      perform app.raise('last_owner');
    end if;
  end if;
  return new;
end;
$$;
