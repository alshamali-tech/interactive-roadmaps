/**
 * Curriculum catalog generator — the metadata/content split that makes first
 * paint fast.
 *
 * WHY: graph.ts used to eager-import every content bundle (~2.5 MB raw, ~1.2 MB
 * gzip across 52 chunks) as static deps of the entry, so the browser fetched and
 * evaluated ALL of it before React could paint the home h1 (Lighthouse measured a
 * 2,160 ms element-render delay). The fix is to ship a tiny *metadata* catalog
 * synchronously (ids, titles, prerequisites, difficulty, minutes, widget kinds,
 * and a content fingerprint) and lazy-load each bundle's markdown/widgets only
 * when a lesson is opened.
 *
 * This script reads the live bundles and emits src/curriculum/catalog.gen.ts.
 * It is run automatically by `npm run dev` and `npm run build`, and on demand by
 * `npm run gen:catalog`. validate-content.mjs and catalogFreshness.test.ts fail
 * if the generated file drifts from the corpus, so an author who edits a bundle
 * without regenerating cannot ship a stale catalog.
 *
 * FINGERPRINT EQUIVALENCE (the correctness linchpin): the catalog stores, per
 * lesson, the SAME fingerprint contentUpdates.ts computes at runtime, so a
 * returning learner's stored "seen" fingerprints still match and no UPDATED-badge
 * storm fires. The runtime hashes the Zod-PARSED lesson (schema defaults filled);
 * this script cannot run Zod, so it applies the exact, enumerable default table
 * below (withDefaults) and hashes the result. catalogFreshness.test.ts pins the
 * equivalence across EVERY real lesson: gen fingerprint === the runtime's pure
 * computeLessonFingerprint over the hydrated (parsed) lesson. If a schema default
 * ever changes, that test fails loudly instead of silently mis-badging.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const CONTENT_DIR = join(ROOT, 'src', 'content');
const CURRICULUM_DIR = join(ROOT, 'src', 'curriculum');
const OUT = join(CURRICULUM_DIR, 'catalog.gen.ts');

/** Recursive *.json walk, skipping `_` dirs (drafts) — same rule as the loader. */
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

// ── Canonical JSON + fingerprint: EXACT ports of contentUpdates.ts ──────────
// Kept byte-identical in behaviour so the catalog fingerprint equals the runtime
// fingerprint. catalogFreshness.test.ts asserts this over the whole corpus.
export function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function sdbm(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (str.charCodeAt(i) + (h << 6) + (h << 16) - h) | 0;
  }
  return h >>> 0;
}
export function fingerprintOf(lesson) {
  const c = canonicalJson(lesson);
  return fnv1a(c).toString(16).padStart(8, '0') + sdbm(c).toString(16).padStart(8, '0');
}

/**
 * Apply EXACTLY what Zod does at parse time (generatorSchema.ts), so a raw
 * authored lesson hashes identically to its parsed form. Two effects:
 *   (a) STRIP unknown keys at every object level (z.object strips by default);
 *   (b) fill the schema defaults: metadata.version '1.0.0'; prerequisites [];
 *       content.widgets []; mutator.props.testCases []; trade-off
 *       option.metrics.scalability 5; socratic props.mode 'tutor',
 *       props.difficulty 'mid', props.maxQuestions 5.
 * Optional-without-default fields (description, processFunction, topic, ...)
 * are left absent, exactly as Zod leaves them. No schema here uses .transform(),
 * so strip + defaults fully reproduces the parsed shape.
 * catalogFreshness.test.ts pins this equal to the runtime over every lesson.
 */
const LESSON_KEYS = ['id', 'title', 'description', 'metadata', 'prerequisites', 'rubric', 'content'];
const META_KEYS = ['difficulty', 'estimatedMinutes', 'tags', 'version'];
const CONTENT_KEYS = ['markdown', 'widgets'];
const WIDGET_KEYS = ['id', 'type', 'props'];
const PROPS_KEYS = {
  sandbox: ['inputType', 'outputType', 'initialState', 'processFunction', 'label', 'placeholder', 'tokenLimit', 'widgetId', 'language', 'seedSql'],
  mutator: ['language', 'brokenCode', 'hint', 'testCases', 'title'],
  'trade-off': ['scenario', 'options', 'explanation', 'requireJustification'],
  'context-diagram': ['diagram'],
  'socratic-chat': ['mode', 'topic', 'difficulty', 'timeLimit', 'maxQuestions', 'challengeQuestions'],
  // No defaults on this variant, so the strip list is the whole story. Without
  // this entry `allowed` would be [] and the catalog would hash EMPTY props while
  // the runtime hashes the real ones — catalogFreshness.test.ts would (correctly)
  // fail for every lesson carrying a preview.
  'html-preview': ['html', 'css', 'js', 'title', 'brief', 'height'],
};
const OPTION_KEYS = ['id', 'name', 'description', 'pros', 'cons', 'metrics'];
const METRIC_KEYS = ['cost', 'performance', 'complexity', 'scalability'];
const DIAGRAM_KEYS = ['type', 'title', 'nodes', 'edges'];
const NODE_KEYS = ['id', 'label', 'type', 'description', 'color', 'icon'];
const EDGE_KEYS = ['from', 'to', 'label', 'animated', 'style'];
const EDGE_STYLE_KEYS = ['stroke', 'strokeWidth', 'dashed', 'opacity'];
const CHALLENGE_KEYS = ['question', 'modelAnswer'];
// Rubric (optional, lesson-level). No defaults — Zod only strips unknown keys here,
// so an absent rubric stays absent and existing fingerprints are unchanged.
const RUBRIC_KEYS = ['passScore', 'criteria'];
const CRITERION_KEYS = ['id', 'title', 'detail', 'weight', 'evidence'];
const EVIDENCE_KEYS = { gates: ['kind', 'total'], manual: ['kind'] };

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export function withDefaults(raw) {
  const lesson = pick(structuredClone(raw), LESSON_KEYS);
  lesson.metadata = pick(lesson.metadata ?? {}, META_KEYS);
  if (lesson.metadata.version === undefined) lesson.metadata.version = '1.0.0';
  if (lesson.prerequisites === undefined) lesson.prerequisites = [];
  lesson.content = pick(lesson.content ?? {}, CONTENT_KEYS);
  if (lesson.content.widgets === undefined) lesson.content.widgets = [];
  lesson.content.widgets = lesson.content.widgets.map((w) => {
    const widget = pick(w, WIDGET_KEYS);
    const allowed = PROPS_KEYS[widget.type] ?? [];
    const p = pick(widget.props ?? {}, allowed);
    if (widget.type === 'mutator' && p.testCases === undefined) p.testCases = [];
    if (widget.type === 'trade-off' && Array.isArray(p.options)) {
      p.options = p.options.map((o) => {
        const opt = pick(o, OPTION_KEYS);
        if (opt.metrics) {
          opt.metrics = pick(opt.metrics, METRIC_KEYS);
          if (opt.metrics.scalability === undefined) opt.metrics.scalability = 5;
        }
        return opt;
      });
    }
    if (widget.type === 'context-diagram' && p.diagram) {
      const d = pick(p.diagram, DIAGRAM_KEYS);
      if (Array.isArray(d.nodes)) d.nodes = d.nodes.map((n) => pick(n, NODE_KEYS));
      if (Array.isArray(d.edges)) {
        d.edges = d.edges.map((e) => {
          const edge = pick(e, EDGE_KEYS);
          if (edge.style) edge.style = pick(edge.style, EDGE_STYLE_KEYS);
          return edge;
        });
      }
      p.diagram = d;
    }
    if (widget.type === 'socratic-chat') {
      if (p.mode === undefined) p.mode = 'tutor';
      if (p.difficulty === undefined) p.difficulty = 'mid';
      if (p.maxQuestions === undefined) p.maxQuestions = 5;
      if (Array.isArray(p.challengeQuestions)) {
        p.challengeQuestions = p.challengeQuestions.map((q) => pick(q, CHALLENGE_KEYS));
      }
    }
    widget.props = p;
    return widget;
  });
  if (lesson.rubric !== undefined) {
    const r = pick(lesson.rubric, RUBRIC_KEYS);
    if (Array.isArray(r.criteria)) {
      r.criteria = r.criteria.map((c) => {
        const cr = pick(c, CRITERION_KEYS);
        if (cr.evidence && typeof cr.evidence === 'object') {
          cr.evidence = pick(cr.evidence, EVIDENCE_KEYS[cr.evidence.kind] ?? ['kind']);
        }
        return cr;
      });
    }
    lesson.rubric = r;
  }
  return lesson;
}

function catalogLesson(raw) {
  const parsed = withDefaults(raw);
  const cl = {
    id: raw.id,
    title: raw.title,
    prerequisites: parsed.prerequisites,
    metadata: parsed.metadata,
    widgetTypes: parsed.content.widgets.map((w) => w.type),
    fingerprint: fingerprintOf(parsed),
  };
  if (raw.description !== undefined) cl.description = raw.description;
  return cl;
}

/** Pure: live bundles → catalog object (tracks by id, modules by (order, id)). */
export function buildCatalog() {
  const files = walk(CONTENT_DIR).sort();
  const tracks = new Map();
  for (const file of files) {
    let bundle;
    try {
      bundle = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue; // validate-content.mjs owns parse-error reporting
    }
    if (!bundle || bundle.kind !== 'track-module') continue;
    const t = bundle.track;
    const m = bundle.module;
    let tr = tracks.get(t.id);
    if (!tr) {
      tr = { id: t.id, title: t.title, description: t.description, modules: [] };
      tracks.set(t.id, tr);
    }
    // Bundle path relative to src/curriculum — matches the import.meta.glob keys
    // in jsonTracks.ts exactly (e.g. "../content/backend/m00-web-foundations.json").
    const bundlePath = relative(CURRICULUM_DIR, file).replace(/\\/g, '/');
    tr.modules.push({
      id: m.id,
      title: m.title,
      description: m.description,
      order: m.order,
      bundle: bundlePath,
      lessons: bundle.lessons.map(catalogLesson),
    });
  }
  const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const list = [...tracks.values()].sort((a, b) => byCode(a.id, b.id));
  for (const tr of list) tr.modules.sort((a, b) => a.order - b.order || byCode(a.id, b.id));
  return { tracks: list };
}

/** Deterministic file text (canonical, sorted keys) so re-runs are byte-stable. */
export function catalogFileText(cat) {
  return (
    '// AUTO-GENERATED by scripts/gen-catalog.mjs — do not edit by hand.\n' +
    '// Regenerate: npm run gen:catalog (dev and build run it automatically).\n' +
    "// Metadata-only catalog: ids, titles, prerequisites, difficulty, minutes,\n" +
    '// widget kinds and a content fingerprint per lesson. Markdown/widgets are\n' +
    '// lazy-loaded per bundle by graph.ts; see scripts/gen-catalog.mjs.\n' +
    "import type { CurriculumCatalog } from './catalog';\n\n" +
    `export const catalog: CurriculumCatalog = ${canonicalJson(cat)};\n`
  );
}

export function generate() {
  const cat = buildCatalog();
  const text = catalogFileText(cat);
  writeFileSync(OUT, text, 'utf8');
  const lessons = cat.tracks.reduce((s, t) => s + t.modules.reduce((a, m) => a + m.lessons.length, 0), 0);
  const widgets = cat.tracks.reduce(
    (s, t) => s + t.modules.reduce((a, m) => a + m.lessons.reduce((b, l) => b + l.widgetTypes.length, 0), 0),
    0
  );
  return { out: OUT, bytes: Buffer.byteLength(text, 'utf8'), tracks: cat.tracks.length, lessons, widgets };
}

// Run when invoked directly (node scripts/gen-catalog.mjs), not when imported by
// validate-content.mjs or the freshness test. pathToFileURL handles Windows
// drive letters (file:///C:/...) correctly, unlike a hand-built file:// string.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = generate();
  console.log(
    `[gen-catalog] ${r.tracks} tracks, ${r.lessons} lessons, ${r.widgets} widgets -> src/curriculum/catalog.gen.ts (${r.bytes} bytes)`
  );
}