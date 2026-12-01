import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminQuery, pool, withUser } from "./client";

const org = randomUUID();
let owner = "";

beforeAll(async () => {
  await adminQuery("insert into public.organizations (id, name) values ($1, 'Limit Race Co')", [org]);
  await adminQuery("insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values ($1, 'GROWTH', '2099-12-31')", [org]);
  await adminQuery("select app.create_default_roles($1)", [org]);
  await adminQuery("insert into public.branches (organization_id, code, name) select $1, 'R' || g, 'Branch ' || g from generate_series(1, 4) g", [org]);
  const { rows } = await adminQuery<{ id: string }>("select tests.create_user($1, $2) as id", [`owner-${randomUUID()}@limit.test`, org]);
  owner = rows[0].id;
  await adminQuery("update public.profiles set role_id = (select id from public.roles where organization_id = $1 and is_owner_role) where id = $2", [org, owner]);
});

afterAll(async () => {
  await pool.end();
});

describe("plan limits under concurrency", () => {
  it("never lets two branches past a 5-branch limit at the same time", async () => {
    const add = (code: string) =>
      withUser(owner, async (c) => {
        await c.query("select public.create_branch($1, $2)", [code, code]);
        await c.query("select pg_sleep(0.5)"); // hold the transaction open so both overlap
      });

    const results = await Promise.allSettled([add("R5"), add("R6")]);

    const { rows } = await adminQuery<{ n: number }>("select count(*)::int as n from public.branches where organization_id = $1 and is_active", [org]);
    expect(rows[0].n).toBe(5);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});
