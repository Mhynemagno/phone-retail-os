import { createServer, type Server } from "node:http";

// A stand-in for HiCellTek's TAC API (POST /api/v1/tac/lookup, X-Api-Key, {"query": tac}) for e2e tests.
// It records every query so tests can prove only 8-digit TACs ever leave the app.
export const MOCK_IMEI_PORT = 3199;
export const MOCK_IMEI_KEY = "e2e-key";

const MODELS: Record<string, { brand: string; model: string; marketing_name: string }> = {
  "35999902": { brand: "Samsung", model: "Galaxy A16", marketing_name: "Galaxy A16 5G" }, // two SKUs in the demo catalog
  "35999904": { brand: "Samsung", model: "Galaxy A05", marketing_name: "Galaxy A05" }, // one SKU: pre-selected
  "35999903": { brand: "Fictional", model: "Nova 9", marketing_name: "Nova 9" }, // not in the catalog
};

export function startMockImeiProvider(): Promise<Server> {
  const queries: string[] = [];
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/__queries") {
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify(queries));
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.method !== "POST" || req.url !== "/api/v1/tac/lookup") return void res.writeHead(404).end();
      if (req.headers["x-api-key"] !== MOCK_IMEI_KEY) return void res.writeHead(401).end();
      const query = String((JSON.parse(body || "{}") as { query?: unknown }).query ?? "");
      queries.push(query);
      const m = MODELS[query];
      res.setHeader("content-type", "application/json");
      if (!m) return void res.writeHead(404).end(JSON.stringify({ found: false, valid_tac: true, reason: "not_in_database" }));
      res.end(JSON.stringify({ found: true, tac: query, brand: { name: m.brand, slug: m.brand.toLowerCase() }, model: m.model, marketing_name: m.marketing_name }));
    });
  });
  return new Promise((resolve) => server.listen(MOCK_IMEI_PORT, "127.0.0.1", () => resolve(server)));
}
