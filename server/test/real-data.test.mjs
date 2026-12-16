// Integration tests over the real compact data in server/data. Tools that call live APIs (CNF, Open Food Facts) need internet.
import test from "node:test";
import assert from "node:assert/strict";
import { loadStore, getStats } from "../src/data.mjs";
import { createServer } from "../src/server.mjs";
import { handleRpc } from "../src/mcp.mjs";

const store = loadStore();
const call = async (name, args) => {
  const r = await handleRpc(store, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  assert.equal(r.result.isError, false, name + ": " + r.result.content[0].text);
  return r.result.structuredContent;
};

test("data loads with expected shape", () => {
  const s = getStats(store);
  assert.ok(s.recalls.food_recall_records > 4000);
  assert.match(s.recalls.latest_update, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(s.prices.products >= 100);
  assert.equal(s.prices.geographies[0], "Canada");
  assert.ok(s.nutrition.cnf_foods > 5000);
});
test("recalls and allergy alerts", async () => {
  const r = await call("search_food_recalls", { query: "listeria", limit: 5 });
  assert.ok(r.total_matches > 50 && r.results.length === 5);
  assert.ok(r.results[0].url.startsWith("https://recalls-rappels.canada.ca/"));
  const a = await call("recent_allergy_alerts", { days: 365, allergen: "peanut" });
  assert.ok(a.results.every((x) => x.hazard_type === "allergen"));
});
test("prices and trends", async () => {
  const p = await call("search_food_prices", { query: "eggs" });
  assert.equal(p.results[0].product, "Eggs, 1 dozen");
  assert.ok(p.results[0].price_cad > 0);
  const t = await call("food_price_trends", { product: "ground beef", months: 13 });
  assert.equal(t.series.length, 13);
  const all = await call("food_price_trends", { product: "milk, 4 litres", geography: "all" });
  assert.ok(all.comparison.length >= 10);
});
test("nutrition search, live nutrients, live product, CSV export", async () => {
  const s = await call("search_nutrition", { query: "lentils boiled" });
  assert.ok(s.results.length > 0);
  const n = await call("get_food_nutrients", { food_code: s.results[0].food_code });
  assert.ok(n.nutrients.find((x) => x.nutrient === "Protein").per_100g > 0);
  const p = await call("lookup_product_ingredients", { barcode: "3017624010701" });
  assert.equal(p.returned, 1);
  const e = await call("export_food_csv", { dataset: "prices", limit: 10 });
  assert.equal(e.rows, 10);
  assert.ok(e.csv.startsWith("product,geography,month"));
});
test("HTTP: health, 405 on GET /mcp, CSV endpoint, initialize", async () => {
  const srv = createServer(store).listen(0); await new Promise((r) => srv.once("listening", r));
  const base = "http://127.0.0.1:" + srv.address().port;
  try {
    assert.equal((await fetch(base + "/health")).status, 200);
    const g = await fetch(base + "/mcp"); assert.equal(g.status, 405);
    const csv = await fetch(base + "/api/v1/export.csv?dataset=allergy_alerts&days=90");
    assert.match(csv.headers.get("content-type"), /text\/csv/);
    assert.equal(csv.headers.get("access-control-allow-origin"), "*");
    const init = await (await fetch(base + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) })).json();
    assert.equal(init.result.serverInfo.name, "canadian-food-safety");
    const note = await fetch(base + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
    assert.equal(note.status, 202);
  } finally { srv.close(); }
});
