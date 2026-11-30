import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminQuery, pool, withUser } from "./client";

const org = randomUUID();
const branch = randomUUID();
const qtyVariant = randomUUID();
const serVariant = randomUUID();
const device = randomUUID();
let cashA = "";
let cashB = "";
let cashMethod = "";

async function cashier(): Promise<string> {
  const { rows } = await adminQuery<{ id: string }>("select tests.create_user($1, $2) as id", [`cashier-${randomUUID()}@race.test`, org]);
  await adminQuery("update public.profiles set role_id = (select id from public.roles where organization_id = $1 and name = 'Salesperson') where id = $2", [org, rows[0].id]);
  await adminQuery("insert into public.staff_branches (organization_id, user_id, branch_id) values ($1, $2, $3)", [org, rows[0].id, branch]);
  return rows[0].id;
}

beforeAll(async () => {
  await adminQuery("insert into public.organizations (id, name) values ($1, 'Sale Race Co')", [org]);
  await adminQuery("insert into public.organization_subscriptions (organization_id, plan_code, paid_until) values ($1, 'BUSINESS', '2099-12-31')", [org]);
  await adminQuery("insert into public.branches (id, organization_id, code, name) values ($1, $2, 'SALE', 'Sale branch')", [branch, org]);
  await adminQuery("select app.create_default_roles($1), app.create_default_payment_methods($1)", [org]);
  const brand = randomUUID();
  const model = randomUUID();
  await adminQuery("insert into public.brands (id, organization_id, name) values ($1, $2, 'B')", [brand, org]);
  await adminQuery("insert into public.product_models (id, organization_id, brand_id, name) values ($1, $2, $3, 'M')", [model, org, brand]);
  await adminQuery(
    `insert into public.product_variants (id, organization_id, model_id, sku, tracking_method, default_price) values
     ($1, $3, $4, 'Q-LAST', 'QUANTITY', 100), ($2, $3, $4, 'S-LAST', 'SERIALIZED', 500)`,
    [qtyVariant, serVariant, org, model],
  );
  await adminQuery("insert into public.device_units (id, organization_id, variant_id, branch_id) values ($1, $2, $3, $4)", [device, org, serVariant, branch]);
  await adminQuery(
    "insert into public.branch_inventory (organization_id, branch_id, variant_id, on_hand) values ($1, $2, $3, 1), ($1, $2, $4, 1)",
    [org, branch, qtyVariant, serVariant],
  );
  const { rows } = await adminQuery<{ id: string }>("select id from public.payment_methods where organization_id = $1 and code = 'CASH'", [org]);
  cashMethod = rows[0].id;
  cashA = await cashier();
  cashB = await cashier();
});

afterAll(async () => {
  await pool.end();
});

const sell = (user: string, item: object, amount: number) =>
  withUser(user, (c) =>
    c.query("select public.complete_sale($1, $2, $3, null, $4)", [
      branch,
      JSON.stringify([item]),
      JSON.stringify([{ method_id: cashMethod, amount }]),
      `sale-${randomUUID()}`,
    ]),
  );

function expectOneWinner(results: PromiseSettledResult<unknown>[], code: string) {
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(rejected).toHaveLength(1);
  expect((rejected[0].reason as Error).message).toBe(code);
}

describe("complete_sale under concurrency", () => {
  it("sells the last quantity unit only once", async () => {
    const item = { variant_id: qtyVariant, quantity: 1, discount: 0 };
    expectOneWinner(await Promise.allSettled([sell(cashA, item, 100), sell(cashB, item, 100)]), "insufficient_stock");
  });

  it("sells the same phone only once", async () => {
    const item = { variant_id: serVariant, device_unit_id: device, quantity: 1, discount: 0 };
    expectOneWinner(await Promise.allSettled([sell(cashA, item, 500), sell(cashB, item, 500)]), "device_unavailable");
    const { rows } = await adminQuery<{ n: number }>("select count(*)::int as n from public.sale_items where device_unit_id = $1", [device]);
    expect(rows[0].n).toBe(1);
  });
});
