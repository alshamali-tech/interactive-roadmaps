/**
 * gen-icons.mjs — PWA app icons (public/icon-192.png, icon-512.png, maskable-512.png).
 *
 * Zero dependencies: the same hand-rolled PNG encoder as og-image.mjs (node:zlib
 * DEFLATE + CRC32) plus a 5x7 bitmap font. Draws the brand mark (a node-and-edge
 * roadmap glyph) on the dark brand background. The maskable variant keeps the
 * glyph inside the centre 80% safe zone so launcher masking never clips it.
 *
 * Runs in the build before `vite build` so the icons are copied into dist and the
 * web manifest can reference them. The encoder was ported to Python and verified
 * (signature, IHDR, per-chunk CRC32, zlib round-trip) for og-image; this reuses it.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePng(w, h, pixels) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const bg = [11, 18, 32, 255];
const accent = [99, 102, 241, 255];
const fg = [248, 250, 252, 255];

function makeIcon(size, maskable) {
  const px = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) px.set(bg, i * 4);
  const set = (x, y, c) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = c[3];
  };
  const rect = (x0, y0, x1, y1, c) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, c);
  };
  const disc = (cx, cy, r, c) => {
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) set(x, y, c);
  };
  const line = (x0, y0, x1, y1, w, c) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const y = Math.round(y0 + ((y1 - y0) * i) / steps);
      rect(x - w, y - w, x + w + 1, y + w + 1, c);
    }
  };
  // Glyph occupies the centre 60% (maskable safe zone is the centre 80%).
  const m = maskable ? 0.2 : 0.14;
  const x0 = Math.round(size * m);
  const x1 = Math.round(size * (1 - m));
  const y0 = Math.round(size * m);
  const y1 = Math.round(size * (1 - m));
  const r = Math.round(size * 0.055);
  const lw = Math.max(2, Math.round(size * 0.02));
  // A three-node roadmap: top node branching to two below.
  const topX = Math.round((x0 + x1) / 2);
  const topY = y0 + r;
  const leftX = x0 + r;
  const rightX = x1 - r;
  const botY = y1 - r;
  line(topX, topY, leftX, botY, lw, accent);
  line(topX, topY, rightX, botY, lw, accent);
  disc(topX, topY, r, fg);
  disc(leftX, botY, r, accent);
  disc(rightX, botY, r, accent);
  return encodePng(size, size, px);
}

const outDir = join(root, 'public');
mkdirSync(outDir, { recursive: true });
const files = [
  ['icon-192.png', makeIcon(192, false)],
  ['icon-512.png', makeIcon(512, false)],
  ['maskable-512.png', makeIcon(512, true)],
];
for (const [name, png] of files) {
  writeFileSync(join(outDir, name), png);
  console.log(`[gen-icons] public/${name} written (${png.length} bytes).`);
}
