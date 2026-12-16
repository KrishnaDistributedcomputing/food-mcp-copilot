// Downloads the three public datasets and writes compact, pre-indexed JSON to server/data.
// Run: npm run fetch-data   (needs Node 20+; about 40 MB of downloads, nothing large is kept)
import { writeFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const UA = { "User-Agent": "CanadianFoodSafetyMCP/1.0 (+https://github.com/KrishnaDistributedcomputing/food-mcp-copilot)" };
export const SOURCES = {
  recalls: "https://recalls-rappels.canada.ca/sites/default/files/opendata-donneesouvertes/HCRSAMOpenData.json",
  prices: "https://www150.statcan.gc.ca/n1/tbl/csv/18100245-eng.zip",
  cnfFoods: "https://food-nutrition.canada.ca/api/canadian-nutrient-file/food/?lang=en&type=json"
};
const NON_FOOD = /^(Deodorant|Toothpaste|Shampoo|Laundry detergent)/i;

async function get(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(url + " -> HTTP " + r.status);
  return r;
}

// Minimal zip reader: returns the named entry (stored or deflated) from a zip buffer.
function unzipEntry(buf, wanted) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    if (name === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      return method === 0 ? data : inflateRawSync(data);
    }
    p += 46 + nlen + elen + clen;
  }
  throw new Error("Entry not found: " + wanted);
}

function parseCsvLine(line) {
  const out = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur); return out;
}

async function recalls() {
  const all = await (await get(SOURCES.recalls)).json();
  const food = all.filter((x) => x.Organization === "CFIA" || x.Category === "Food");
  // [id, title, url, product, issue, category, recall class, last updated, archived 0/1, advice]
  const rows = food.map((x) => [
    String(x.NID), (x.Title || "").trim(), x.URL || "", (x.Product || "").trim(), (x.Issue || "").trim(),
    (x.Category || "").trim(), (x["Recall class"] || "").replace(/^--$/, "").trim(), (x["Last updated"] || "").slice(0, 10),
    x.Archived === "1" ? 1 : 0, (x["What you should do"] || "").replace(/\s+/g, " ").trim().slice(0, 280)
  ]).filter((r) => r[1] && /^\d{4}-\d{2}-\d{2}$/.test(r[7]));
  rows.sort((a, b) => (a[7] < b[7] ? 1 : a[7] > b[7] ? -1 : Number(b[0]) - Number(a[0])));
  return { total_records_in_source: all.length, rows };
}

async function prices() {
  const zip = Buffer.from(await (await get(SOURCES.prices)).arrayBuffer());
  const text = unzipEntry(zip, "18100245.csv").toString("utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/);
  const head = parseCsvLine(lines[0]);
  const iDate = head.indexOf("REF_DATE"), iGeo = head.indexOf("GEO"), iProd = head.indexOf("Products"), iVal = head.indexOf("VALUE");
  const months = new Set(), geos = new Map(), prods = new Map(), cells = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const c = parseCsvLine(lines[i]);
    const prod = c[iProd].replace(/\s+/g, " ").trim();
    if (NON_FOOD.test(prod)) continue;
    const v = c[iVal] === "" ? null : Number(c[iVal]);
    months.add(c[iDate]);
    if (!geos.has(c[iGeo])) geos.set(c[iGeo], geos.size);
    if (!prods.has(prod)) prods.set(prod, prods.size);
    cells.push([c[iDate], geos.get(c[iGeo]), prods.get(prod), v]);
  }
  const m = [...months].sort(); const mi = new Map(m.map((x, i) => [x, i]));
  const series = {};
  for (const [d, g, p, v] of cells) {
    const k = p + "|" + g;
    (series[k] ||= new Array(m.length).fill(null))[mi.get(d)] = v;
  }
  return { table: "18-10-0245-01", months: m, geographies: [...geos.keys()], products: [...prods.keys()], series };
}

async function cnfFoods() {
  const list = await (await get(SOURCES.cnfFoods)).json();
  return list.map((x) => [x.food_code, x.food_description]).sort((a, b) => a[0] - b[0]);
}

await mkdir(DATA, { recursive: true });
const fetchedAt = new Date().toISOString();
const [r, p, f] = await Promise.all([recalls(), prices(), cnfFoods()]);
await writeFile(join(DATA, "recalls.json"), JSON.stringify(r.rows));
await writeFile(join(DATA, "prices.json"), JSON.stringify(p));
await writeFile(join(DATA, "cnf-foods.json"), JSON.stringify(f));
await writeFile(join(DATA, "meta.json"), JSON.stringify({
  fetched_at: fetchedAt,
  recalls: { source: SOURCES.recalls, source_records: r.total_records_in_source, food_records: r.rows.length },
  prices: { source: SOURCES.prices, products: p.products.length, geographies: p.geographies.length, first_month: p.months[0], latest_month: p.months[p.months.length - 1] },
  cnf: { source: SOURCES.cnfFoods, foods: f.length }
}, null, 2));
console.log("Recalls: " + r.rows.length + " food records; prices: " + p.products.length + " products x " + p.geographies.length + " places, " + p.months[0] + " to " + p.months.at(-1) + "; CNF foods: " + f.length);
