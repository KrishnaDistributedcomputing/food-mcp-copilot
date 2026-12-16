// stdio transport for local MCP clients (VS Code, MCP Inspector). One JSON-RPC message per line.
import { createInterface } from "node:readline";
import { loadStore } from "./data.mjs";
import { handlePayload } from "./mcp.mjs";

const store = loadStore();
const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n"); return; }
  const out = await handlePayload(store, msg);
  if (out) process.stdout.write(JSON.stringify(out) + "\n");
});
