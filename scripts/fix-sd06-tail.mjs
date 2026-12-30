/**
 * One-shot repair for sd06-case-studies.json (corrupt trailing closers).
 *
 * Diagnosis (from the validator's own output, not guesswork):
 *   JSON.parse fails with "Unexpected non-whitespace character after JSON at
 *   position 194956". That error class means a COMPLETE JSON value ends at
 *   194956 and only garbage follows. validate-content.mjs prints
 *   text[pos-60 .. min(len,pos+25)]; the printed snippet had no trailing '...',
 *   so it ran to EOF: 63 chars => text length 194959 => garbage = last 3 chars
 *   '}]}' and the valid tail ends '...3}}]}}]}}]}' — exactly the 10 closers the
 *   envelope needs (metrics} option} options] props} widget} widgets]
 *   content} lesson} lessons] bundle}).
 *
 * This script does NOT trust that reconstruction: it re-derives the cut point
 * from the live parse error, refuses to cut unless the tail is pure
 * closers/whitespace, parses the prefix BEFORE writing, backs up the original
 * to _removed/, writes the exact original prefix bytes (no re-serialization),
 * then re-reads from disk to prove the fix, and finally censuses the whole
 * corpus so we can confirm 41 bundles / 41 modules / 159 lessons / 330 widgets
 * and see whether the "sd-case-kv" prerequisite warning was only a side effect
 * of sd06 being skipped.
 *
 *   node scripts/fix-sd06-tail.mjs
 *
 * Idempotent: if the file already parses, it changes nothing.
 * Touches exactly one content file (sd06). sd07 is only READ, never written.
 */
import { readFileSync, writeFileSync, copyFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(ROOT, 'src', 'content', 'system-design', 'sd06-case-studies.json');
const CONTENT_DIR = join(ROOT, 'src', 'content');
const MARKER = /\{\{widget:([A-Za-z0-9_-]+)\}\}/g;

const die = (msg) => {
  console.error(`[fix-sd06] ABORT: ${msg}`);
  process.exit(1);
};

/** Same walk rules as validate-content.mjs: recursive, skip '_' entries, .json only. */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}

/** Structural sanity mirroring the pre-flight gate (parse is not enough). */
function checkBundle(bundle, label) {
  const issues = [];
  if (typeof bundle !== 'object' || bundle === null || Array.isArray(bundle)) {
    return [`${label}: top-level JSON is not an object`];
  }
  if (bundle.kind !== 'track-module') issues.push(`${label}: kind !== 'track-module'`);
  if (!bundle.track?.id) issues.push(`${label}: track.id missing`);
  if (!bundle.module?.id) issues.push(`${label}: module.id missing`);
  const lessons = Array.isArray(bundle.lessons) ? bundle.lessons : [];
  if (lessons.length === 0) issues.push(`${label}: no lessons`);
  const seen = new Set();
  for (const [i, lesson] of lessons.entries()) {
    if (!lesson?.id) issues.push(`${label}: lessons.${i} id missing`);
    else if (seen.has(lesson.id)) issues.push(`${label}: duplicate lesson id ${lesson.id}`);
    else seen.add(lesson.id);
    const md = typeof lesson?.content?.markdown === 'string' ? lesson.content.markdown : '';
    if (!md.trim()) issues.push(`${label}: ${lesson?.id} empty markdown`);
    const widgets = Array.isArray(lesson?.content?.widgets) ? lesson.content.widgets : [];
    const markers = new Set([...md.matchAll(MARKER)].map((m) => m[1]));
    const ids = new Set();
    for (const w of widgets) {
      if (!w?.id) issues.push(`${label}: ${lesson?.id} widget id missing`);
      else if (ids.has(w.id)) issues.push(`${label}: ${lesson?.id} duplicate widget ${w.id}`);
      else ids.add(w.id);
      if (w?.id && !markers.has(w.id)) issues.push(`${label}: ${lesson?.id} widget ${w.id} has no marker`);
    }
    for (const id of markers) if (!ids.has(id)) issues.push(`${label}: ${lesson?.id} marker ${id} has no widget`);
  }
  return issues;
}

// ── 1. Repair the target ─────────────────────────────────────────────────────
const raw = readFileSync(TARGET, 'utf8');
let repaired = false;
try {
  JSON.parse(raw);
  console.log('[fix-sd06] file already parses as valid JSON — no change made.');
} catch (err) {
  const msg = String(err?.message ?? err);
  const m = /Unexpected non-whitespace character after JSON at position (\d+)/.exec(msg);
  if (!m) die(`unexpected parse error (not a trailing-garbage error): ${msg}`);
  const pos = Number(m[1]);
  const tail = raw.slice(pos);
  if (!/^[\s}\]]*$/.test(tail)) {
    die(`tail after position ${pos} is not pure closers/whitespace — would lose content: ${JSON.stringify(tail.slice(0, 120))}`);
  }
  const prefix = raw.slice(0, pos);
  let bundle;
  try {
    bundle = JSON.parse(prefix); // prove the prefix is a complete document BEFORE writing
  } catch (err2) {
    die(`prefix does not parse (corruption is deeper than the tail): ${err2.message}`);
  }
  // Envelope-level failures mean the reconstruction is wrong -> refuse to cut.
  if (bundle?.kind !== 'track-module' || !bundle.track?.id || !bundle.module?.id || !Array.isArray(bundle.lessons) || bundle.lessons.length === 0) {
    die('prefix parses but is not a sane track-module envelope — inspect manually before cutting');
  }
  // Lesson-level issues (marker parity etc.) cannot be CAUSED by a tail-only
  // cut, so they must not hold the parse fix hostage — report, don't block.
  const issues = checkBundle(bundle, 'sd06');
  if (issues.length) {
    console.warn(`[fix-sd06] ${issues.length} pre-existing lesson-level issue(s) (left for the validator):`);
    for (const i of issues) console.warn(`  - ${i}`);
  }

  const backupDir = join(ROOT, '_removed');
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = join(backupDir, `sd06-case-studies.corrupt-${stamp}.json`);
  copyFileSync(TARGET, backup);

  writeFileSync(TARGET, prefix, 'utf8'); // exact original bytes, no re-serialization
  const reread = readFileSync(TARGET, 'utf8');
  JSON.parse(reread); // prove the on-disk state parses
  if (reread !== prefix) die('on-disk content differs from intended prefix');

  repaired = true;
  console.log(`[fix-sd06] removed trailing garbage ${JSON.stringify(tail)} (${tail.length} char(s) at position ${pos}).`);
  console.log(`[fix-sd06] predicted garbage from console reconstruction was '}]}' — match: ${tail === '}]}'}`);
  console.log(`[fix-sd06] backup of the corrupt original: ${relative(ROOT, backup)}`);
  console.log(`[fix-sd06] file now ${reread.length} UTF-16 chars; JSON.parse OK; envelope OK; ${issues.length} lesson-level warning(s).`);
}

// ── 2. sd06 census + the sd-case-kv question ────────────────────────────────
const sd06 = JSON.parse(readFileSync(TARGET, 'utf8'));
if (!Array.isArray(sd06?.lessons)) die('sd06.lessons is not an array after repair — inspect manually');
console.log(`\n[fix-sd06] sd06 module "${sd06.module.id}" — ${sd06.lessons.length} lesson(s):`);
let sd06Widgets = 0;
for (const l of sd06.lessons) {
  const ws = Array.isArray(l.content?.widgets) ? l.content.widgets : [];
  sd06Widgets += ws.length;
  const words = (l.content?.markdown ?? '').trim().split(/\s+/).filter(Boolean).length;
  console.log(`  - ${l.id}  (${ws.length} widgets, ${words} words, prereqs: ${JSON.stringify(l.prerequisites ?? [])})`);
}
console.log(`[fix-sd06] sd06 total widgets: ${sd06Widgets}`);
const hasKv = sd06.lessons.some((l) => l.id === 'sd-case-kv');
console.log(`[fix-sd06] "sd-case-kv" present in sd06: ${hasKv}`);
if (!hasKv) {
  console.log('[fix-sd06] NOTE: the sd07 "sd-ai-era" prerequisite warning is NOT explained by the parse failure.');
  console.log('[fix-sd06] Pick the correct target from the lesson ids above; sd07 was NOT modified by this script.');
}

// ── 3. Whole-corpus census (same counting rules as the pre-flight gate) ─────
const files = walk(CONTENT_DIR).sort();
const moduleIds = new Set();
const allLessons = new Map();
const owner = new Map();
const problems = [];
let lessons = 0;
let widgets = 0;
for (const f of files) {
  const rel = relative(ROOT, f);
  let b;
  try {
    b = JSON.parse(readFileSync(f, 'utf8'));
  } catch (err) {
    problems.push(`${rel}: still unparseable — ${err.message}`);
    continue;
  }
  for (const issue of checkBundle(b, rel)) problems.push(issue);
  if (b?.module?.id) {
    if (moduleIds.has(b.module.id)) problems.push(`${rel}: duplicate module id ${b.module.id}`);
    moduleIds.add(b.module.id);
  }
  for (const l of Array.isArray(b?.lessons) ? b.lessons : []) {
    if (!l?.id) continue;
    if (allLessons.has(l.id)) problems.push(`${rel}: duplicate lesson id ${l.id} (also in ${owner.get(l.id)})`);
    allLessons.set(l.id, l);
    owner.set(l.id, rel);
    lessons += 1;
    widgets += (Array.isArray(l.content?.widgets) ? l.content.widgets : []).length;
  }
}
const dangling = [];
for (const [id, l] of allLessons) {
  for (const p of Array.isArray(l.prerequisites) ? l.prerequisites : []) {
    if (!allLessons.has(p)) dangling.push(`${owner.get(id)}: lesson "${id}" prerequisite "${p}" does not exist`);
  }
}

console.log(`\n[fix-sd06] corpus census: ${files.length} bundles, ${moduleIds.size} modules, ${lessons} lessons, ${widgets} widgets`);
const expected = { bundles: 41, modules: 41, lessons: 159, widgets: 330 };
const actual = { bundles: files.length, modules: moduleIds.size, lessons, widgets };
let censusOk = true;
for (const k of Object.keys(expected)) {
  const ok = actual[k] === expected[k];
  censusOk &&= ok;
  console.log(`  ${k}: ${actual[k]} (expected ${expected[k]}) ${ok ? 'OK' : 'MISMATCH'}`);
}
if (dangling.length) {
  console.log(`[fix-sd06] dangling prerequisites (${dangling.length}):`);
  for (const d of dangling) console.log(`  - ${d}`);
} else {
  console.log('[fix-sd06] dangling prerequisites: none');
}
if (problems.length) {
  console.error(`[fix-sd06] remaining problems (${problems.length}):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
if (!censusOk) {
  console.error('[fix-sd06] Census differs from the expected totals — do NOT assume the repair lost content;');
  console.error('[fix-sd06] compare the sd06 lesson table above against the module plan and report back.');
  process.exit(2);
}
console.log(`\n[fix-sd06] DONE (${repaired ? 'repaired' : 'already valid'}). Next: npm run validate:content`);