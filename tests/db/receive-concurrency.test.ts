import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeImei } from "../support/imei";
import { adminQuery, pool, withUser } from "./client";

const org = randomUUID();
const branch = randomUUID();
const variant = randomUUID();
let clerk = "";

beforeAll(async () => {
  await adminQuery("insert into public.organizations (id, name) values ($1, 'Receive Race Co')", [org]);
  await adminQuery("insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values ($1, 'BUSINESS', '2099-12-31')", [org]);
  await adminQuery("insert into public.branches (id, organization_id, code, name) values ($1, $2, 'RCV', 'Receive branch')", [branch, org]);
  await adminQuery("select app.create_default_roles($1)", [org]);
  const brand = randomUUID();
  const model = randomUUID();
  await adminQuery("insert into public.brands (id, organization_id, name) values ($1, $2, 'Samsung')", [brand, org]);
  await adminQuery("insert into public.product_models (id, organization_id, brand_id, name) values ($1, $2, $3, 'Galaxy')", [model, org, brand]);
  await adminQuery(
    "insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price) values ($1, $2, $3, 'SER-RACE', 'SERIALIZED', 100)",
    [variant, org, model],
  );
  const { rows } = await adminQuery<{ id: string }>("select tests.create_user($1, $2) as id", [`clerk-${randomUUID()}@race.test`, org]);
  clerk = rows[0].id;
  await adminQuery(
    "update public.profiles set role_id = (select id from public.roles where organization_id = $1 and name = 'Stock Clerk') where id = $2",
    [org, clerk],
  );
  await adminQuery("insert into public.staff_branches (organization_id, user_id, branch_id) values ($1, $2, $3)", [org, clerk, branch]);
});

afterAll(async () => {
  await pool.end();
});

describe("commit_receipt under concurrency", () => {
  it("lets only one of two receipts holding the same IMEI commit", async () => {
    const imei = makeImei("35099999", String(Math.floor(Math.random() * 1e6)).padStart(6, "0"));
    const draft = () =>
      withUser(clerk, async (c) => {
        const r = await c.query<{ id: string }>("select public.create_receipt($1, null, null) as id", [branch]);
        await c.query("select public.add_receipt_item($1, $2, array[$3], 500)", [r.rows[0].id, variant, imei]);
        return r.rows[0].id;
      });
    const [a, b] = [await draft(), await draft()];

    const commit = (receipt: string) =>
      withUser(clerk, (c) => c.query("select public.commit_receipt($1, $2)", [receipt, `key-${randomUUID()}`]));
    const results = await Promise.allSettled([commit(a), commit(b)]);

    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as Error).message).toBe("duplicate_identifier");

    const { rows } = await adminQuery<{ n: number }>("select count(*)::int as n from public.device_identifiers where value = $1", [imei]);
    expect(rows[0].n).toBe(1);
  });
});
