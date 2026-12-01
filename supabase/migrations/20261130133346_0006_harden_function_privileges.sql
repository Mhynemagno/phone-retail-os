-- 0006: close privilege gaps found by the Supabase security advisor on the dev project.
-- Postgres grants EXECUTE on new functions to PUBLIC (which includes anon). A schema-level
-- ALTER DEFAULT PRIVILEGES (0001) can't remove that built-in grant; only a global one can.

alter default privileges for role postgres revoke execute on functions from public;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;

-- Re-assert exactly what signed-in users may call (everything else stays internal).
grant execute on function
  public.adjust_stock(uuid, uuid, int, text, text),
  public.assign_staff(uuid, uuid, uuid[], boolean),
  public.delete_role(uuid),
  public.my_access(),
  public.save_role(uuid, text, text, public.branch_scope, numeric, text[])
to authenticated;

grant execute on function
  app.current_org_id(), app.my_permissions(), app.my_scope(), app.my_branch_ids(),
  app.has_permission(uuid, text), app.has_permission_anywhere(text), app.is_owner(), app.can_see_profile(uuid),
  app.device_branch(uuid), app.inventory_branch(uuid),
  app.raise(text), app.scope_rank(public.branch_scope), app.branch_count_fits(public.branch_scope, int),
  app.role_permissions_of(uuid), app.my_max_discount()
to authenticated;

-- Pin search_path on the helpers that lacked it.
alter function app.raise(text) set search_path = '';
alter function app.scope_rank(public.branch_scope) set search_path = '';
alter function app.branch_count_fits(public.branch_scope, int) set search_path = '';
alter function app.forbid_mutation() set search_path = '';
