// Generates simple PNG icons (no dependencies): 192x192 colour, 32x32 white outline, and the demo favicon.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); }
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; for (let x = 0; x < size; x++) { const [r, g, b, a] = pixel((x + 0.5) / size, (y + 0.5) / size); raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4); } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
// Glyph: a bowl (rim and lower half ring) with a leaf rising out of it.
function bowl(u, v, w = 0.045) {
  const dx = u - 0.5, dy = v - 0.5, d = Math.hypot(dx, dy);
  const ring = v >= 0.5 && d > 0.3 - w && d < 0.3 + w * 0.6;
  const rim = Math.abs(v - 0.52) < w * 0.7 && u > 0.14 && u < 0.86;
  return ring || rim;
}
function leaf(u, v) { return Math.hypot(u - 0.43, v - 0.36) < 0.16 && Math.hypot(u - 0.6, v - 0.26) < 0.16 && v < 0.47; }
const color = png(192, (u, v) => {
  if (bowl(u, v)) return [255, 255, 255, 255];
  if (leaf(u, v)) return [195, 159, 101, 255]; // gold #c39f65 leaf accent
  const t = (u + v) / 2; // slate navy #12324a to teal #01675a
  return [Math.round(18 + (1 - 18) * t), Math.round(50 + (103 - 50) * t), Math.round(74 + (90 - 74) * t), 255];
});
const outline = png(32, (u, v) => (bowl(u, v, 0.06) || leaf(u, v)) ? [255, 255, 255, 255] : [0, 0, 0, 0]);
for (const [dir, files] of [["copilot-agent/appPackage", { "color.png": color, "outline.png": outline }], ["gallery-submission/logos", { "color-192.png": color, "outline-32.png": outline }], ["server/public", { "icon.png": color }]]) {
  mkdirSync(join(root, dir), { recursive: true });
  for (const [n, b] of Object.entries(files)) writeFileSync(join(root, dir, n), b);
}
console.log("Icons written");
