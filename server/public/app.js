// Browser demo: every query is a real MCP tools/call against /mcp.
let rpcId = 0;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (n == null ? "–" : "$" + Number(n).toFixed(2));
const chg = (n) => (n == null ? "–" : (n > 0 ? "+" : "") + n + "%");
async function callTool(name, args) {
  const body = { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } };
  const res = await fetch("/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(body) });
  const json = await res.json();
  $("#rpc-log").textContent = "→ " + JSON.stringify(body, null, 2) + "\n\n← " + JSON.stringify(json, null, 2).slice(0, 6000);
  if (json.error) throw new Error(json.error.message);
  if (json.result.isError) throw new Error(json.result.content[0].text);
  return json.result.structuredContent;
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v != null));
const fail = (el, e) => { el.innerHTML = '<p class="muted">' + esc(e.message) + "</p>"; };
const table = (head, rows) => '<div class="tablewrap"><table><tr>' + head.map((h) => "<th>" + h + "</th>").join("") + "</tr>" + rows.join("") + "</table></div>";
const cls = (c) => { const n = String(c).replace(/\D/g, "").charAt(0); return n ? '<span class="pill c' + n + '">' + esc(c) + "</span>" : esc(c || "–"); };
const recallRows = (rs) => rs.map((r) => "<tr><td>" + esc(r.last_updated) + '</td><td><a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.title) + "</a>" + (r.archived ? ' <span class="muted">(archived)</span>' : "") + "</td><td>" + esc(r.issue || "–") + (r.allergens.length ? "<br>" + r.allergens.map((a) => '<span class="pill">' + esc(a) + "</span>").join("") : "") + "</td><td>" + esc(r.hazard_type) + "</td><td>" + cls(r.recall_class) + "</td></tr>");
const qs = (o) => new URLSearchParams(clean(o)).toString();

document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
}));

async function recalls(e) {
  e && e.preventDefault(); const el = $("#recalls-out"); el.textContent = "Loading…";
  const a = clean({ query: $("#r-q").value, hazard_type: $("#r-hz").value, recall_class: $("#r-cl").value, limit: 25 });
  $("#r-csv").href = "/api/v1/export.csv?" + qs({ dataset: "recalls", ...a, limit: 1000 });
  try { const r = await callTool("search_food_recalls", a); el.innerHTML = '<p class="muted">' + r.total_matches + " matching food recalls · latest update in data " + esc(r.latest_update_in_data) + "</p>" + table(["Last updated", "Recall", "Issue", "Hazard", "Class"], recallRows(r.results)); } catch (x) { fail(el, x); }
}
async function allergy(e) {
  e && e.preventDefault(); const el = $("#allergy-out"); el.textContent = "Loading…";
  const a = clean({ allergen: $("#a-al").value, days: Number($("#a-days").value) || 60, limit: 50 });
  $("#a-csv").href = "/api/v1/export.csv?" + qs({ dataset: "allergy_alerts", ...a, limit: 1000 });
  try { const r = await callTool("recent_allergy_alerts", a); el.innerHTML = '<p class="muted">' + r.total_alerts + " allergy alerts from " + esc(r.window.since) + " to " + esc(r.window.until) + " · " + Object.entries(r.by_allergen).map(([k, v]) => esc(k) + " " + v).join(", ") + "</p>" + table(["Last updated", "Recall", "Issue", "Hazard", "Class"], recallRows(r.results)); } catch (x) { fail(el, x); }
}
async function nutrition(e) {
  e && e.preventDefault(); const el = $("#nut-out"); el.textContent = "Loading…"; $("#nut-detail").innerHTML = "";
  try { const r = await callTool("search_nutrition", { query: $("#n-q").value || "lentils", limit: 15 });
    el.innerHTML = '<p class="muted">' + r.total + " foods in the Canadian Nutrient File. Select one for nutrients (live from Health Canada).</p>" + table(["CNF code", "Food"], r.results.map((f) => '<tr class="click" data-code="' + f.food_code + '"><td>' + f.food_code + "</td><td>" + esc(f.food_description) + "</td></tr>"));
    el.querySelectorAll("tr.click").forEach((tr) => tr.addEventListener("click", () => nutrients(tr.dataset.code)));
  } catch (x) { fail(el, x); }
}
async function nutrients(code) {
  const el = $("#nut-detail"); el.textContent = "Loading nutrients…";
  try { const r = await callTool("get_food_nutrients", { food_code: Number(code) });
    el.innerHTML = '<div class="card"><h3>' + esc(r.food_description) + '</h3><p class="muted">Per 100 g · <a href="' + esc(r.source_url) + '" target="_blank" rel="noopener">Health Canada CNF page</a> · <a class="dl" href="/api/v1/export.csv?dataset=nutrients&food_code=' + r.food_code + '">Download CSV</a></p>' + table(["Nutrient", "Per 100 g", "Unit"], r.nutrients.map((n) => "<tr><td>" + esc(n.nutrient) + "</td><td>" + n.per_100g + "</td><td>" + esc(n.unit) + "</td></tr>")) + "</div>";
  } catch (x) { fail(el, x); }
}
async function product(e) {
  e && e.preventDefault(); const el = $("#prod-out"); el.textContent = "Loading from Open Food Facts…";
  const v = $("#p-q").value.trim() || "peanut butter";
  const a = /^\d{8,14}$/.test(v) ? { barcode: v } : { query: v, canada_only: $("#p-ca").checked, limit: 5 };
  try { const r = await callTool("lookup_product_ingredients", a);
    el.innerHTML = r.products.length ? r.products.map((p) => '<div class="card"><h3>' + esc(p.product_name || "(no name)") + ' <span class="muted">' + esc(p.brands || "") + " " + esc(p.quantity || "") + '</span></h3><p class="muted">Barcode ' + esc(p.barcode) + ' · <a href="' + esc(p.url) + '" target="_blank" rel="noopener">Open Food Facts</a></p><p><b>Ingredients:</b> ' + esc(p.ingredients || "not listed") + "</p><p><b>Allergens:</b> " + (p.allergens.map((x) => '<span class="pill">' + esc(x) + "</span>").join("") || "none listed") + " <b>May contain:</b> " + (esc(p.traces.join(", ")) || "none listed") + "</p><p><b>Per 100 g:</b> " + Object.entries(p.nutrition_per_100g).filter(([, x]) => x != null).map(([k, x]) => esc(k.replace(/_/g, " ")) + " " + x).join(" · ") + "</p>" + (p.recalls_mentioning_brand.length ? "<p><b>Recalls mentioning this brand (check each notice):</b><br>" + p.recalls_mentioning_brand.map((x) => esc(x.last_updated) + ' <a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.title) + "</a>").join("<br>") + "</p>" : "") + "</div>").join("") : '<p class="muted">' + esc(r.note) + "</p>";
  } catch (x) { fail(el, x); }
}
async function prices(e) {
  e && e.preventDefault(); const el = $("#prices-out"); el.textContent = "Loading…";
  const a = clean({ query: $("#pr-q").value, geography: $("#pr-geo").value, limit: 120 });
  $("#pr-csv").href = "/api/v1/export.csv?" + qs({ dataset: "prices", ...a });
  try { const r = await callTool("search_food_prices", a);
    el.innerHTML = '<p class="muted">Statistics Canada average retail prices, ' + r.total_matches + " products · latest month " + esc(r.latest_month_in_data) + "</p>" + table(["Product", "Place", "Month", "Price", "vs last month", "vs 12 months"], r.results.map((p) => "<tr><td>" + esc(p.product) + "</td><td>" + esc(p.geography) + "</td><td>" + esc(p.month) + "</td><td>" + money(p.price_cad) + "</td><td>" + chg(p.change_vs_previous_month_pct) + "</td><td>" + chg(p.change_vs_12_months_pct) + "</td></tr>"));
    if (!$("#pr-geo").options.length) $("#pr-geo").innerHTML = r.geographies.map((g) => "<option>" + esc(g) + "</option>").join("");
  } catch (x) { fail(el, x); }
}
$("#f-recalls").addEventListener("submit", recalls); $("#f-allergy").addEventListener("submit", allergy);
$("#f-nut").addEventListener("submit", nutrition); $("#f-prod").addEventListener("submit", product); $("#f-prices").addEventListener("submit", prices);
fetch("/health").then((r) => r.json()).then((h) => { $("#stats").innerHTML = h.recalls.toLocaleString("en-CA") + " food recalls (latest " + esc(h.latest_recall_update) + ")<br>" + h.price_products + " food prices to " + esc(h.latest_price_month) + " · " + h.cnf_foods.toLocaleString("en-CA") + " CNF foods"; }).catch(() => {});
recalls(); allergy(); prices();
