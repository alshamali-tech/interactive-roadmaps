/**
 * Vendor the Pyodide runtime assets into public/pyodide/ so Python labs run
 * entirely from our own origin — never from a CDN at runtime (the supply-chain
 * lesson from the WebLLM fix). The loader itself is the pinned npm dependency
 * bundled by Vite; these are the data/assets it loads via indexURL.
 *
 * Copies ONLY the core files needed for stdlib Python (no third-party wheels):
 *   pyodide.asm.mjs, pyodide.asm.wasm, python_stdlib.zip, pyodide-lock.json
 *
 * They come from the SAME installed package as the bundled loader, so the
 * loader's checkAPIVersion (loader version === core version) always passes.
 *
 * Run automatically by `npm run dev` and `npm run build`, and on demand by
 * `npm run pyodide:assets`. Each file is guarded against Cloudflare Pages'
 * 25 MiB per-file limit. Idempotent: re-running just re-copies.
 */
import { copyFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PKG_DIR = dirname(require.resolve('pyodide/package.json'));
const OUT = join(process.cwd(), 'public', 'pyodide');
const FILES = ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
const CF_LIMIT = 25 * 1024 * 1024; // Cloudflare Pages max single-file size (25 MiB).

mkdirSync(OUT, { recursive: true });

let total = 0;
for (const name of FILES) {
  const src = join(PKG_DIR, name);
  if (!existsSync(src)) {
    console.error(`[gen-pyodide] MISSING ${name} in ${PKG_DIR} — run \`npm install\` first.`);
    process.exit(1);
  }
  const size = statSync(src).size;
  if (size >= CF_LIMIT) {
    console.error(`[gen-pyodide] ${name} is ${size} bytes (>= 25 MiB Cloudflare limit) — refusing.`);
    process.exit(1);
  }
  copyFileSync(src, join(OUT, name));
  total += size;
  console.log(`[gen-pyodide] ${name}  ${(size / 1e6).toFixed(2)} MB`);
}
console.log(`[gen-pyodide] vendored ${FILES.length} files, ${(total / 1e6).toFixed(2)} MB -> public/pyodide/`);
