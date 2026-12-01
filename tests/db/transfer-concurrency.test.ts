import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminQuery, pool, withUser } from "./client";

const org = randomUUID();
const src = randomUUID();
const dst = randomUUID();
const variant = randomUUID();
let manager = "";
let cashier = "";
let cash = "";

async function staff(role: string, branches: string[]): Promise<string> {
  const { rows } = await adminQuery<{ id: string }>("select tests.create_user($1, $2) as id", [`${role.replace(" ", "")}-${randomUUID()}@race.test`, org]);
  await adminQuery("update public.profiles set role_id = (select id from public.roles where organization_id = $1 and name = $2) where id = $3", [org, role, rows[0].id]);
  for (const b of branches) await adminQuery("insert into public.staff_branches (organization_id, user_id, branch_id) values ($1, $2, $3)", [org, rows[0].id, b]);
  return rows[0].id;
}

beforeAll(async () => {
  await adminQuery("insert into public.organizations (id, name) values ($1, 'Transfer Race Co')", [org]);
  await adminQuery("insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values ($1, 'BUSINESS', '2099-12-31')", [org]);
  await adminQuery("insert into public.branches (id, organization_id, code, name) values ($1, $3, 'SRC', 'Source'), ($2, $3, 'DST', 'Destination')", [src, dst, org]);
  await adminQuery("select app.create_default_roles($1), app.create_default_payment_methods($1)", [org]);
  const brand = randomUUID();
  const model = randomUUID();
  await adminQuery("insert into public.brands (id, organization_id, name) values ($1, $2, 'B')", [brand, org]);
  await adminQuery("insert into public.product_models (id, organization_id, brand_id, name) values ($1, $2, $3, 'M')", [model, org, brand]);
  await adminQuery("insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price) values ($1, $2, $3, 'LAST', 'QUANTITY', 50)", [variant, org, model]);
  await adminQuery("insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand) values ($1, $2, $3, 1)", [org, src, variant]);
  const { rows } = await adminQuery<{ id: string }>("select id from public.payment_methods where organization_id = $1 and code = 'CASH'", [org]);
  cash = rows[0].id;
  manager = await staff("Area Manager", [src, dst]);
  cashier = await staff("Salesperson", [src]);
});

afterAll(async () => {
  await pool.end();
});

describe("transfer approval vs sale of the last unit", () => {
  it("lets exactly one of them have it", async () => {
    const transfer = await withUser(manager, async (c) => {
      const r = await c.query<{ id: string }>("select public.request_transfer($1, $2, $3, null, $4) as id", [
        src,
        dst,
        JSON.stringify([{ variant_id: variant, quantity: 1 }]),
        `tr-${randomUUID()}`,
      ]);
      return r.rows[0].id;
    });
    const approve = withUser(manager, (c) => c.query("select public.approve_transfer($1)", [transfer]));
    const sell = withUser(cashier, (c) =>
      c.query("select public.complete_sale($1, $2, $3, null, $4)", [
        src,
        JSON.stringify([{ variant_id: variant, quantity: 1, discount: 0 }]),
        JSON.stringify([{ method_id: cash, amount: 50 }]),
        `sale-${randomUUID()}`,
      ]),
    );
    const results = await Promise.allSettled([approve, sell]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((rejected[0].reason as Error).message).toBe("insufficient_stock");
    const { rows } = await adminQuery<{ on_hand: number; reserved: number }>(
      "select on_hand, reserved from public.branch_inventory where branch_id = $1 and variant_id = $2",
      [src, variant],
    );
    expect(rows[0].on_hand - rows[0].reserved).toBe(0);
  });
});
