# Runbook

## Local development

Requirements: Node 24, Docker Desktop running.

```bash
npm install
npm run db:start        # local Supabase (API :54321, DB :54322, Studio :54323, mail :54324)
npm run db:reset        # re-apply migrations + seeds (test helpers and fictional demo data)
npm run dev             # app on http://localhost:3000
```

`.env.local` points the app at the **cloud dev** project. To run the app against the local stack instead, copy the
values from `npx supabase status` (`API_URL`, `PUBLISHABLE_KEY`, `SECRET_KEY`).

Demo logins (local only, password in `tests/e2e/demo.ts`): `owner@demo.test`, `area.dubai@demo.test`,
`manager.deira@demo.test`, `sales.deira@demo.test`, `clerk.barsha@demo.test`, `sales.sharjah@demo.test`,
`new.hire@demo.test` (unassigned), and a second company: `owner@second.test`, `sales@second.test`.

Invite emails sent locally land in Mailpit at http://127.0.0.1:54324.

After changing auth settings in `supabase/config.jsonc`, restart the stack (`npx supabase stop && npx supabase start`);
`db reset` does not reload auth config.

## Tests

| Command | What it covers |
|---|---|
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database tests (pgTAP): constraints, RLS per role, RPCs |
| `npm run test:int` | Concurrency/integration tests against the local DB |
| `npm run test:e2e` | Browser tests (Playwright) against the local stack; resets the local DB |

## Environments

| | Dev | Production |
|---|---|---|
| Git branch | `dev` | `main` |
| Supabase project | `phone-retail-os-dev` (`flpgjmqaafmfntixvmcr`) | `phone-retail-os-prod` (`wowauwwobpqrrsqjjroh`) |
| Vercel | Preview + Development | Production |
| GitHub environment | `dev` | `production` (requires approval) |

Secrets: each GitHub environment holds `SUPABASE_DB_URL` (session-pooler connection string). Vercel holds
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (Sensitive) per environment.

## Database migrations

1. `npx supabase migration new <name> </dev/null` (the command reads stdin, so give it `/dev/null`).
2. Write SQL, add pgTAP tests, `npm run db:reset && npm run test:db`.
3. `npm run db:types` and commit `src/types/database.ts` (CI fails if it's stale).
4. Push to `dev`: the **Deploy database** workflow runs the DB tests on a fresh local stack, then applies the
   migration to the dev project.
5. Merge `dev` → `main`: the workflow waits for approval in the `production` environment, then applies it to prod.

Never run `supabase db push` against a remote project from a laptop, and never use `--include-seed` remotely.
Recommended: protect `main` on GitHub (require pull requests and the CI checks) so production only receives reviewed code.

**A bad migration reached a remote project:** don't edit or delete the applied migration file. Write a new migration
that fixes or reverts it (roll forward), test it locally, and promote it the same way.

## Remote auth settings (set once per project in the Supabase dashboard)

Local settings live in `supabase/config.jsonc`; remote projects need the equivalent by hand:

- **Authentication → Sign In / Providers:** disable "Allow new users to sign up" (staff join by invite only).
- **Authentication → URL Configuration:** Site URL = the app URL for that environment; add redirect URLs
  `https://<app-domain>/**` (and `https://*-mhynemagno1.vercel.app/**` for dev previews).
- **Authentication → Emails → Invite user:** use the body of `supabase/templates/invite.html`. App invites link to
  `/auth/confirm`; dashboard invites (no redirect URL) link to the Site URL root, which the app forwards to
  `/auth/confirm`.
- **Authentication → SMTP:** configure a real sender (e.g. Resend) before inviting real staff; the built-in sender is
  limited to a few emails per hour.

## Bootstrapping a company's first Owner (until `/signup` exists in Phase 6)

In the Supabase SQL editor of the target project:

```sql
-- 1. Company, branches and default roles
with org as (insert into public.organizations (name) values ('<Company name>') returning id)
insert into public.branches (organization_id, code, name)
select id, b.code, b.name from org, (values ('DXB-01', '<Branch name>')) as b(code, name);

select app.create_default_roles(id) from public.organizations where name = '<Company name>';
```

2. Authentication → Users → **Invite user** with the owner's email.
3. Link them to the company and make them Owner:

```sql
update auth.users
   set raw_app_meta_data = raw_app_meta_data
       || jsonb_build_object('organization_id', (select id from public.organizations where name = '<Company name>'))
 where email = '<owner email>';

update public.profiles p
   set role_id = r.id
  from public.roles r
 where p.email = '<owner email>' and r.organization_id = p.organization_id and r.is_owner_role;
```

From then on the owner manages branches' staff and roles in the app (**Settings → Staff / Roles**).
