// JSON-RPC 2.0 handler for the Model Context Protocol (tools only). Used by the HTTP and stdio transports.
import { TOOLS, publicTools } from "./tools.mjs";

export const SERVER_INFO = { name: "canadian-food-safety", title: "Canadian Food & Safety", version: "1.0.0" };
const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const err = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function handleRpc(store, msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return err(msg && msg.id, -32600, "Invalid Request");
  const isNotification = msg.id === undefined || msg.id === null;
  const { id, method, params = {} } = msg;
  switch (method) {
    case "initialize": {
      const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[0];
      return ok(id, {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "Read-only Canadian food data: CFIA food recalls and allergy alerts (Recalls and Safety Alerts, Open Government Licence – Canada), Health Canada Canadian Nutrient File (Open Government Licence – Canada), Open Food Facts packaged products (ODbL), and Statistics Canada monthly average retail food prices (Table 18-10-0245-01, Statistics Canada Open Licence). Call tools instead of guessing, cite dates and sources, and point people to the official recall notice. Not medical or dietary advice."
      });
    }
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: publicTools() });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return err(id, -32602, "Unknown tool: " + params.name);
      try {
        const data = await tool.handler(store, params.arguments || {});
        return ok(id, { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data, isError: false });
      } catch (e) {
        return ok(id, { content: [{ type: "text", text: "Error: " + e.message }], isError: true });
      }
    }
    default:
      return isNotification ? null : err(id, -32601, "Method not found: " + method);
  }
}

export async function handlePayload(store, payload) {
  if (Array.isArray(payload)) {
    const out = (await Promise.all(payload.map((m) => handleRpc(store, m)))).filter(Boolean);
    return out.length ? out : null;
  }
  return handleRpc(store, payload);
}
