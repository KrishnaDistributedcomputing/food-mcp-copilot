// Live, cached calls to the Health Canada CNF API and the Open Food Facts API. Small TTL caches keep memory low.
const UA = "CanadianFoodSafetyMCP/1.0 (+https://github.com/KrishnaDistributedcomputing/food-mcp-copilot)";
const CNF = "https://food-nutrition.canada.ca/api/canadian-nutrient-file/";
const OFF = "https://world.openfoodfacts.org";

class TtlCache {
  constructor(max, ttlMs) { this.max = max; this.ttl = ttlMs; this.m = new Map(); }
  get(k) { const e = this.m.get(k); if (!e) return undefined; if (Date.now() > e.t) { this.m.delete(k); return undefined; } this.m.delete(k); this.m.set(k, e); return e.v; }
  set(k, v) { this.m.set(k, { v, t: Date.now() + this.ttl }); while (this.m.size > this.max) this.m.delete(this.m.keys().next().value); return v; }
}
const cache = new TtlCache(300, 6 * 3600 * 1000);
const offCache = new TtlCache(200, 3600 * 1000);

async function getJson(url, c = cache, timeoutMs = 12000) {
  const hit = c.get(url); if (hit !== undefined) return hit;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctl.signal });
    if (!r.ok) throw new Error("Upstream HTTP " + r.status + " from " + new URL(url).host);
    return c.set(url, await r.json());
  } catch (e) {
    if (e.name === "AbortError") throw new Error("Upstream timeout from " + new URL(url).host);
    throw e;
  } finally { clearTimeout(t); }
}

export const KEY_NUTRIENTS = [208, 268, 203, 204, 606, 605, 601, 205, 269, 291, 307, 306, 301, 303, 401, 324];
export async function cnfNutrients(code) {
  const [amounts, names, servings] = await Promise.all([
    getJson(CNF + "nutrientamount/?id=" + Number(code) + "&lang=en&type=json"),
    getJson(CNF + "nutrientname/?lang=en&type=json"),
    getJson(CNF + "servingsize/?id=" + Number(code) + "&lang=en&type=json")
  ]);
  const byId = new Map(names.map((n) => [n.nutrient_name_id, n]));
  return {
    amounts: amounts.map((a) => { const n = byId.get(a.nutrient_name_id) || {}; return { id: a.nutrient_name_id, name: a.nutrient_web_name || n.nutrient_web_name, unit: n.unit || "", group: n.nutrient_group_id, order: n.nutrient_web_order ?? 999, per_100g: a.nutrient_value }; }),
    servings: (servings || []).filter((s) => s.conversion_factor_value > 0).map((s) => ({ measure: s.measure_name, factor: s.conversion_factor_value }))
  };
}

const OFF_FIELDS = "code,product_name,product_name_en,brands,quantity,countries_tags,ingredients_text,ingredients_text_en,allergens_tags,traces_tags,nutriscore_grade,nova_group,nutriments,categories_tags,last_modified_t";
export async function offProduct(barcode) {
  const code = String(barcode).replace(/\D/g, "");
  if (code.length < 6) throw new Error("barcode must be the 8 to 14 digit number under the bar code (UPC/EAN)");
  const j = await getJson(OFF + "/api/v2/product/" + code + ".json?fields=" + OFF_FIELDS, offCache);
  return j && j.status === 1 && j.product ? { code, ...j.product } : null;
}
export async function offSearch(query, canadaOnly, limit) {
  const p = new URLSearchParams({ search_terms: query, search_simple: "1", action: "process", json: "1", page_size: String(Math.min(limit, 10)), fields: OFF_FIELDS, sort_by: "unique_scans_n" });
  if (canadaOnly) { p.set("tagtype_0", "countries"); p.set("tag_contains_0", "contains"); p.set("tag_0", "canada"); }
  const j = await getJson(OFF + "/cgi/search.pl?" + p.toString(), offCache, 20000);
  return { count: j.count || 0, products: j.products || [] };
}
const tag = (t) => String(t).replace(/^[a-z]{2}:/, "").replace(/-/g, " ");
export function shapeProduct(p) {
  const n = p.nutriments || {};
  const pick = (k) => { const x = n[k + "_100g"]; return typeof x === "number" ? Math.round(x * 100) / 100 : null; };
  return {
    barcode: p.code, product_name: p.product_name_en || p.product_name || null, brands: p.brands || null, quantity: p.quantity || null,
    countries: (p.countries_tags || []).map(tag),
    ingredients: (p.ingredients_text_en || p.ingredients_text || "").trim() || null,
    allergens: (p.allergens_tags || []).map(tag), traces: (p.traces_tags || []).map(tag),
    nutrition_per_100g: { energy_kcal: pick("energy-kcal"), fat_g: pick("fat"), saturated_fat_g: pick("saturated-fat"), carbohydrates_g: pick("carbohydrates"), sugars_g: pick("sugars"), fibre_g: pick("fiber"), protein_g: pick("proteins"), salt_g: pick("salt"), sodium_g: pick("sodium") },
    nutri_score: p.nutriscore_grade && p.nutriscore_grade !== "unknown" ? p.nutriscore_grade.toUpperCase() : null,
    nova_group: p.nova_group ?? null,
    last_modified: p.last_modified_t ? new Date(p.last_modified_t * 1000).toISOString().slice(0, 10) : null,
    url: "https://world.openfoodfacts.org/product/" + p.code
  };
}
