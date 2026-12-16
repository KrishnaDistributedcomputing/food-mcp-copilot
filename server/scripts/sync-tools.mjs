// Writes copilot-agent/appPackage/mcp-tools.json from the server's tool definitions so they never drift.
import { writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { publicTools } from "../src/tools.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const target = join(root, "copilot-agent", "appPackage", "mcp-tools.json");
await writeFile(target, JSON.stringify({ tools: publicTools() }, null, 2) + "\n");
console.log("Wrote " + publicTools().length + " tools to " + target);
