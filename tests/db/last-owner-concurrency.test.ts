import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminQuery, pool, withUser } from "./client";

const org = randomUUID();
let ownerP = "";
let ownerQ = "";
let ownerRole = "";

async function createOwner(): Promise<string> {
  const { rows } = await adminQuery<{ id: string }>("select tests.create_user($1, $2) as id", [`owner-${randomUUID()}@lock.test`, org]);
  await adminQuery("update public.profiles set role_id = $1 where id = $2", [ownerRole, rows[0].id]);
  return rows[0].id;
}

beforeAll(async () => {
  await adminQuery("insert into public.organizations (id, name) values ($1, 'Lockout Co')", [org]);
  await adminQuery("insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values ($1, 'BUSINESS', '2099-12-31')", [org]);
  await adminQuery("select app.create_default_roles($1)", [org]);
  const { rows } = await adminQuery<{ id: string }>("select id from public.roles where organization_id = $1 and is_owner_role", [org]);
  ownerRole = rows[0].id;
  ownerP = await createOwner();
  ownerQ = await createOwner();
});

afterAll(async () => {
  await pool.end();
});

describe("last owner guard under concurrency", () => {
  it("never lets two owners deactivate each other at the same time", async () => {
    const deactivate = (actor: string, target: string) =>
      withUser(actor, async (c) => {
        await c.query("select public.assign_staff($1, $2, '{}'::uuid[], false)", [target, ownerRole]);
        await c.query("select pg_sleep(0.5)"); // hold the transaction open so both overlap
      });

    const results = await Promise.allSettled([deactivate(ownerP, ownerQ), deactivate(ownerQ, ownerP)]);

    const { rows } = await adminQuery<{ n: number }>(
      "select count(*)::int as n from public.profiles where organization_id = $1 and is_active and role_id = $2",
      [org, ownerRole],
    );
    expect(rows[0].n).toBe(1);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});
