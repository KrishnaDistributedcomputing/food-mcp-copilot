import test from "node:test";
import assert from "node:assert/strict";
import { toCsv, csvCell } from "../src/csv.mjs";
import { hazardType, allergensIn, matchesAll } from "../src/data.mjs";
import { publicTools } from "../src/tools.mjs";

test("csv quotes, BOM and formula guard", () => {
  const c = toCsv(["a", "b"], [{ a: 'x,"y"', b: "=1+1" }]);
  assert.ok(c.startsWith("\uFEFFa,b\r\n"));
  assert.ok(c.includes('"x,""y"""'));
  assert.equal(csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(csvCell(["Milk", "Egg"]), "Milk; Egg");
});
test("hazard classification", () => {
  assert.equal(hazardType("Milk", "X recalled due to undeclared milk"), "allergen");
  assert.equal(hazardType("Listeria", ""), "microbial");
  assert.equal(hazardType("Extraneous Material", ""), "extraneous material");
  assert.equal(hazardType("Non harmful (quality or spoilage)", ""), "quality");
  assert.deepEqual(allergensIn("Gluten - Wheat", ""), ["Wheat", "Gluten"]);
  assert.deepEqual(allergensIn("Sesame seeds", ""), ["Sesame"]);
});
test("word matching ignores accents and case", () => {
  assert.ok(matchesAll("Crème brûlée, Québec", "creme quebec"));
  assert.ok(!matchesAll("Apple juice", "orange"));
});
test("every tool meets the federated connector rules", () => {
  const tools = publicTools();
  assert.ok(tools.length >= 6 && tools.length <= 10);
  for (const t of tools) {
    assert.ok(t.title && t.title.length > 3, t.name);
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    assert.equal(t.annotations.title, t.title, t.name);
    assert.equal(t.inputSchema.type, "object", t.name);
    assert.ok(!("handler" in t));
  }
});
