// Loads the free phone-model list into public.tac_models (plan 2026-12-01-free-tac-list).
//   DATABASE_URL=postgresql://... node scripts/load-tac-list.mjs tac_full.csv [--dry-run]
// Replaces the whole table in one transaction, and refuses a file that looks truncated.
import { readFileSync } from "node:fs";
import pg from "pg";
import { parseTacList } from "../src/domains/lookup/tac-list.ts";

const MIN_ROWS = 100_000; // the list has ~275k; fewer means a broken download, which must never wipe the table
const BATCH = 5_000;

const [file, flag] = process.argv.slice(2);
if (!file) throw new Error("usage: node scripts/load-tac-list.mjs <csv> [--dry-run]");
const rows = parseTacList(readFileSync(file, "utf8"));
console.log(`${rows.length} usable rows`);
if (rows.length < MIN_ROWS) throw new Error(`Refusing to load: expected at least ${MIN_ROWS} rows`);
if (flag === "--dry-run") {
  console.log(rows.slice(0, 5));
  process.exit(0);
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url);
// shortcut: remote TLS is not certificate-checked (Supabase's CA isn't in Node's store); pin the CA if this ever runs
// outside GitHub Actions or a trusted network.
const client = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ""), ssl: local ? false : { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query("begin");
  await client.query("delete from public.tac_models");
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    await client.query(
      "insert into public.tac_models (tac, brand, model) select * from unnest($1::text[], $2::text[], $3::text[])",
      [chunk.map((r) => r.tac), chunk.map((r) => r.brand), chunk.map((r) => r.model)],
    );
  }
  await client.query("commit");
  const { rows: [{ count }] } = await client.query("select count(*)::int as count from public.tac_models");
  console.log(`Loaded: public.tac_models now has ${count} rows`);
} catch (e) {
  await client.query("rollback").catch(() => {}); // keep the original error
  throw e;
} finally {
  await client.end();
}
