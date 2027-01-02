/**
 * Content pre-flight gate.
 *
 * Why this exists: authored bundles are hand-assembled JSON. A dropped closing
 * brace or an over-long diagram edge label is invisible to a byte-size check and
 * only surfaces in the browser as "module skipped". This script parses every
 * bundle and checks the structural rules that are cheap to verify, so a broken
 * bundle fails the build instead of silently disappearing from the curriculum.
 *
 * It is a PRE-FLIGHT, not the schema. The authoritative check remains
 * `npx vitest run src/engine/contentValidation.test.ts` (full Zod per lesson).
 *
 *   node scripts/validate-content.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { buildCatalog, catalogFileText } from './gen-catalog.mjs';

const ROOT = process.cwd();
const CONTENT_DIR = join(ROOT, 'src', 'content');

/** Recursive *.json walk, skipping authoring drafts (the loader skips them too). */
function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name.startsWith('_')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}

const problems = [];
const warnings = [];
const fail = (file, msg) => problems.push(`${relative(ROOT, file)}: ${msg}`);
const warn = (file, msg) => warnings.push(`${relative(ROOT, file)}: ${msg}`);

/** Snippet around a JSON.parse error position, for a fast human fix. */
function near(text, pos) {
  const from = Math.max(0, pos - 60);
  const to = Math.min(text.length, pos + 25);
  return `${from > 0 ? '...' : ''}${text.slice(from, to)}${to < text.length ? '...' : ''}`;
}

const MARKER = /\{\{widget:([A-Za-z0-9_-]+)\}\}/g;

const files = walk(CONTENT_DIR).sort();
const lessonOwner = new Map();
const moduleOwner = new Map();
const allLessons = new Map();
let lessonCount = 0;
let widgetCount = 0;

for (const file of files) {
  const text = readFileSync(file, 'utf8');

  // 1. Parse. Report the position AND the surrounding text, not just the offset.
  let bundle;
  try {
    bundle = JSON.parse(text);
  } catch (err) {
    const m = /position (\d+)/.exec(String(err && err.message));
    const pos = m ? Number(m[1]) : -1;
    fail(file, `not valid JSON - ${err.message}${pos >= 0 ? ` | near: ${near(text, pos)}` : ''}`);
    continue;
  }

  // 2. Bundle envelope.
  if (bundle.kind !== 'track-module') {
    fail(file, `kind must be "track-module" (got ${JSON.stringify(bundle.kind)})`);
    continue;
  }
  const trackId = bundle.track && bundle.track.id;
  const mod = bundle.module;
  if (!trackId) fail(file, 'track.id missing');
  if (!mod || !mod.id) {
    fail(file, 'module.id missing');
    continue;
  }
  if (moduleOwner.has(mod.id)) fail(file, `duplicate module id "${mod.id}" (also in ${moduleOwner.get(mod.id)})`);
  else moduleOwner.set(mod.id, relative(ROOT, file));

  // lessons is a SIBLING of module in the bundle envelope ({kind, track, module, lessons}),
  // not a child of module. Reading mod.lessons here was the bug that reported
  // "has no lessons" for every valid bundle.
  const lessons = Array.isArray(bundle.lessons) ? bundle.lessons : [];
  if (lessons.length === 0) fail(file, `module "${mod.id}" has no lessons`);

  for (const [i, lesson] of lessons.entries()) {
    const at = `lessons.${i}`;
    if (!lesson || !lesson.id) {
      fail(file, `${at}: lesson id missing`);
      continue;
    }
    lessonCount++;
    if (lessonOwner.has(lesson.id)) fail(file, `${at}: duplicate lesson id "${lesson.id}" (also in ${lessonOwner.get(lesson.id)})`);
    else lessonOwner.set(lesson.id, relative(ROOT, file));
    allLessons.set(lesson.id, lesson);

    const content = lesson.content || {};
    const markdown = typeof content.markdown === 'string' ? content.markdown : '';
    if (!markdown.trim()) fail(file, `${at} (${lesson.id}): empty markdown`);

    const widgets = Array.isArray(content.widgets) ? content.widgets : [];
    widgetCount += widgets.length;

    // 3. Marker parity, both directions (the renderer drops orphans silently).
    const markers = new Set();
    for (const m of markdown.matchAll(MARKER)) markers.add(m[1]);
    const ids = new Set();
    for (const [j, w] of widgets.entries()) {
      const wat = `${at}.content.widgets.${j}`;
      if (!w || !w.id) {
        fail(file, `${wat}: widget id missing`);
        continue;
      }
      if (ids.has(w.id)) fail(file, `${wat}: duplicate widget id "${w.id}" in lesson`);
      ids.add(w.id);
      if (!markers.has(w.id)) fail(file, `${wat}: widget "${w.id}" has no {{widget:${w.id}}} marker in the markdown`);
      checkWidget(file, wat, w);
    }
    for (const id of markers) {
      if (!ids.has(id)) fail(file, `${at} (${lesson.id}): marker {{widget:${id}}} has no widget`);
    }

    // 4. Rubric shape. The full Zod schema requires >=2 criteria; a single-criterion
    // rubric passed this pre-flight once and only surfaced in vitest, taking the
    // whole bundle down with it (an invalid bundle is not schema-parsed, so every
    // lesson in it also drifted from the catalog fingerprint). Cheap to catch here.
    if (lesson.rubric !== undefined) checkRubric(file, `${at} (${lesson.id})`, lesson.rubric);
  }
}

function checkRubric(file, at, r) {
  if (!r || typeof r !== 'object') return fail(file, `${at}: rubric is not an object`);
  if (!(typeof r.passScore === 'number' && r.passScore >= 1 && r.passScore <= 100)) {
    fail(file, `${at}: rubric.passScore must be 1-100 (got ${JSON.stringify(r.passScore)})`);
  }
  const criteria = Array.isArray(r.criteria) ? r.criteria : [];
  if (criteria.length < 2 || criteria.length > 12) {
    fail(file, `${at}: rubric has ${criteria.length} criteria (allowed 2-12)`);
  }
  const seen = new Set();
  let sum = 0;
  for (const [k, c] of criteria.entries()) {
    const cat = `${at}.rubric.criteria.${k}`;
    if (!c || typeof c.id !== 'string' || !c.id) { fail(file, `${cat}: id missing`); continue; }
    if (seen.has(c.id)) fail(file, `${cat}: duplicate criterion id "${c.id}"`);
    seen.add(c.id);
    if (typeof c.title !== 'string' || !c.title || c.title.length > 120) fail(file, `${cat}: title must be 1-120 chars`);
    if (typeof c.detail === 'string' && c.detail.length > 400) fail(file, `${cat}: detail is ${c.detail.length} chars (max 400)`);
    if (!(typeof c.weight === 'number' && c.weight > 0 && c.weight <= 100)) fail(file, `${cat}: weight must be >0 and <=100`);
    else sum += c.weight;
    const ev = c.evidence || {};
    if (ev.kind === 'gates') {
      if (!Number.isInteger(ev.total) || ev.total < 1 || ev.total > 100) fail(file, `${cat}: gates.total must be an integer 1-100`);
    } else if (ev.kind !== 'manual') {
      fail(file, `${cat}: evidence.kind must be "gates" or "manual" (got ${JSON.stringify(ev.kind)})`);
    }
  }
  if (criteria.length >= 2 && sum !== 100) warn(file, `${at}: rubric weights sum ${sum} (the shipped rubrics all sum to 100)`);
}

function checkWidget(file, at, w) {
  const props = w.props || {};
  if (w.type === 'context-diagram') {
    const d = props.diagram;
    if (!d) return fail(file, `${at}: context-diagram has no props.diagram`);
    const nodes = Array.isArray(d.nodes) ? d.nodes : [];
    const edges = Array.isArray(d.edges) ? d.edges : [];
    if (nodes.length < 2 || nodes.length > 8) fail(file, `${at}: diagram has ${nodes.length} nodes (allowed 2-8)`);
    if (typeof d.title === 'string' && d.title.length > 50) fail(file, `${at}: diagram title is ${d.title.length} chars (max 50)`);
    const nodeIds = new Set(nodes.map((n) => n && n.id));
    for (const [k, n] of nodes.entries()) {
      if (n && typeof n.label === 'string' && n.label.length > 24) warn(file, `${at}: nodes.${k}.label is ${n.label.length} chars (long labels wrap poorly)`);
    }
    for (const [k, e] of edges.entries()) {
      if (!e) continue;
      if (typeof e.label === 'string' && e.label.length > 15) fail(file, `${at}: edges.${k}.label "${e.label}" is ${e.label.length} chars (max 15)`);
      if (!nodeIds.has(e.from)) fail(file, `${at}: edges.${k}.from "${e.from}" is not a node id`);
      if (!nodeIds.has(e.to)) fail(file, `${at}: edges.${k}.to "${e.to}" is not a node id`);
    }
    if (d.type === 'flow') {
      if (!nodes.some((n) => n && n.type === 'input')) fail(file, `${at}: flow diagram needs an input node`);
      if (!nodes.some((n) => n && n.type === 'output')) fail(file, `${at}: flow diagram needs an output node`);
      for (const n of nodes) {
        if (n && n.type === 'decision' && edges.filter((e) => e && e.from === n.id).length < 2) {
          fail(file, `${at}: decision node "${n.id}" needs at least 2 outgoing edges`);
        }
      }
    }
  }
  if (w.type === 'trade-off') {
    const options = Array.isArray(props.options) ? props.options : [];
    if (options.length < 2) fail(file, `${at}: trade-off needs at least 2 options`);
    for (const [k, o] of options.entries()) {
      const metrics = (o && o.metrics) || {};
      for (const [key, val] of Object.entries(metrics)) {
        if (typeof val !== 'number' || val < 1 || val > 10) fail(file, `${at}: options.${k}.metrics.${key} must be 1-10 (got ${JSON.stringify(val)})`);
      }
    }
  }
  if (w.type === 'sandbox') {
    // SQL/Python labs ARE the program (no processFunction); JS labs need one.
    const lang = props.language ?? 'javascript';
    if (lang === 'javascript' && (typeof props.processFunction !== 'string' || !props.processFunction.trim())) {
      fail(file, `${at}: javascript sandbox has no processFunction`);
    }
    if (!['javascript', 'sql', 'python'].includes(lang)) fail(file, `${at}: unknown sandbox language ${JSON.stringify(lang)}`);
    if (typeof props.initialState !== 'string') fail(file, `${at}: sandbox has no initialState`);
  }
  if (w.type === 'html-preview') {
    if (typeof props.html !== 'string' || !props.html.trim()) fail(file, `${at}: html-preview has no html`);
    for (const key of ['html', 'css', 'js']) {
      const v = props[key];
      if (v !== undefined && (typeof v !== 'string' || v.length > 20000)) {
        fail(file, `${at}: html-preview ${key} must be a string of at most 20000 chars`);
      }
    }
    if (props.height !== undefined && (!Number.isInteger(props.height) || props.height < 120 || props.height > 900)) {
      fail(file, `${at}: html-preview height must be an integer 120-900`);
    }
  }
  if (w.type === 'mutator') {
    const cases = Array.isArray(props.testCases) ? props.testCases : [];
    if (cases.length === 0) fail(file, `${at}: mutator has no testCases`);
    if (typeof props.brokenCode !== 'string' || !props.brokenCode.trim()) fail(file, `${at}: mutator has no brokenCode`);
    for (const [k, c] of cases.entries()) {
      if (typeof c !== 'string' || !c.includes('=>')) fail(file, `${at}: testCases.${k} must be "call => expected"`);
    }
  }
}

// 4. Prerequisite closure across the whole merged corpus.
for (const [id, lesson] of allLessons) {
  const prereqs = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
  for (const p of prereqs) {
    if (!allLessons.has(p)) warn(lessonOwner.get(id), `lesson "${id}" prerequisite "${p}" does not exist in the corpus`);
  }
}

// 5. Catalog freshness — the synchronous metadata spine (catalog.gen.ts) must
// match the corpus, or the app would show stale titles/prereqs/fingerprints.
// dev/build regenerate it first; this catches a standalone validate after an edit.
const catalogPath = join(ROOT, 'src', 'curriculum', 'catalog.gen.ts');
try {
  const expected = catalogFileText(buildCatalog());
  const actual = readFileSync(catalogPath, 'utf8');
  if (actual !== expected) fail(catalogPath, 'catalog.gen.ts is stale - run `npm run gen:catalog`');
} catch {
  fail(catalogPath, 'catalog.gen.ts missing - run `npm run gen:catalog`');
}

const rel = files.map((f) => relative(ROOT, f));
if (warnings.length) {
  console.warn(`[validate-content] ${warnings.length} warning(s):`);
  for (const w of warnings) console.warn(`  - ${w}`);
}
if (problems.length) {
  console.error(`[validate-content] ${problems.length} problem(s) across ${files.length} bundle(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\nFix the file(s) above. Full schema check: npx vitest run src/engine/contentValidation.test.ts');
  process.exit(1);
}
console.log(`[validate-content] OK - ${files.length} bundles, ${moduleOwner.size} modules, ${lessonCount} lessons, ${widgetCount} widgets`);
if (process.argv.includes('--verbose')) for (const r of rel) console.log(`  ${r}`);
