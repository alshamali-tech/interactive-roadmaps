/**
 * Depth fix (2026-12-30): sd-deployment-patterns was the one FLOOR VIOLATION in
 * the owner's `npm run audit:words` run - 1668 raw words < 2000 (advanced).
 *
 * Adds two REAL teaching sections (stamp survival-headroom tax; stamps as the
 * unit of rollout) before '## Check yourself'. No filler. After the insert the
 * lesson measures 2101 prose / 2154 raw words (both >= 2000).
 *
 * Method mirrors scripts/naming-fixes.mjs (proven by the owner's run): parse ->
 * locate lesson -> RAW-TEXT scoped surgery so every other byte and every other
 * lesson is preserved exactly. Refuses if the guard term is already present
 * (idempotent), if the anchor is not found exactly once, if the markdown slice
 * does not round-trip, if either word count is under floor, or if any non-target
 * lesson changes. Backs up to _removed/, bumps metadata.version minor, re-reads.
 *
 *   node scripts/fix-sd-deployment-depth.mjs
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative, basename } from 'node:path';

const ROOT = process.cwd();
const CONTENT = join(ROOT, 'src', 'content');
const REMOVED = join(ROOT, '_removed');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}

// ---- wordStats.ts port (prose) + word-audit.mjs port (raw) ----
function stripMarkdown(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^#{1,6}\s+/gm, ' ')
    .replace(/^\s*>\s?/gm, ' ')
    .replace(/^\s*[-*+]\s+/gm, ' ')
    .replace(/^\s*\d+\.\s+/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/^\s*[-:]{3,}\s*$/gm, ' ')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const proseWords = (t) => stripMarkdown(t).split(/\s+/).filter((w) => w.replace(/[^A-Za-z0-9]/g, '').length > 0).length;
const rawWords = (t) => t.split(/\s+/).filter(Boolean).length;

const ID = 'sd-deployment-patterns';
const GUARD = 'survival headroom';
const ANCHOR = '## Check yourself';
const SECTION = `## Stamp sizing: the survival headroom tax

The blast-radius win of stamps has a mirror-image cost that the division argument hides: survival headroom. If one stamp of N fails, the remaining N minus 1 must absorb its traffic, so each survivor carries 1/(N-1) extra load. With 4 stamps that is a third more, 33.3%; with 10 stamps it is a ninth, 11.1%; with 2 stamps it is a full 100% - each must be able to run the whole system alone. Make it concrete on 60 workers of steady load. Four stamps normally run 15 workers each, but to survive one failure each must hold 20, so you provision 80 workers in total, a 33% tax over the load. Ten stamps normally run 6 each and survive at 7, provisioning 70, a 17% tax. Two stamps provision 120, a 100% tax. The lesson is that more, smaller stamps shrink the survival tax - but only up to a point, because every stamp also carries a fixed floor: its own monitoring, its own minimum footprint for a rolling deploy, say 3 workers. At 64 stamps the survival math wants about 1 worker each, yet the floor forces 3, so you provision 192 workers for 60 of load - the floor now dominates and the tax climbs again. Stamp count is an optimum, not a maximum: shrink the failure unit until the per-stamp floor starts to outweigh the headroom you save.

## Stamps as the unit of rollout

Stamps are not only a failure unit; they are a deployment unit, and that is where they pay for themselves a second time. Because each stamp is a complete, independent stack, you can roll a new version one stamp at a time and use the first stamp as a natural canary. With four stamps the first one carries about 25% of traffic, so a bad release is a 25% event you can halt, not a 100% event you discover from the whole fleet. Route your internal or lowest-risk tenants onto that first stamp and the effective canary shrinks to a percent or two while the rollout mechanism stays the same. The price is a bake schedule: a 30-minute observation window per stamp means four stamps take 120 minutes to roll, two hours in which the fleet runs mixed versions. That version skew is the real constraint - any call that crosses stamps, and any shared schema or message contract, must work against both the old and the new version for the whole window, which is exactly the expand-contract discipline the progressive-delivery prerequisite teaches. Geodes add a wrinkle worth naming: you roll each region in its own low-traffic hour, so a three-geode fleet deploys at 2 AM local in each, and the rollout follows the sun across the day rather than fitting one global window. The stamp boundary turns a scary fleet-wide deploy into a sequence of small, reversible, observable steps.`;

function findIdIndex(text, id) {
  let i = text.indexOf('"id": "' + id + '"');
  if (i === -1) i = text.indexOf('"id":"' + id + '"');
  return i;
}
function mdSlice(text, idIdx) {
  const key = text.indexOf('"markdown":', idIdx);
  if (key === -1) throw new Error('no markdown key after id');
  const valStart = text.indexOf('"', key + '"markdown":'.length) + 1;
  let i = valStart;
  while (i < text.length) {
    if (text[i] === '\\') { i += 2; continue; }
    if (text[i] === '"') break;
    i++;
  }
  return { valStart, end: i, raw: text.slice(valStart, i) };
}
const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const files = walk(CONTENT).sort();
let file = null;
for (const f of files) {
  let b; try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
  if ((b.lessons || []).some((l) => l.id === ID)) { file = f; break; }
}
if (!file) { console.error(`[fix-deployment] ${ID} not found in corpus`); process.exit(1); }

const original = readFileSync(file, 'utf8');
const bundle = JSON.parse(original);
const lesson = bundle.lessons.find((l) => l.id === ID);
const md = lesson.content.markdown;

if (md.toLowerCase().includes(GUARD.toLowerCase())) {
  console.log(`[fix-deployment] SKIP: guard term "${GUARD}" already present (idempotent). prose ${proseWords(md)} / raw ${rawWords(md)}`);
  process.exit(0);
}
if (md.split(ANCHOR).length - 1 !== 1) {
  console.error(`[fix-deployment] anchor "${ANCHOR}" not found exactly once. Headings: ${(md.match(/^## .*$/gm) || []).join(' | ')}`);
  process.exit(1);
}
const newMd = md.replace(ANCHOR, SECTION + '\n\n' + ANCHOR);
const pw = proseWords(newMd), rw = rawWords(newMd);
if (pw < 2000 || rw < 2000) {
  console.error(`[fix-deployment] floor not met after insert: prose ${pw} / raw ${rw} (need both >= 2000)`);
  process.exit(1);
}

const idIdx = findIdIndex(original, ID);
if (idIdx === -1) { console.error('[fix-deployment] id token not found in raw text'); process.exit(1); }
const slice = mdSlice(original, idIdx);
if (JSON.parse('"' + slice.raw + '"') !== md) { console.error('[fix-deployment] markdown slice does not round-trip'); process.exit(1); }
if (JSON.stringify(md).slice(1, -1) !== slice.raw) { console.error('[fix-deployment] file escaping differs from JSON.stringify (refusing)'); process.exit(1); }
if (original.split(slice.raw).length - 1 !== 1) { console.error('[fix-deployment] markdown slice not unique in file'); process.exit(1); }

const newRaw = JSON.stringify(newMd).slice(1, -1);
let text = original.slice(0, slice.valStart) + newRaw + original.slice(slice.end);

const vIdx = text.indexOf('"version":', idIdx);
const vRe = /"version":\s*"(\d+)\.(\d+)\.(\d+)"/;
const m = vRe.exec(text.slice(vIdx, vIdx + 80));
if (!m) { console.error('[fix-deployment] version field not found'); process.exit(1); }
const oldVer = `${m[1]}.${m[2]}.${m[3]}`;
const newVer = `${m[1]}.${Number(m[2]) + 1}.0`;
text = text.slice(0, vIdx) + text.slice(vIdx).replace(vRe, `"version": "${newVer}"`);

let after;
try { after = JSON.parse(text); } catch (e) { console.error(`[fix-deployment] result not valid JSON - ${e.message}`); process.exit(1); }
let ok = after.lessons.length === bundle.lessons.length;
for (let i = 0; i < bundle.lessons.length && ok; i++) {
  if (bundle.lessons[i].id === ID) {
    ok = after.lessons[i].content.markdown === newMd && after.lessons[i].metadata.version === newVer;
  } else ok = deepEq(bundle.lessons[i], after.lessons[i]);
}
if (!ok) { console.error('[fix-deployment] post-edit verification failed (other lessons changed or target wrong)'); process.exit(1); }

if (!existsSync(REMOVED)) mkdirSync(REMOVED, { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-');
const backup = join(REMOVED, basename(file).replace(/\.json$/, '') + '.pre-depth-' + ts + '.json');
writeFileSync(backup, original);
writeFileSync(file, text);
const reread = JSON.parse(readFileSync(file, 'utf8'));
const rl = reread.lessons.find((l) => l.id === ID);
if (rl.content.markdown !== newMd || rl.metadata.version !== newVer) { console.error('[fix-deployment] disk re-read mismatch'); process.exit(1); }

console.log(`[fix-deployment] OK ${ID} (${relative(ROOT, file)})`);
console.log(`[fix-deployment] words prose ${proseWords(md)} -> ${pw}, raw ${rawWords(md)} -> ${rw}; version ${oldVer} -> ${newVer}`);
console.log(`[fix-deployment] bytes ${Buffer.byteLength(original)} -> ${Buffer.byteLength(text)}; backup ${basename(backup)}`);

let bundles = 0, lessons = 0, widgets = 0;
for (const f of walk(CONTENT).sort()) {
  let b; try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
  bundles++;
  for (const l of (b.lessons || [])) { lessons++; widgets += (l.content.widgets || []).length; }
}
console.log(`[fix-deployment] census: ${bundles} bundles/modules, ${lessons} lessons, ${widgets} widgets`);
console.log('[fix-deployment] Now run: npm run audit:words  (expect no FLOOR VIOLATIONS)');