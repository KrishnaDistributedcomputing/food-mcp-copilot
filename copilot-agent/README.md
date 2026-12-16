# Copilot app package

`appPackage/` holds the Microsoft 365 Copilot declarative agent with the remote MCP server action (RemoteMCPServer, no auth).

1. Copy `env/.env.prod` to `env/.env.local` (hosted Azure service) or fill `env/.env.local.sample`.
2. Run `scripts\pack-agent.ps1` (Windows) or `node scripts/pack-agent.mjs` (any OS). It refreshes `mcp-tools.json` from the server and writes `build/appPackage.zip`.
3. In Teams: Apps > Manage your apps > Upload an app > Upload a custom app, and pick the zip. Your tenant must allow custom app upload.
