// HTTP server: MCP (Streamable HTTP, JSON responses) at /mcp, CSV and JSON helpers at /api, demo page at /.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname, extname, normalize as pnorm } from "node:path";
import { fileURLToPath } from "node:url";
import { loadStore, getStats } from "./data.mjs";
import { handlePayload, SERVER_INFO } from "./mcp.mjs";
import { buildExport } from "./tools.mjs";

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".zip": "application/zip" };

function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
  res.writeHead(status, { "Content-Type": type, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "X-Content-Type-Options": "nosniff", ...extra });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("Body too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
const NUM = new Set(["limit", "days", "months", "food_code"]);
function argsFrom(url) {
  const a = {};
  for (const [k, v] of url.searchParams) a[k] = NUM.has(k) ? Number(v) : k === "include_archived" ? v !== "false" : v;
  return a;
}

export function createServer(store) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (req.method === "OPTIONS") return send(res, 204, "");
      if (url.pathname === "/mcp" || url.pathname === "/api/mcp") {
        if (req.method === "GET") return send(res, 405, { error: "This server does not open an SSE stream. POST JSON-RPC messages." }, undefined, { Allow: "POST" });
        if (req.method === "DELETE") return send(res, 200, "");
        if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
        let payload;
        try { payload = JSON.parse(await readBody(req)); } catch { return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
        const out = await handlePayload(store, payload);
        if (!out) return send(res, 202, "");
        return send(res, 200, out);
      }
      if (url.pathname === "/health" || url.pathname === "/healthz") {
        const m = process.memoryUsage();
        return send(res, 200, { ok: true, server: SERVER_INFO, recalls: store.recalls.length, latest_recall_update: store.latestRecall, price_products: store.prices.products.length, latest_price_month: store.prices.months.at(-1), cnf_foods: store.foods.length, data_fetched_at: store.meta.fetched_at, rss_mb: Math.round(m.rss / 1048576), heap_used_mb: Math.round(m.heapUsed / 1048576) });
      }
      if (url.pathname === "/api/stats") return send(res, 200, getStats(store));
      if (url.pathname === "/api/v1/export.csv" || url.pathname === "/api/v1/export.json") {
        const e = await buildExport(store, argsFrom(url));
        if (url.pathname.endsWith(".json")) return send(res, 200, { dataset: e.dataset, columns: e.columns, rows: e.rows, attribution: e.source.attribution });
        return send(res, 200, e.csv, "text/csv; charset=utf-8", { "Content-Disposition": 'attachment; filename="food-' + e.dataset + '.csv"' });
      }
      let p = url.pathname === "/" ? "/index.html" : url.pathname;
      const file = pnorm(join(PUBLIC_DIR, p));
      if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: "Forbidden" });
      try {
        const buf = await readFile(file);
        return send(res, 200, buf, TYPES[extname(file)] || "application/octet-stream");
      } catch { return send(res, 404, { error: "Not found" }); }
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT || 3104);
  const host = process.env.HOST || (process.env.WEBSITE_SITE_NAME ? "0.0.0.0" : "127.0.0.1");
  const store = loadStore();
  console.log("Loaded " + store.recalls.length + " food recalls, " + store.prices.products.length + " price products, " + store.foods.length + " CNF foods in " + store.loadMs + " ms");
  createServer(store).listen(port, host, () => {
    console.log("Demo:       http://localhost:" + port + "/");
    console.log("MCP server: http://localhost:" + port + "/mcp");
  });
}
