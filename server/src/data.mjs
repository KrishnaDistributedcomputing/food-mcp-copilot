// Loads the compact, pre-indexed datasets in server/data (about 3 MB on disk) and answers queries over them.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const DATA_DIR = process.env.FOOD_DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "data");

export const LICENCES = {
  recalls: {
    name: "Recalls and Safety Alerts (food recalls and allergy alerts), Health Canada and the Canadian Food Inspection Agency",
    dataset: "https://open.canada.ca/data/en/dataset/d38de914-c94c-429b-8ab1-8776c31643e3",
    licence: "Open Government Licence – Canada",
    licence_url: "https://open.canada.ca/en/open-government-licence-canada",
    attribution: "Contains information licensed under the Open Government Licence – Canada. Source: Recalls and Safety Alerts, Government of Canada."
  },
  nutrition: {
    name: "Canadian Nutrient File (CNF), Health Canada",
    dataset: "https://open.canada.ca/data/dataset/1b6139bd-ed7e-4043-bc28-ff00e10f3109",
    api: "https://food-nutrition.canada.ca/api/canadian-nutrient-file/",
    licence: "Open Government Licence – Canada",
    licence_url: "https://open.canada.ca/en/open-government-licence-canada",
    attribution: "Contains information licensed under the Open Government Licence – Canada. Source: Canadian Nutrient File, Health Canada."
  },
  products: {
    name: "Open Food Facts (packaged product ingredients, allergens and nutrition facts)",
    dataset: "https://world.openfoodfacts.org/data",
    licence: "Open Database Licence (ODbL) 1.0; individual contents under the Database Contents Licence (DbCL) 1.0",
    licence_url: "https://opendatacommons.org/licenses/odbl/1-0/",
    attribution: "Product data from Open Food Facts (openfoodfacts.org), available under the Open Database Licence. Data is contributed by volunteers and may be incomplete; check the package label."
  },
  prices: {
    name: "Statistics Canada, Table 18-10-0245-01 Monthly average retail prices for selected products",
    dataset: "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501",
    doi: "https://doi.org/10.25318/1810024501-eng",
    licence: "Statistics Canada Open Licence",
    licence_url: "https://www.statcan.gc.ca/en/terms-conditions/open-licence",
    attribution: "Adapted from Statistics Canada, Table 18-10-0245-01 Monthly average retail prices for selected products. This does not constitute an endorsement by Statistics Canada of this product."
  }
};

const MICROBIAL = /salmonella|listeria|e\.? ?coli|norovirus|microbial|staphylococcus|clostridium|botulinum|cyclospora|hepatitis|vibrio|bacillus|cronobacter|campylobacter|shigella|yersinia|mould|mold|yeast|parasite|trichinella|toxoplasma/i;
export const ALLERGENS = ["Milk", "Egg", "Peanut", "Tree nut", "Wheat", "Gluten", "Soy", "Sesame", "Mustard", "Sulphites", "Fish", "Crustacean", "Shellfish", "Molluscs", "Lupin", "Buckwheat", "Celery"];
const ALLERGEN_RE = new RegExp("\\b(" + ["milk", "dairy", "egg", "peanut", "tree ?nut", "almond", "cashew", "hazelnut", "walnut", "pecan", "pistachio", "wheat", "gluten", "soy", "sesame", "mustard", "sulphite", "sulfite", "fish", "crustacean", "shellfish", "mollus", "lupin", "buckwheat", "celery", "allergen"].join("|") + ")", "i");

export function hazardType(issue, title = "") {
  const s = issue || "";
  if (ALLERGEN_RE.test(s) || /undeclared/i.test(title)) return "allergen";
  if (MICROBIAL.test(s) || MICROBIAL.test(title)) return "microbial";
  if (/extraneous/i.test(s)) return "extraneous material";
  if (/chemical|biotoxin|toxin|lead|arsenic|mercury|pesticide|histamine/i.test(s)) return "chemical";
  if (/quality|spoilage/i.test(s)) return "quality";
  return s ? "other" : "not stated";
}
export function allergensIn(issue, title = "") {
  const text = (issue + " " + title).toLowerCase();
  const found = [];
  const map = { Milk: /milk|dairy/, Egg: /\begg/, Peanut: /peanut/, "Tree nut": /tree ?nut|almond|cashew|hazelnut|walnut|pecan|pistachio|macadamia|brazil nut|pine nut/, Wheat: /wheat/, Gluten: /gluten|barley|\brye\b|\boats?\b/, Soy: /\bsoy/, Sesame: /sesame/, Mustard: /mustard/, Sulphites: /sulph|sulfit/, Fish: /\bfish\b|anchov|tuna|salmon/, Crustacean: /crustacean|shrimp|crab|lobster|prawn/, Shellfish: /shellfish/, Molluscs: /mollus|clam|mussel|oyster|scallop|squid/, Lupin: /lupin/, Buckwheat: /buckwheat/, Celery: /celery/ };
  for (const [k, re] of Object.entries(map)) if (re.test(text)) found.push(k);
  return found;
}

const words = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
export const norm = (s) => words(s).join(" ");
export function matchesAll(hay, query) {
  const q = words(query); if (!q.length) return true;
  const h = " " + norm(hay) + " ";
  return q.every((w) => h.includes(" " + w) || h.includes(w));
}

function readJson(name) {
  const p = join(DATA_DIR, name);
  if (!existsSync(p)) throw new Error("Missing data file " + p + " - run npm run fetch-data");
  return JSON.parse(readFileSync(p, "utf8"));
}

export function loadStore() {
  const t0 = Date.now();
  const meta = readJson("meta.json");
  const recalls = readJson("recalls.json").map((r) => {
    const [id, title, url, product, issue, category, recall_class, last_updated, archived, advice] = r;
    return { id, title, url, product, issue, category, recall_class, last_updated, archived: archived === 1, advice: String(advice || '').replace(/([a-z)])([A-Z])/g, '$1. $2'), hazard_type: hazardType(issue, title), allergens: hazardType(issue, title) === "allergen" ? allergensIn(issue, title) : [], _s: norm(title + " " + product + " " + issue + " " + category) };
  });
  const prices = readJson("prices.json");
  prices.seriesMap = new Map(Object.entries(prices.series)); delete prices.series;
  const foods = readJson("cnf-foods.json").map(([code, name]) => ({ code, name, _s: norm(name) }));
  const latestRecall = recalls.reduce((m, r) => (r.last_updated > m ? r.last_updated : m), "");
  return { meta, recalls, prices, foods, latestRecall, loadMs: Date.now() - t0 };
}

export function getStats(store) {
  const byHazard = {};
  for (const r of store.recalls) byHazard[r.hazard_type] = (byHazard[r.hazard_type] || 0) + 1;
  return {
    data_fetched_at: store.meta.fetched_at,
    recalls: { food_recall_records: store.recalls.length, active_not_archived: store.recalls.filter((r) => !r.archived).length, latest_update: store.latestRecall, earliest_update: store.recalls.reduce((m, r) => (r.last_updated < m ? r.last_updated : m), "9999"), by_hazard_type: byHazard },
    prices: { table: store.prices.table, products: store.prices.products.length, geographies: store.prices.geographies, first_month: store.prices.months[0], latest_month: store.prices.months.at(-1) },
    nutrition: { cnf_foods: store.foods.length, nutrient_values: "fetched live from the Health Canada CNF API" },
    products: { source: "Open Food Facts, fetched live" },
    licences: LICENCES
  };
}

// ---------- recalls ----------
export function filterRecalls(store, a = {}) {
  let out = store.recalls;
  if (a.query) out = out.filter((r) => matchesAll(r._s, a.query));
  if (a.hazard_type) out = out.filter((r) => r.hazard_type === String(a.hazard_type).toLowerCase());
  if (a.allergen) { const al = String(a.allergen).toLowerCase(); out = out.filter((r) => r.allergens.some((x) => x.toLowerCase().startsWith(al.slice(0, 4))) || r.issue.toLowerCase().includes(al)); }
  if (a.recall_class) { const c = String(a.recall_class).replace(/\D/g, ""); out = out.filter((r) => r.recall_class.includes(c)); }
  if (a.since) out = out.filter((r) => r.last_updated >= a.since);
  if (a.until) out = out.filter((r) => r.last_updated <= a.until);
  if (a.include_archived === false) out = out.filter((r) => !r.archived);
  return out;
}
export const recallOut = ({ _s, ...r }) => r;

// ---------- nutrition ----------
export function searchFoods(store, query, limit = 15) {
  const q = words(query);
  const hits = store.foods.filter((f) => matchesAll(f._s, query));
  hits.sort((a, b) => {
    const sa = a._s.startsWith(q[0] || "") ? 0 : 1, sb = b._s.startsWith(q[0] || "") ? 0 : 1;
    return sa - sb || a.name.length - b.name.length;
  });
  return { total: hits.length, results: hits.slice(0, limit).map(({ code, name }) => ({ food_code: code, food_description: name })) };
}
export const foodByCode = (store, code) => store.foods.find((f) => f.code === Number(code));

// ---------- prices ----------
export function resolveGeo(store, g) {
  if (!g) return 0;
  const geos = store.prices.geographies;
  const i = geos.findIndex((x) => norm(x) === norm(g));
  if (i >= 0) return i;
  const j = geos.findIndex((x) => matchesAll(x, g));
  if (j >= 0) return j;
  throw new Error("Unknown geography '" + g + "'. Use one of: " + geos.join("; "));
}
export function matchProducts(store, query) {
  const p = store.prices.products;
  if (!query) return p.map((name, i) => i);
  const exact = p.findIndex((x) => norm(x) === norm(query));
  if (exact >= 0) return [exact];
  return p.map((name, i) => [name, i]).filter(([name]) => matchesAll(name, query)).map(([, i]) => i);
}
export function series(store, pi, gi) { return store.prices.seriesMap.get(pi + "|" + gi) || null; }
export function lastIndex(arr) { for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return i; return -1; }
export const pct = (a, b) => (a == null || b == null || b === 0 ? null : Math.round(((a - b) / b) * 1000) / 10);
