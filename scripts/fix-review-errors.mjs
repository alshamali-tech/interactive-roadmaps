/**
 * Depth fix (2026-12-31): the two PROSE-method floor ERRORs from
 * scripts/review-sd-sa.mjs:
 *   - system-design/sd-edge-patterns   prose 1969 < 2000 (advanced)
 *   - system-design/sd-case-crawler    prose 1990 < 2000 (advanced)
 * (Both already pass the RAW method; the prose method strips code/links/lists,
 *  so it is the stricter of the two and the one the review flags.)
 *
 * Adds ONE real teaching section to each lesson. No filler. Method mirrors
 * scripts/fix-sd-deployment-depth.mjs (proven by the owner's run): parse ->
 * locate lesson -> RAW-TEXT scoped surgery so every other byte and every other
 * lesson is preserved exactly. Refuses if the guard term is already present
 * (idempotent), if the markdown slice does not round-trip or is not unique, if
 * either word count is under floor after the insert, or if any non-target lesson
 * changes. Backs up to _removed/, bumps metadata.version minor, re-reads disk.
 *
 *   node scripts/fix-review-errors.mjs
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative, basename } from 'node:path';

const ROOT = process.cwd();
const CONTENT = join(ROOT, 'src', 'content');
const REMOVED = join(ROOT, '_removed');
const FLOOR = 2000;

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

const TARGETS = [
  {
    id: 'sd-edge-patterns',
    guard: 'the edge stops paying',
    section: `## The egress bill: when the edge stops paying

Edge compute is not free, and the cache hit ratio is the lever that decides whether it pays. Every request served from an edge cache avoids an origin round trip and, more importantly, avoids origin egress - the per-gigabyte charge that dominates a media or API bill at scale. Push the hit ratio from 80% to 95% and origin egress falls by roughly three quarters, because the misses, not the hits, are what you pay to ship out of the origin region. That is why request coalescing matters so much: when a thousand concurrent requests miss on the same cold object, collapsing them into a single origin fetch turns a thousand egress charges and a thundering herd into one. The edge stops paying when the content is uncacheable - personalized, signed, or rapidly changing - because every request is a miss and you now pay both the edge execution cost and the full origin egress, plus the latency of the extra hop. The discipline is to split the response: cache the public shell at the edge and fetch only the small personalized fragment from origin, so the expensive bytes stay cached and the cheap bytes stay dynamic. Measure the hit ratio and the egress line together; an edge tier that does not move the egress bill is just latency theater.`,
  },
  {
    id: 'sd-case-crawler',
    guard: 'spider trap',
    section: `## Spider traps and the URL normalization budget

A crawler frontier does not only face a finite web; it faces adversarial and accidental infinity. A spider trap is a site that generates unbounded distinct URLs - a calendar with a next-month link forever, a session id embedded in every path, a faceted search whose filter combinations multiply without end - and a naive frontier will chase it until the crawl budget is exhausted on one host. The defense is a URL normalization budget spent before dedup: strip tracking parameters, collapse session ids, resolve redirects to the canonical host, and cap the depth and the query-parameter cardinality accepted per host. Normalization is what makes the seen-set meaningful, because http and https, trailing slashes, and default ports otherwise look like distinct pages and inflate the frontier with duplicates. Pair it with a per-host path-diversity limit: if one host contributes an outsized share of newly discovered URLs whose paths differ only in a numeric segment, treat it as a trap and throttle. The goal is to spend the crawl budget on distinct content, not on the combinatorial exhaust of a single misconfigured site.`,
  },
];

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
const ANCHOR = '## Check yourself';

const files = walk(CONTENT).sort();
const backups = [];
let applied = 0, skipped = 0, errors = 0;

for (const target of TARGETS) {
  const { id, guard, section } = target;
  let file = null;
  for (const f of files) {
    let b; try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
    if ((b.lessons || []).some((l) => l.id === id)) { file = f; break; }
  }
  if (!file) { console.error(`[fix-review] ERROR ${id}: not found in corpus`); errors++; continue; }

  const original = readFileSync(file, 'utf8');
  const bundle = JSON.parse(original);
  const lesson = bundle.lessons.find((l) => l.id === id);
  const md = lesson.content.markdown;

  if (md.toLowerCase().includes(guard.toLowerCase())) {
    console.log(`[fix-review] SKIP ${id}: guard "${guard}" already present (idempotent). prose ${proseWords(md)} / raw ${rawWords(md)}`);
    skipped++; continue;
  }
  // Insert before '## Check yourself' when present exactly once; else append at end.
  const anchorCount = md.split(ANCHOR).length - 1;
  const newMd = anchorCount === 1 ? md.replace(ANCHOR, section + '\n\n' + ANCHOR) : md + '\n\n' + section;
  const pw = proseWords(newMd), rw = rawWords(newMd);
  if (pw < FLOOR || rw < FLOOR) {
    console.error(`[fix-review] ERROR ${id}: floor not met after insert: prose ${pw} / raw ${rw} (need both >= ${FLOOR})`);
    errors++; continue;
  }

  const idIdx = findIdIndex(original, id);
  if (idIdx === -1) { console.error(`[fix-review] ERROR ${id}: id token not found in raw text`); errors++; continue; }
  const slice = mdSlice(original, idIdx);
  if (JSON.parse('"' + slice.raw + '"') !== md) { console.error(`[fix-review] ERROR ${id}: markdown slice does not round-trip`); errors++; continue; }
  if (JSON.stringify(md).slice(1, -1) !== slice.raw) { console.error(`[fix-review] ERROR ${id}: file escaping differs from JSON.stringify (refusing)`); errors++; continue; }
  if (original.split(slice.raw).length - 1 !== 1) { console.error(`[fix-review] ERROR ${id}: markdown slice not unique in file`); errors++; continue; }

  const newRaw = JSON.stringify(newMd).slice(1, -1);
  let text = original.slice(0, slice.valStart) + newRaw + original.slice(slice.end);

  const vIdx = text.indexOf('"version":', idIdx);
  const vRe = /"version":\s*"(\d+)\.(\d+)\.(\d+)"/;
  const m = vRe.exec(text.slice(vIdx, vIdx + 80));
  if (!m) { console.error(`[fix-review] ERROR ${id}: version field not found`); errors++; continue; }
  const oldVer = `${m[1]}.${m[2]}.${m[3]}`;
  const newVer = `${m[1]}.${Number(m[2]) + 1}.0`;
  text = text.slice(0, vIdx) + text.slice(vIdx).replace(vRe, `"version": "${newVer}"`);

  let after;
  try { after = JSON.parse(text); } catch (e) { console.error(`[fix-review] ERROR ${id}: result not valid JSON - ${e.message}`); errors++; continue; }
  let ok = after.lessons.length === bundle.lessons.length;
  for (let i = 0; i < bundle.lessons.length && ok; i++) {
    if (bundle.lessons[i].id === id) {
      ok = after.lessons[i].content.markdown === newMd && after.lessons[i].metadata.version === newVer;
    } else ok = deepEq(bundle.lessons[i], after.lessons[i]);
  }
  if (!ok) { console.error(`[fix-review] ERROR ${id}: post-edit verification failed (other lessons changed or target wrong)`); errors++; continue; }

  if (!existsSync(REMOVED)) mkdirSync(REMOVED, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = join(REMOVED, basename(file).replace(/\.json$/, '') + '.pre-review-' + ts + '.json');
  writeFileSync(backup, original);
  backups.push(basename(backup));
  writeFileSync(file, text);
  const reread = JSON.parse(readFileSync(file, 'utf8'));
  const rl = reread.lessons.find((l) => l.id === id);
  if (rl.content.markdown !== newMd || rl.metadata.version !== newVer) { console.error(`[fix-review] ERROR ${id}: disk re-read mismatch`); errors++; continue; }

  console.log(`[fix-review] OK ${id} (${relative(ROOT, file)}) prose ${proseWords(md)} -> ${pw}, raw ${rawWords(md)} -> ${rw}; version ${oldVer} -> ${newVer}; bytes ${Buffer.byteLength(original)} -> ${Buffer.byteLength(text)}`);
  applied++;
}

let bundles = 0, lessons = 0, widgets = 0;
for (const f of walk(CONTENT).sort()) {
  let b; try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
  bundles++;
  for (const l of (b.lessons || [])) { lessons++; widgets += (l.content.widgets || []).length; }
}
console.log(`[fix-review] applied ${applied}, skipped ${skipped}, errors ${errors}; backups: ${backups.join(', ') || 'none'}`);
console.log(`[fix-review] census: ${bundles} bundles/modules, ${lessons} lessons, ${widgets} widgets`);
console.log('[fix-review] Now run: node scripts/review-sd-sa.mjs  (expect 0 ERROR) and npm run audit:words');
if (errors > 0) process.exit(1);
