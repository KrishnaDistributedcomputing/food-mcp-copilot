// MCP tool definitions. Every tool is read-only and returns real data from the three public sources.
import { filterRecalls, recallOut, searchFoods, foodByCode, resolveGeo, matchProducts, series, lastIndex, pct, getStats, LICENCES, ALLERGENS } from "./data.mjs";
import { cnfNutrients, KEY_NUTRIENTS, offProduct, offSearch, shapeProduct } from "./live.mjs";
import { toCsv } from "./csv.mjs";

const clamp = (n, lo, hi, d) => { const x = Number(n); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.floor(x))) : d; };
const DATE = { type: "string", description: "Date as YYYY-MM-DD" };
const ro = (title) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true });
const addDays = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || "https://food-mcp-kvenk.azurewebsites.net").replace(/\/$/, "");

// ---------- shared builders (also used by the GET CSV endpoint) ----------
function recallsWindow(store, a) {
  const until = a.until || store.latestRecall;
  const since = a.since || addDays(until, -(clamp(a.days, 1, 3650, 30) - 1));
  return { since, until };
}
function priceRows(store, a) {
  const gi = resolveGeo(store, a.geography);
  const months = store.prices.months;
  let mi = months.length - 1;
  if (a.month) { mi = months.indexOf(String(a.month).slice(0, 7)); if (mi < 0) throw new Error("No data for month " + a.month + ". Range: " + months[0] + " to " + months.at(-1)); }
  const idx = matchProducts(store, a.query || a.product);
  const rows = [];
  for (const pi of idx) {
    const s = series(store, pi, gi); if (!s) continue;
    let m = mi; if (s[m] == null && !a.month) m = lastIndex(s);
    if (m < 0 || s[m] == null) continue;
    rows.push({ product: store.prices.products[pi], geography: store.prices.geographies[gi], month: months[m], price_cad: s[m], previous_month_price: m > 0 ? s[m - 1] : null, change_vs_previous_month_pct: m > 0 ? pct(s[m], s[m - 1]) : null, price_12_months_earlier: m >= 12 ? s[m - 12] : null, change_vs_12_months_pct: m >= 12 ? pct(s[m], s[m - 12]) : null });
  }
  return rows;
}
async function nutrientRows(store, code, which, serving) {
  const food = foodByCode(store, code);
  if (!food) throw new Error("Unknown CNF food_code " + code + ". Use search_nutrition first.");
  const { amounts, servings } = await cnfNutrients(food.code);
  let list = which === "all" ? amounts.slice().sort((x, y) => x.group - y.group || x.order - y.order) : KEY_NUTRIENTS.map((id) => amounts.find((x) => x.id === id)).filter(Boolean);
  let factor = null, measure = null;
  if (serving) {
    const s = servings.find((x) => x.measure.toLowerCase().replace(/\s/g, "") === String(serving).toLowerCase().replace(/\s/g, "")) || servings.find((x) => x.measure.toLowerCase().includes(String(serving).toLowerCase()));
    if (!s) throw new Error("Serving '" + serving + "' not found. Available: " + servings.map((x) => x.measure).join("; "));
    factor = s.factor; measure = s.measure;
  }
  return { food, servings, measure, rows: list.map((n) => ({ nutrient: n.name, unit: n.unit, per_100g: n.per_100g, ...(factor ? { per_serving: Math.round(n.per_100g * factor * 100) / 100 } : {}) })) };
}

export async function buildExport(store, a = {}) {
  const dataset = String(a.dataset || "recalls");
  const limit = clamp(a.limit, 1, 1000, 500);
  let columns, rows, source;
  if (dataset === "recalls" || dataset === "allergy_alerts") {
    const args = { ...a };
    if (dataset === "allergy_alerts") { args.hazard_type = "allergen"; Object.assign(args, recallsWindow(store, a)); }
    rows = filterRecalls(store, args).slice(0, limit).map(recallOut).map((r) => ({ ...r, archived: r.archived ? "yes" : "no" }));
    columns = ["id", "last_updated", "title", "product", "issue", "hazard_type", "allergens", "category", "recall_class", "archived", "url"];
    source = LICENCES.recalls;
  } else if (dataset === "prices") {
    rows = priceRows(store, a).slice(0, limit);
    columns = ["product", "geography", "month", "price_cad", "previous_month_price", "change_vs_previous_month_pct", "price_12_months_earlier", "change_vs_12_months_pct"];
    source = LICENCES.prices;
  } else if (dataset === "price_history") {
    const t = priceTrend(store, { ...a, months: a.months || 120 });
    rows = t.series; columns = ["month", "price_cad"];
    rows = rows.map((r) => ({ ...r, product: t.product, geography: t.geography })); columns = ["product", "geography", "month", "price_cad"];
    source = LICENCES.prices;
  } else if (dataset === "nutrition_search") {
    rows = searchFoods(store, a.query || "", limit).results; columns = ["food_code", "food_description"]; source = LICENCES.nutrition;
  } else if (dataset === "nutrients") {
    const n = await nutrientRows(store, a.food_code, a.nutrients || "all", a.serving);
    rows = n.rows.map((r) => ({ food_code: n.food.code, food_description: n.food.name, ...r })); columns = ["food_code", "food_description", "nutrient", "unit", "per_100g", ...(n.measure ? ["per_serving"] : [])]; source = LICENCES.nutrition;
  } else throw new Error("dataset must be one of recalls, allergy_alerts, prices, price_history, nutrition_search, nutrients");
  return { dataset, columns, rows, csv: toCsv(columns, rows), source };
}

function priceTrend(store, a) {
  const idx = matchProducts(store, a.product);
  if (!idx.length) throw new Error("No Statistics Canada product matches '" + a.product + "'. Try search_food_prices with a broader word.");
  const pi = idx[0]; const gi = resolveGeo(store, a.geography);
  const s = series(store, pi, gi); if (!s) throw new Error("No series for that product and geography");
  const months = store.prices.months; const last = lastIndex(s);
  const n = clamp(a.months, 2, months.length, 24); const first = Math.max(0, last - n + 1);
  const pts = []; for (let i = first; i <= last; i++) pts.push({ month: months[i], price_cad: s[i] });
  const vals = pts.filter((p) => p.price_cad != null);
  const lo = vals.reduce((m, p) => (p.price_cad < m.price_cad ? p : m), vals[0]); const hi = vals.reduce((m, p) => (p.price_cad > m.price_cad ? p : m), vals[0]);
  return {
    product: store.prices.products[pi], geography: store.prices.geographies[gi], other_matching_products: idx.slice(1, 8).map((i) => store.prices.products[i]),
    latest_month: months[last], latest_price_cad: s[last], change_over_window_pct: pct(s[last], vals[0].price_cad), change_vs_12_months_pct: last >= 12 ? pct(s[last], s[last - 12]) : null,
    lowest: lo, highest: hi, series: pts
  };
}

export const TOOLS = [
  {
    name: "search_food_recalls",
    title: "Search food recalls",
    description: "Search Canadian food recalls and safety alerts (Canadian Food Inspection Agency, via the Government of Canada Recalls and Safety Alerts open data) by product, brand or issue words. Filter by hazard type (allergen, microbial, extraneous material, chemical, quality), recall class (1 = highest risk), date range of the last update, and archived status. Newest first.",
    inputSchema: { type: "object", properties: {
      query: { type: "string", description: "Words to match in the recall title, product, issue or category, e.g. 'enoki', 'President's Choice', 'listeria cheese'" },
      hazard_type: { type: "string", enum: ["allergen", "microbial", "extraneous material", "chemical", "quality", "other"] },
      recall_class: { type: "string", enum: ["1", "2", "3"], description: "CFIA health risk class: 1 high, 2 moderate, 3 low" },
      since: DATE, until: DATE,
      include_archived: { type: "boolean", description: "Default true. False returns only recalls not yet archived on the Government of Canada site." },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 }
    } },
    annotations: ro("Search food recalls"),
    async handler(store, a) {
      const all = filterRecalls(store, a); const limit = clamp(a.limit, 1, 100, 20);
      return { total_matches: all.length, returned: Math.min(limit, all.length), latest_update_in_data: store.latestRecall, results: all.slice(0, limit).map(recallOut), note: "Dates are the 'last updated' date on the official notice. Always check the official notice (url) before acting.", attribution: LICENCES.recalls.attribution };
    }
  },
  {
    name: "recent_allergy_alerts",
    title: "Recent allergy alerts",
    description: "Food recalls for undeclared allergens (milk, egg, peanut, tree nut, wheat or gluten, soy, sesame, mustard, sulphites, fish, crustacean, molluscs and more) within a recent window, newest first. Defaults to the 30 days ending on the latest update in the data. Optionally filter to one allergen.",
    inputSchema: { type: "object", properties: {
      allergen: { type: "string", description: "One allergen, e.g. 'peanut', 'milk', 'sesame', 'gluten'. Leave blank for all." },
      days: { type: "integer", minimum: 1, maximum: 3650, default: 30 }, since: DATE, until: DATE,
      limit: { type: "integer", minimum: 1, maximum: 100, default: 25 }
    } },
    annotations: ro("Recent allergy alerts"),
    async handler(store, a) {
      const w = recallsWindow(store, a);
      const all = filterRecalls(store, { ...a, ...w, hazard_type: "allergen" });
      const counts = {}; for (const r of all) for (const x of r.allergens.length ? r.allergens : ["Other / not stated"]) counts[x] = (counts[x] || 0) + 1;
      const limit = clamp(a.limit, 1, 100, 25);
      return { window: w, allergen: a.allergen || "all", total_alerts: all.length, by_allergen: counts, results: all.slice(0, limit).map(recallOut), allergens_tracked: ALLERGENS, attribution: LICENCES.recalls.attribution };
    }
  },
  {
    name: "search_nutrition",
    title: "Search Canadian Nutrient File",
    description: "Find foods in Health Canada's Canadian Nutrient File (about 5,700 generic foods such as 'Apple, raw, with skin' or 'Milk, fluid, 2% M.F.') by words. Returns CNF food codes to pass to get_food_nutrients.",
    inputSchema: { type: "object", required: ["query"], properties: { query: { type: "string", description: "e.g. 'lentils boiled', 'cheddar', 'salmon atlantic'" }, limit: { type: "integer", minimum: 1, maximum: 50, default: 15 } } },
    annotations: ro("Search Canadian Nutrient File"),
    async handler(store, a) {
      if (!a.query) throw new Error("query is required");
      return { ...searchFoods(store, a.query, clamp(a.limit, 1, 50, 15)), next_step: "Call get_food_nutrients with a food_code.", attribution: LICENCES.nutrition.attribution };
    }
  },
  {
    name: "get_food_nutrients",
    title: "Get food nutrients",
    description: "Nutrient values for one Canadian Nutrient File food code, fetched live from Health Canada: energy, protein, fat, saturated fat, cholesterol, carbohydrate, sugars, fibre, sodium, potassium, calcium, iron, vitamins C and D by default, or all ~150 nutrients. Values are per 100 g, plus per serving when a serving measure such as '250ml' or '1 medium' is given.",
    inputSchema: { type: "object", required: ["food_code"], properties: { food_code: { type: "integer", description: "CNF food code from search_nutrition" }, nutrients: { type: "string", enum: ["key", "all"], default: "key" }, serving: { type: "string", description: "Optional serving measure name, e.g. '250ml', '100g'. Unknown values list the available measures." } } },
    annotations: ro("Get food nutrients"),
    async handler(store, a) {
      const n = await nutrientRows(store, a.food_code, a.nutrients || "key", a.serving);
      return { food_code: n.food.code, food_description: n.food.name, serving: n.measure, nutrients: n.rows, available_servings: n.servings.map((s) => s.measure), source_url: "https://food-nutrition.canada.ca/cnf-fce/food-aliment?id=" + n.food.code + "&lang=eng", attribution: LICENCES.nutrition.attribution };
    }
  },
  {
    name: "lookup_product_ingredients",
    title: "Look up packaged product",
    description: "Ingredients, allergens, may-contain traces, Nutri-Score and nutrition facts per 100 g for a packaged food, from Open Food Facts (live). Look up by barcode (UPC/EAN) or search by name; canada_only limits name searches to products sold in Canada. Also lists Canadian recalls whose title mentions the product's brand, as possible matches to check.",
    inputSchema: { type: "object", properties: { barcode: { type: "string", description: "Digits under the bar code, e.g. 0064200116473" }, query: { type: "string", description: "Product name and brand, e.g. 'kraft peanut butter'" }, canada_only: { type: "boolean", default: true }, limit: { type: "integer", minimum: 1, maximum: 10, default: 5 } } },
    annotations: ro("Look up packaged product"),
    async handler(store, a) {
      let products = [], total = 0;
      if (a.barcode) { const p = await offProduct(a.barcode); if (p) { products = [p]; total = 1; } }
      else if (a.query) { const r = await offSearch(a.query, a.canada_only !== false, clamp(a.limit, 1, 10, 5)); products = r.products; total = r.count; }
      else throw new Error("Give a barcode or a query");
      const shaped = products.slice(0, clamp(a.limit, 1, 10, 5)).map(shapeProduct).map((p) => {
        const brand = (p.brands || "").split(",")[0].trim();
        const recalls = brand.length >= 3 ? filterRecalls(store, { query: brand }).filter((r) => r.title.toLowerCase().includes(brand.toLowerCase())).slice(0, 5).map((r) => ({ id: r.id, title: r.title, last_updated: r.last_updated, url: r.url })) : [];
        return { ...p, recalls_mentioning_brand: recalls };
      });
      return { total_matches: total, returned: shaped.length, products: shaped, note: shaped.length ? "Brand recall matches are by brand name only, not by barcode or lot; check the official notice. Open Food Facts is volunteer-contributed; check the package label." : "No product found in Open Food Facts.", attribution: LICENCES.products.attribution };
    }
  },
  {
    name: "search_food_prices",
    title: "Search food prices",
    description: "Statistics Canada monthly average retail prices (Table 18-10-0245-01) for about 100 food products, e.g. 'eggs', 'milk', 'ground beef', 'bananas'. Returns the price for a month (latest by default) in Canada or a province or territorial capital, with month-over-month and 12-month change.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Product words; blank lists every product" }, geography: { type: "string", description: "Canada (default), a province, 'Whitehorse, Yukon' or 'Yellowknife, Northwest Territories'" }, month: { type: "string", description: "YYYY-MM; default latest" }, limit: { type: "integer", minimum: 1, maximum: 120, default: 30 } } },
    annotations: ro("Search food prices"),
    async handler(store, a) {
      const rows = priceRows(store, a); const limit = clamp(a.limit, 1, 120, 30);
      return { latest_month_in_data: store.prices.months.at(-1), total_matches: rows.length, results: rows.slice(0, limit), geographies: store.prices.geographies, note: "Average retail prices in Canadian dollars, not adjusted for inflation.", attribution: LICENCES.prices.attribution };
    }
  },
  {
    name: "food_price_trends",
    title: "Food price trend",
    description: "Monthly price history for one Statistics Canada food product in one geography: the series for the last N months (default 24, back to January 2017), change over the window and over 12 months, and the lowest and highest months. Use geography 'all' to compare the latest price across every province and territory capital.",
    inputSchema: { type: "object", required: ["product"], properties: { product: { type: "string", description: "e.g. 'eggs, 1 dozen', 'ground beef', 'white bread'" }, geography: { type: "string", description: "Canada (default), a province, or 'all'" }, months: { type: "integer", minimum: 2, maximum: 240, default: 24 } } },
    annotations: ro("Food price trend"),
    async handler(store, a) {
      if (String(a.geography || "").toLowerCase() === "all") {
        const idx = matchProducts(store, a.product); if (!idx.length) throw new Error("No product matches '" + a.product + "'");
        const pi = idx[0]; const months = store.prices.months;
        const rows = store.prices.geographies.map((g, gi) => { const s = series(store, pi, gi); const l = s ? lastIndex(s) : -1; return l < 0 ? null : { geography: g, month: months[l], price_cad: s[l], change_vs_12_months_pct: l >= 12 ? pct(s[l], s[l - 12]) : null }; }).filter(Boolean).sort((x, y) => y.price_cad - x.price_cad);
        return { product: store.prices.products[pi], comparison: rows, attribution: LICENCES.prices.attribution };
      }
      return { ...priceTrend(store, a), attribution: LICENCES.prices.attribution };
    }
  },
  {
    name: "export_food_csv",
    title: "Export food data to CSV",
    description: "CSV (up to 1,000 rows, UTF-8, opens in Excel) for one dataset: recalls (same filters as search_food_recalls), allergy_alerts, prices (latest or chosen month), price_history (one product), nutrition_search, or nutrients (one CNF food code, live). Returns the CSV text and a direct download link that also works in Excel Power Query (Data > From Web).",
    inputSchema: { type: "object", required: ["dataset"], properties: {
      dataset: { type: "string", enum: ["recalls", "allergy_alerts", "prices", "price_history", "nutrition_search", "nutrients"] },
      query: { type: "string" }, hazard_type: { type: "string" }, allergen: { type: "string" }, recall_class: { type: "string" }, since: DATE, until: DATE, days: { type: "integer" },
      product: { type: "string" }, geography: { type: "string" }, month: { type: "string" }, months: { type: "integer" },
      food_code: { type: "integer" }, nutrients: { type: "string", enum: ["key", "all"] }, serving: { type: "string" },
      limit: { type: "integer", minimum: 1, maximum: 1000, default: 500 }
    } },
    annotations: ro("Export food data to CSV"),
    async handler(store, a) {
      const e = await buildExport(store, a);
      const qs = new URLSearchParams(Object.entries(a).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)]));
      return { dataset: e.dataset, rows: e.rows.length, columns: e.columns, download_url: PUBLIC_BASE_URL + "/api/v1/export.csv?" + qs.toString(), csv: e.csv.replace(/^\uFEFF/, ""), attribution: e.source.attribution };
    }
  },
  {
    name: "get_dataset_info",
    title: "Dataset info and licences",
    description: "What data this connector holds: food recall counts and latest update, Statistics Canada price months and places, Canadian Nutrient File food count, data refresh time, and the exact licence and attribution for each source.",
    inputSchema: { type: "object", properties: {} },
    annotations: ro("Dataset info and licences"),
    async handler(store) { return getStats(store); }
  }
];

export function publicTools() {
  return TOOLS.map(({ handler, ...t }) => t);
}
