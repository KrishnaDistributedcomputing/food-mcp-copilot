# Canadian Food & Safety for Microsoft 365 Copilot

A read-only MCP (Model Context Protocol) server that brings Canadian public food data into Microsoft 365 Copilot: food recalls and allergy alerts, nutrients in common foods, packaged product ingredients and allergens, and food prices.

- **Live service:** https://food-mcp-kvenk.azurewebsites.net/ (browser demo)
- **MCP endpoint:** https://food-mcp-kvenk.azurewebsites.net/mcp (Streamable HTTP, POST JSON-RPC, no sign-in)
- **Health:** https://food-mcp-kvenk.azurewebsites.net/health
- **Product page:** https://krishnadistributedcomputing.github.io/copilot-connection-gallery-pages/food-data-safety.html

Created by Krishna. Not a Government of Canada service, and not medical, dietary or allergy advice.

## Data sources and licences

| Area | Source | How it is used | Licence and attribution |
|---|---|---|---|
| Food recalls and allergy alerts | [Recalls and Safety Alerts](https://open.canada.ca/data/en/dataset/d38de914-c94c-429b-8ab1-8776c31643e3), Health Canada and the Canadian Food Inspection Agency ([HCRSAMOpenData.json](https://recalls-rappels.canada.ca/sites/default/files/opendata-donneesouvertes/HCRSAMOpenData.json)) | Food records (CFIA or category Food) pre-indexed into \`server/data/recalls.json\` | [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). "Contains information licensed under the Open Government Licence – Canada." |
| Nutrition | [Canadian Nutrient File](https://open.canada.ca/data/dataset/1b6139bd-ed7e-4043-bc28-ff00e10f3109), Health Canada ([CNF API](https://food-nutrition.canada.ca/api/canadian-nutrient-file/)) | Food list pre-indexed; nutrient values fetched live and cached for 6 hours | Open Government Licence – Canada |
| Packaged products | [Open Food Facts](https://world.openfoodfacts.org/data) API | Fetched live by barcode or name, cached for 1 hour | [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/); contents under the Database Contents Licence. Volunteer-contributed, so check the label. |
| Food prices | Statistics Canada, [Table 18-10-0245-01](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501) Monthly average retail prices for selected products | 106 food products (the four non-food items are left out) × Canada, 10 provinces, Whitehorse and Yellowknife, from January 2017, pre-indexed into \`server/data/prices.json\` | [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence). "Adapted from Statistics Canada, Table 18-10-0245-01. This does not constitute an endorsement by Statistics Canada of this product." |

The recall data gives a "last updated" date for each notice, not the first publication date, so the tools report and filter on that date.

## MCP tools

Every tool has a human-readable \`title\` and \`annotations: { title, readOnlyHint: true }\`, as Microsoft's federated connector rules require.

| Tool | What it does |
|---|---|
| \`search_food_recalls\` | Search food recalls by product, brand or issue, with hazard type, recall class and date filters |
| \`recent_allergy_alerts\` | Undeclared-allergen recalls in a recent window (default 30 days ending on the latest update), with counts by allergen |
| \`search_nutrition\` | Find Canadian Nutrient File foods and their food codes |
| \`get_food_nutrients\` | Live nutrient values per 100 g, and per serving when one is given |
| \`lookup_product_ingredients\` | Open Food Facts ingredients, allergens, traces, Nutri-Score and nutrition facts by barcode or name, plus recalls whose title mentions the brand |
| \`search_food_prices\` | Average retail price for a month, with month-over-month and 12-month change |
| \`food_price_trends\` | Monthly history for one product, or the latest price across every province (\`geography: "all"\`) |
| \`export_food_csv\` | CSV (up to 1,000 rows) for recalls, allergy alerts, prices, price history, nutrition search or nutrients, with a download link |
| \`get_dataset_info\` | Counts, data refresh time and licences |

## HTTP endpoints

| Path | Purpose |
|---|---|
| \`POST /mcp\` | MCP JSON-RPC: \`initialize\`, \`notifications/initialized\`, \`tools/list\`, \`tools/call\`, \`ping\`. \`GET /mcp\` returns 405 by design. CORS allows any origin. |
| \`GET /health\` | JSON health with record counts and memory use |
| \`GET /api/v1/export.csv?dataset=...\` | CSV download (UTF-8 with BOM) for Excel or Power Query. Same parameters as \`export_food_csv\`. |
| \`GET /api/v1/export.json?dataset=...\` | The same rows as JSON |
| \`GET /api/stats\` | Dataset summary and licences |

Examples:

- https://food-mcp-kvenk.azurewebsites.net/api/v1/export.csv?dataset=allergy_alerts&days=90
- https://food-mcp-kvenk.azurewebsites.net/api/v1/export.csv?dataset=prices&geography=Ontario
- https://food-mcp-kvenk.azurewebsites.net/api/v1/export.csv?dataset=price_history&product=eggs

In Excel: **Data > From Web**, paste one of those links, then **Load**.

## Run it locally

Needs Node 20 or later. No npm packages are needed.

~~~powershell
cd server
npm test              # unit and real-data tests (live CNF and Open Food Facts calls need internet)
npm start             # http://localhost:3104/ and http://localhost:3104/mcp
npm run test:live     # tests the deployed Azure service (set BASE_URL to test another)
npm run fetch-data    # refresh the recall, price and CNF food list snapshots
~~~

On Windows, \`scripts\setup.ps1\`, \`scripts\start.ps1\`, \`scripts\stop.ps1\` and \`scripts\refresh-data.ps1\` do the same. \`.vscode/mcp.json\` adds the local, Azure and stdio servers to VS Code.

## Memory

The service is built to share a small Azure App Service plan. The compact data files are about 3 MB, and nothing large is downloaded at runtime. The Azure instance used about 33 MB RSS right after start and stays well under 150 MB. The live API caches are capped (300 CNF entries, 200 Open Food Facts entries).

## Copilot app package

\`copilot-agent/appPackage\` holds \`manifest.json\` (v1.0.0), \`declarativeAgent.json\`, \`mcpPlugin.json\` (RemoteMCPServer, auth None), \`mcp-tools.json\`, \`color.png\` (192 × 192) and \`outline.png\` (32 × 32, white on transparent).

1. Copy \`copilot-agent/env/.env.prod\` to \`copilot-agent/env/.env.local\`.
2. Run \`node scripts/pack-agent.mjs\` (or \`scripts\pack-agent.ps1\`). It writes \`copilot-agent/build/appPackage.zip\`.
3. In Teams, go to **Apps > Manage your apps > Upload an app > Upload a custom app** and choose the zip. Your tenant must allow custom app upload.

A ready-made package is also on the [Copilot Connection Gallery](https://copilot-connection-gallery-kvenk.azurewebsites.net/).

## Deploy to Azure App Service

~~~powershell
az webapp create -g <group> -p <plan> -n <app> --runtime "NODE:24-lts"
az webapp config set -g <group> -n <app> --startup-file "node src/server.mjs" --always-on true
az webapp config appsettings set -g <group> -n <app> --settings HOST=0.0.0.0 SCM_DO_BUILD_DURING_DEPLOYMENT=false PUBLIC_BASE_URL=https://<app>.azurewebsites.net
# zip the contents of server/ (src, public, data, package.json) with forward-slash paths, then:
az webapp deploy -g <group> -n <app> --src-path food-deploy.zip --type zip
~~~

## Limits

- Recall, price and food-list data are snapshots taken when \`npm run fetch-data\` last ran (see \`/health\`). Statistics Canada publishes prices monthly with about a two-month lag.
- Nutrient values and product data come live from Health Canada and Open Food Facts. If either is slow or down, those tools return an error.
- Open Food Facts search allows only a few requests a minute per server, so repeated name searches may be refused for a short time. Barcode lookups are less limited.
- Brand recall matches in \`lookup_product_ingredients\` are by brand name only, not by barcode or lot.
- This repository has not been submitted to or listed in the Microsoft 365 Copilot connector gallery.

## Licence

Code: MIT. Data: see the table above.
