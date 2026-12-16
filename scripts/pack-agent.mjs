// Cross-platform packer: fills placeholders from copilot-agent/env/.env.local (or .env.prod) and writes copilot-agent/build/appPackage.zip.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { execFileSync } from "node:child_process";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const agent = join(root, "copilot-agent");
const envFile = [join(agent, "env", ".env.local"), join(agent, "env", ".env.prod")].find(existsSync);
const vars = {};
for (const l of readFileSync(envFile, "utf8").split(/\r?\n/)) { const m = l.match(/^\s*([A-Z_]+)=(.*)$/); if (m) vars[m[1]] = m[2]; }
if (!vars.TEAMS_APP_ID) throw new Error("Set TEAMS_APP_ID in " + envFile);
execFileSync(process.execPath, [join(root, "server", "scripts", "sync-tools.mjs")], { stdio: "inherit" });
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const now = new Date(); const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1); const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
const entries = [];
for (const name of readdirSync(join(agent, "appPackage")).sort()) {
  let buf = readFileSync(join(agent, "appPackage", name));
  if (name.endsWith(".json")) {
    let text = buf.toString("utf8");
    for (const [k, v] of Object.entries(vars)) text = text.split("$" + "{{" + k + "}}").join(v);
    const left = text.match(/\$\{\{([A-Z_]+)\}\}/); if (left) throw new Error("Unfilled placeholder " + left[1] + " in " + name);
    JSON.parse(text); buf = Buffer.from(text, "utf8");
  }
  entries.push([name, buf]);
}
const parts = [], central = []; let off = 0;
for (const [name, data] of entries) {
  const comp = deflateRawSync(data); const n = Buffer.from(name); const c = crc(data);
  const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt16LE(dosTime, 10); h.writeUInt16LE(dosDate, 12); h.writeUInt32LE(c, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10); cd.writeUInt16LE(dosTime, 12); cd.writeUInt16LE(dosDate, 14); cd.writeUInt32LE(c, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(off, 42);
  parts.push(h, n, comp); central.push(cd, n); off += 30 + n.length + comp.length;
}
const cdBuf = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(off, 16);
mkdirSync(join(agent, "build"), { recursive: true });
const out = join(agent, "build", "appPackage.zip");
writeFileSync(out, Buffer.concat([...parts, cdBuf, end]));
console.log("Wrote " + out + " (" + entries.length + " files) using " + envFile);
