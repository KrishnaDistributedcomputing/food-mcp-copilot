// Tests the deployed service. BASE_URL defaults to the Azure app. Run: npm run test:live
import test from "node:test";
import assert from "node:assert/strict";
const BASE = (process.env.BASE_URL || "https://food-mcp-kvenk.azurewebsites.net").replace(/\/$/, "");
let id = 0;
async function rpc(method, params) {
  const r = await fetch(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
  assert.equal(r.status, 200); return r.json();
}
const CALLS = [
  ["search_food_recalls", { query: "enoki", limit: 3 }],
  ["recent_allergy_alerts", { days: 60, limit: 5 }],
  ["search_nutrition", { query: "cheddar", limit: 3 }],
  ["get_food_nutrients", { food_code: 3393 }],
  ["lookup_product_ingredients", { barcode: "3017624010701" }],
  ["search_food_prices", { query: "milk" }],
  ["food_price_trends", { product: "eggs", months: 12 }],
  ["export_food_csv", { dataset: "allergy_alerts", days: 90, limit: 20 }],
  ["get_dataset_info", {}]
];
test("health and GET /mcp", async () => {
  const h = await (await fetch(BASE + "/health")).json();
  assert.equal(h.ok, true); assert.ok(h.recalls > 4000);
  assert.equal((await fetch(BASE + "/mcp")).status, 405);
});
test("tools/list meets connector rules", async () => {
  const j = await rpc("tools/list", {});
  assert.equal(j.result.tools.length, CALLS.length);
  for (const t of j.result.tools) { assert.ok(t.title); assert.equal(t.annotations.readOnlyHint, true); }
});
for (const [name, args] of CALLS) test("live tools/call " + name, async () => {
  const j = await rpc("tools/call", { name, arguments: args });
  assert.equal(j.result.isError, false, j.result.content[0].text);
});
test("CSV download", async () => {
  const r = await fetch(BASE + "/api/v1/export.csv?dataset=prices&query=bread");
  assert.equal(r.status, 200); const b = Buffer.from(await r.arrayBuffer());
  assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf]); // UTF-8 BOM for Excel
  assert.ok(b.toString("utf8", 3).startsWith("product,geography"));
});
