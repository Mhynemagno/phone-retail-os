import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminQuery, pool, withUser } from "./client";

// Committed fixture in its own random company so it never collides with pgTAP fixtures.
const org = randomUUID();
const branch = randomUUID();
const variant = randomUUID();
let clerk1 = "";
let clerk2 = "";

async function createClerk(): Promise<string> {
  const email = `clerk-${randomUUID()}@race.test`;
  const { rows } = await adminQuery<{ id: string }>("select tests.create_user($1, $2) as id", [email, org]);
  const id = rows[0].id;
  await adminQuery(
    `update public.profiles set role_id = (select id from public.roles where organization_id = $1 and name = 'Stock Clerk') where id = $2`,
    [org, id],
  );
  await adminQuery(`insert into public.staff_branches (organization_id, user_id, branch_id) values ($1, $2, $3)`, [org, id, branch]);
  return id;
}

beforeAll(async () => {
  await adminQuery("insert into public.organizations (id, name) values ($1, 'Race Co')", [org]);
  await adminQuery("insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values ($1, 'BUSINESS', '2099-12-31')", [org]);
  await adminQuery("insert into public.branches (id, organization_id, code, name) values ($1, $2, 'RACE', 'Race branch')", [branch, org]);
  await adminQuery("select app.create_default_roles($1)", [org]);
  const brand = randomUUID();
  const model = randomUUID();
  await adminQuery("insert into public.brands (id, organization_id, name) values ($1, $2, 'Xiaomi')", [brand, org]);
  await adminQuery("insert into public.product_models (id, organization_id, brand_id, name) values ($1, $2, $3, 'Redmi')", [model, org, brand]);
  await adminQuery(
    "insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price) values ($1, $2, $3, 'LAST-ONE', 'QUANTITY', 100)",
    [variant, org, model],
  );
  clerk1 = await createClerk();
  clerk2 = await createClerk();
  // One unit on hand, with its opening movement.
  await withUser(clerk1, (c) =>
    c.query("select public.adjust_stock($1, $2, 1, 'opening count', $3)", [branch, variant, `open-${randomUUID()}`]),
  );
});

afterAll(async () => {
  await pool.end();
});

describe("adjust_stock under concurrency", () => {
  it("lets exactly one of two simultaneous takers have the last unit", async () => {
    const take = (user: string) =>
      withUser(user, (c) =>
        c.query("select public.adjust_stock($1, $2, -1, 'sold offline', $3)", [branch, variant, `take-${randomUUID()}`]),
      );

    const results = await Promise.allSettled([take(clerk1), take(clerk2)]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as Error).message).toBe("insufficient_stock");

    const { rows } = await adminQuery<{ on_hand: number }>(
      "select on_hand from public.branch_inventory where branch_id = $1 and variant_id = $2",
      [branch, variant],
    );
    expect(rows[0].on_hand).toBe(0);

    const issues = await adminQuery("select * from app.inventory_reconciliation_issues() where branch_id = $1", [branch]);
    expect(issues.rowCount).toBe(0);
  });
});
