// Load test: N virtual staff using the app's database API at once (stock list, catalog, sales assistant, sales).
// Safety: only runs against a local stack, or a company whose name starts with "LOADTEST" (never real shops).
//
//   LOADTEST_URL=https://<ref>.supabase.co LOADTEST_KEY=<publishable key> \
//   LOADTEST_USERS=a@x.test,b@x.test LOADTEST_PASSWORD=... \
//   node scripts/load-test.mjs --branch DXB-01 --sku RM-A3-3-64-BLK --vus 20 --seconds 60
//
// Pass: p95 < 800 ms for reads, < 1,500 ms for sales, 0 errors, and every balance agrees with the ledger.
import { createClient } from "@supabase/supabase-js";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const URL = process.env.LOADTEST_URL ?? "http://127.0.0.1:54321";
const KEY = process.env.LOADTEST_KEY;
const USERS = (process.env.LOADTEST_USERS ?? "").split(",").filter(Boolean);
const PASSWORD = process.env.LOADTEST_PASSWORD;
const BRANCH = arg("branch", "DXB-01");
const SKU = arg("sku", "RM-A3-3-64-BLK");
const VUS = Number(arg("vus", "20"));
const SECONDS = Number(arg("seconds", "60"));
const SALE_SHARE = Number(arg("sale-share", "0.25")); // fraction of operations that are sales
if (!KEY || USERS.length === 0 || !PASSWORD) {
  console.error("Set LOADTEST_KEY, LOADTEST_USERS (comma-separated emails) and LOADTEST_PASSWORD.");
  process.exit(1);
}
const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(URL);

// One signed-in client per user, shared by that user's virtual staff.
const clients = await Promise.all(
  USERS.map(async (email) => {
    const c = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: true } });
    const { error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
    return c;
  }),
);
const db = clients[0];
const { data: org } = await db.from("organizations").select("name").single();
if (!local && !org?.name?.startsWith("LOADTEST")) {
  console.error(`Refusing: "${org?.name}" is not a LOADTEST company. Create a throwaway company named LOADTEST... for load tests.`);
  process.exit(1);
}
const { data: branch } = await db.from("branches").select("id").eq("code", BRANCH).single();
const { data: variant } = await db.from("product_variants").select("id, default_price, tracking_method").eq("sku", SKU).single();
const { data: method } = await db.from("payment_methods").select("id").eq("code", "CASH").single();
if (!branch || !variant || !method || variant.tracking_method !== "QUANTITY") {
  console.error("Need the branch, a counted (QUANTITY) SKU and an active CASH payment method.");
  process.exit(1);
}
const { data: bp } = await db.from("branch_prices").select("price").eq("branch_id", branch.id).eq("variant_id", variant.id).maybeSingle();
const price = Number(bp?.price ?? variant.default_price);
const run = `${Date.now().toString(36)}`;

// Enough stock that sales never run out (needs inventory.adjust on the first user).
const top = await db.rpc("adjust_stock", { p_branch_id: branch.id, p_variant_id: variant.id, p_qty_delta: 5000, p_reason: "Load test stock", p_idempotency_key: `load-stock-${run}` });
if (top.error) console.warn(`could not top up stock (${top.error.message}); sales may run out`);

const OPS = {
  stock: (c) => c.from("branch_inventory").select("on_hand, reserved, quarantined, product_variants(sku)").eq("branch_id", branch.id).gt("on_hand", 0),
  catalog: (c) => c.from("product_variants").select("id, sku, default_price, product_models(name, brands(name))").eq("is_active", true),
  assistant: (c) => c.rpc("assistant_candidates", { p_branch_id: branch.id, p_max_price: 1500, p_brand_ids: null, p_min_storage_gb: null, p_min_ram_gb: null, p_require_5g: false, p_require_nfc: false }),
  sale: (c, i) =>
    c.rpc("complete_sale", {
      p_branch_id: branch.id,
      p_items: [{ variant_id: variant.id, quantity: 1, discount: 0 }],
      p_payments: [{ method_id: method.id, amount: price }],
      p_customer_name: null,
      p_idempotency_key: `load-${run}-${i}`,
    }),
};
const timings = Object.fromEntries(Object.keys(OPS).map((k) => [k, []]));
const errors = Object.fromEntries(Object.keys(OPS).map((k) => [k, 0]));
const firstError = {};
let seq = 0;
const deadline = Date.now() + SECONDS * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function vu(n) {
  const c = clients[n % clients.length];
  while (Date.now() < deadline) {
    const op = Math.random() < SALE_SHARE ? "sale" : ["stock", "catalog", "assistant"][Math.floor(Math.random() * 3)];
    const t0 = performance.now();
    const { error } = await OPS[op](c, seq++);
    timings[op].push(performance.now() - t0);
    if (error) {
      errors[op]++;
      firstError[op] ??= error.message;
    }
    await sleep(200 + Math.random() * 300); // think time
  }
}
console.log(`${VUS} virtual staff for ${SECONDS}s against ${local ? "local" : URL} (${org.name}, ${BRANCH}, ${SKU})`);
await Promise.all(Array.from({ length: VUS }, (_, n) => vu(n)));

const pct = (xs, p) => (xs.length ? xs.toSorted((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] : 0);
let ok = true;
console.log("op         count  errors   p50 ms   p95 ms   p99 ms");
for (const [op, xs] of Object.entries(timings)) {
  const limit = op === "sale" ? 1500 : 800;
  const bad = errors[op] > 0 || pct(xs, 95) > limit;
  ok &&= !bad;
  console.log(`${op.padEnd(10)}${String(xs.length).padStart(6)}${String(errors[op]).padStart(8)}${pct(xs, 50).toFixed(0).padStart(9)}${pct(xs, 95).toFixed(0).padStart(9)}${pct(xs, 99).toFixed(0).padStart(9)}${bad ? "  FAIL" : ""}`);
  if (firstError[op]) console.log(`           first error: ${firstError[op]}`);
}
const integrity = await db.rpc("report_stock_integrity", { p_branch_ids: [branch.id] });
const clean = !integrity.error && (integrity.data ?? []).length === 0;
console.log(`ledger check: ${integrity.error ? `not run (${integrity.error.message})` : clean ? "every balance agrees" : `${integrity.data.length} mismatches`}`);
console.log(ok && clean ? "PASS" : "FAIL");
process.exit(ok && clean ? 0 : 1);
