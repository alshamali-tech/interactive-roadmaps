/**
 * Read-only curriculum review — System Design + Software Architecture (and a
 * brief census of every other live track). Fills the gaps the green test suites
 * do NOT assert:
 *
 *   - the PROSE-method depth floor (word-audit.mjs only checks the raw count;
 *     contentValidation/schema check shape + DAG, not the 2000-prose policy)
 *   - stale references in prose (sd07 after the sd11 rename, @@PLACEHOLDER@@,
 *     TODO, "coming soon", lorem ipsum)
 *   - internal /lesson/<id> and /track/<id> link targets actually resolve
 *   - estimatedMinutes vs measured reading time drift
 *   - cross-track prerequisite honesty (listed, not locked)
 *   - socratic-chat offline coverage (mode + authored question bank)
 *   - phase-band / PHASE_LABELS coverage per module
 *   - duplicate lesson / widget ids, version hygiene
 *
 * Widget BEHAVIOUR (sandbox runs on default, mutator broken fails >=1, trade-off
 * metrics, tolerance/dead-key) is already asserted by widgetAudit.test.ts — this
 * script does not duplicate it. It is report-only: exits 0, never blocks a build.
 *
 *   node scripts/review-sd-sa.mjs
 *
 * The wordStats prose port and the diagram rule port below are the SAME functions
 * used by scripts/promote-sa08b.mjs (verified on fixtures in earlier turns).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const contentDir = join(root, 'src', 'content');
const FLOORS = { beginner: 1200, intermediate: 1600, advanced: 2000 };
const FOCUS = new Set(['system-design', 'software-architecture']);

// ---- wordStats port (src/lib/wordStats.ts) — prose method ----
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

// ---- diagram rule port (generatorSchema.ts) ----
function checkDiagram(d) {
  const e = [];
  const nodes = d.nodes || [], edges = d.edges || [];
  if (nodes.length < 2 || nodes.length > 8) e.push('nodes count');
  if (edges.length < 1 || edges.length > 10) e.push('edges count');
  if (typeof d.title !== 'string' || d.title.length < 1 || d.title.length > 50) e.push('title');
  const ids = nodes.map((n) => n.id);
  if (new Set(ids).size !== ids.length) e.push('dup node id');
  const idset = new Set(ids);
  for (const n of nodes) {
    if (!n.label || n.label.length > 20) e.push('label ' + n.id);
    if (n.description && n.description.length > 200) e.push('desc ' + n.id);
  }
  for (const ed of edges) {
    if (!idset.has(ed.from) || !idset.has(ed.to)) e.push('dangling');
    if (ed.label && ed.label.length > 15) e.push('edge label');
  }
  const conn = new Set();
  for (const ed of edges) { conn.add(ed.from); conn.add(ed.to); }
  for (const id of ids) if (!conn.has(id)) e.push('orphan ' + id);
  const adj = {}; ids.forEach((i) => (adj[i] = []));
  edges.forEach((ed) => { if (idset.has(ed.from) && idset.has(ed.to)) { adj[ed.from].push(ed.to); adj[ed.to].push(ed.from); } });
  const seen = new Set(); let comps = 0;
  for (const i of ids) {
    if (seen.has(i)) continue;
    comps++; const stack = [i];
    while (stack.length) { const u = stack.pop(); if (seen.has(u)) continue; seen.add(u); stack.push(...adj[u]); }
  }
  if (comps > 1) e.push('disconnected');
  if (d.type === 'flow') {
    const da = {}; ids.forEach((i) => (da[i] = []));
    edges.forEach((ed) => { if (idset.has(ed.from) && idset.has(ed.to)) da[ed.from].push(ed.to); });
    const col = {}; ids.forEach((i) => (col[i] = 0));
    const dfs = (u) => { col[u] = 1; for (const v of da[u]) { if (col[v] === 1) return true; if (col[v] === 0 && dfs(v)) return true; } col[u] = 2; return false; };
    if (ids.some((i) => col[i] === 0 && dfs(i))) e.push('cycle');
    if (!nodes.some((n) => n.type === 'input')) e.push('no input');
    if (!nodes.some((n) => n.type === 'output')) e.push('no output');
  }
  for (const n of nodes) if (n.type === 'decision' && edges.filter((e) => e.from === n.id).length < 2) e.push('decision<2 ' + n.id);
  return e;
}

// ---- collect live bundles ----
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '_drafts' || name === '_removed' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.json')) out.push(p);
  }
  return out;
}
const bundles = [];
const unreadable = [];
for (const f of walk(contentDir)) {
  let data;
  try { data = JSON.parse(readFileSync(f, 'utf8')); }
  catch (e) { unreadable.push(`${relative(root, f)}: ${e.message}`); continue; }
  if (data && data.kind === 'track-module' && Array.isArray(data.lessons)) bundles.push({ file: relative(root, f), data });
}

// global lesson index (for prereq + link resolution) and track ids
const lessonIds = new Set();
const trackIds = new Set();
const lessonTrack = new Map();
for (const { data } of bundles) {
  trackIds.add(data.track.id);
  for (const l of data.lessons) { lessonIds.add(l.id); lessonTrack.set(l.id, data.track.id); }
}

// PHASE_LABELS extraction (same algorithm as prerender.mjs)
const tmSrc = readFileSync(join(root, 'src', 'curriculum', 'trackMap.ts'), 'utf8');
const phaseBlock = /const PHASE_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(tmSrc);
const PHASE_LABELS = {};
if (phaseBlock) {
  const trackRe = /(?:'([^']+)'|([A-Za-z][A-Za-z-]*))\s*:\s*\{([^}]*)\}/g;
  let tm;
  while ((tm = trackRe.exec(phaseBlock[1]))) {
    const key = tm[1] || tm[2];
    const labels = {};
    const pairRe = /(\d+)\s*:\s*'([^']*)'/g;
    let pm;
    while ((pm = pairRe.exec(tm[3]))) labels[Number(pm[1])] = pm[2];
    PHASE_LABELS[key] = labels;
  }
}
const phaseBandOf = (id) => { const m = /(\d+)/.exec(id); return m ? Math.floor(parseInt(m[1], 10) / 10) : 0; };

const ERROR = [], WARN = [], INFO = [];
const census = {};
const seenLesson = new Map(), seenWidget = new Map();
const MARKER = /\{\{widget:([A-Za-z0-9_-]+)\}\}/g;
const STALE = [
  [/\bsd07\b/g, 'stale "sd07" reference (module renamed to sd11)'],
  [/@@[A-Z0-9_]+@@/g, 'placeholder marker @@...@@'],
  [/\bTODO\b/g, 'TODO left in prose'],
  [/\bPLACEHOLDER\b/gi, 'PLACEHOLDER left in prose'],
  [/coming soon/gi, '"coming soon" stub'],
  [/lorem ipsum/gi, 'lorem ipsum filler'],
];

for (const { file, data } of bundles) {
  const tid = data.track.id;
  const focus = FOCUS.has(tid);
  census[tid] = census[tid] || { modules: 0, lessons: 0, widgets: 0 };
  census[tid].modules++;
  const band = phaseBandOf(data.module.id);
  const hasLabel = (PHASE_LABELS[tid] || {})[band] !== undefined;
  if (focus && !hasLabel) INFO.push(`${tid}/${data.module.id}: phase band ${band} has no PHASE_LABELS entry (Journey/static shows "Phase N")`);

  for (const l of data.lessons) {
    census[tid].lessons++;
    const md = l.content?.markdown ?? '';
    const widgets = l.content?.widgets ?? [];
    census[tid].widgets += widgets.length;
    const where = `${tid}/${l.id}`;

    if (seenLesson.has(l.id)) ERROR.push(`${where}: duplicate lesson id (also in ${seenLesson.get(l.id)})`);
    else seenLesson.set(l.id, file);

    const diff = l.metadata?.difficulty ?? 'beginner';
    const floor = FLOORS[diff] ?? 1200;
    const pw = proseWords(md), rw = rawWords(md);
    if (pw < floor) (focus ? ERROR : WARN).push(`${where}: prose ${pw} < ${floor} (${diff}) [prose method]`);
    if (rw < floor) (focus ? ERROR : WARN).push(`${where}: raw ${rw} < ${floor} (${diff}) [raw method]`);

    if (!l.metadata?.version) WARN.push(`${where}: no metadata.version`);
    const mins = l.metadata?.estimatedMinutes ?? 0;
    if (mins < 1 || mins > 60) ERROR.push(`${where}: estimatedMinutes ${mins} outside schema 1..60`);
    // reading-time sanity: ~200 wpm prose + ~2 min per widget; flag big drift
    const expectedMin = Math.round(pw / 200 + widgets.length * 2);
    if (expectedMin > 0 && Math.abs(mins - expectedMin) / expectedMin > 0.5) {
      INFO.push(`${where}: estimatedMinutes ${mins} vs ~${expectedMin} measured (prose ${pw}/200wpm + ${widgets.length} widgets)`);
    }

    // marker parity
    const markers = new Set([...md.matchAll(MARKER)].map((m) => m[1]));
    const wids = new Set(widgets.map((w) => w.id));
    if (markers.size !== wids.size || [...markers].some((m) => !wids.has(m))) {
      ERROR.push(`${where}: marker/widget parity (markers=${[...markers].join(',')} widgets=${[...wids].join(',')})`);
    }

    // prereqs resolve + cross-track honesty
    for (const p of l.prerequisites ?? []) {
      if (!lessonIds.has(p)) ERROR.push(`${where}: prerequisite "${p}" not in corpus`);
      else if (focus && lessonTrack.get(p) !== tid) INFO.push(`${where}: cross-track prereq "${p}" (${lessonTrack.get(p)}) — recommended, not locked`);
    }

    // stale references in prose
    for (const [re, label] of STALE) {
      const hits = md.match(re);
      if (hits) (focus ? WARN : INFO).push(`${where}: ${label} (${hits.length}x)`);
    }

    // internal links resolve
    for (const m of md.matchAll(/\/lesson\/([a-z0-9-]+)/g)) {
      if (!lessonIds.has(m[1])) ERROR.push(`${where}: link /lesson/${m[1]} has no target`);
    }
    for (const m of md.matchAll(/\/track\/([a-z0-9-]+)/g)) {
      if (!trackIds.has(m[1])) WARN.push(`${where}: link /track/${m[1]} has no target`);
    }

    // widget shape + socratic offline coverage
    for (const w of widgets) {
      if (seenWidget.has(w.id)) WARN.push(`${where}: duplicate widget id ${w.id} (also in ${seenWidget.get(w.id)})`);
      else seenWidget.set(w.id, where);
      if (w.type === 'trade-off') {
        const o = w.props.options || [];
        if (o.length < 2 || o.length > 4 || new Set(o.map((x) => x.id)).size !== o.length) ERROR.push(`${where}/${w.id}: trade-off options`);
        for (const x of o) for (const v of Object.values(x.metrics || {})) if (typeof v !== 'number' || v < 1 || v > 10) ERROR.push(`${where}/${w.id}: metric out of 1..10`);
      } else if (w.type === 'context-diagram') {
        const e = checkDiagram(w.props.diagram || {});
        if (e.length) ERROR.push(`${where}/${w.id}: diagram ${e.join(', ')}`);
      } else if (w.type === 'mutator') {
        if (!Array.isArray(w.props.testCases) || w.props.testCases.length === 0) ERROR.push(`${where}/${w.id}: mutator has no testCases`);
      } else if (w.type === 'socratic-chat') {
        const mode = w.props.mode ?? 'tutor';
        const bank = Array.isArray(w.props.challengeQuestions) && w.props.challengeQuestions.length > 0;
        if (focus) INFO.push(`${where}/${w.id}: socratic mode=${mode}${bank ? ' + offline bank (' + w.props.challengeQuestions.length + 'q)' : ' (no bank — tutor is provider-enhanced)'}`);
        if (mode === 'interview' && !w.props.topic) WARN.push(`${where}/${w.id}: interview mode without topic`);
      }
    }
  }
}

// ---- report ----
console.log('=== curriculum review (read-only) ===\n');
console.log('census by track:');
for (const [tid, c] of Object.entries(census).sort()) {
  console.log(`  ${tid.padEnd(24)} ${String(c.modules).padStart(2)} modules  ${String(c.lessons).padStart(3)} lessons  ${String(c.widgets).padStart(3)} widgets${FOCUS.has(tid) ? '   <- focus' : ''}`);
}
const tot = Object.values(census).reduce((a, c) => ({ m: a.m + c.modules, l: a.l + c.lessons, w: a.w + c.widgets }), { m: 0, l: 0, w: 0 });
console.log(`  TOTAL                    ${tot.m} modules  ${tot.l} lessons  ${tot.w} widgets\n`);
if (unreadable.length) { console.log('UNREADABLE JSON:'); unreadable.forEach((u) => console.log('  ' + u)); console.log(''); }
const dump = (label, arr) => { console.log(`${label} (${arr.length}):`); if (!arr.length) console.log('  none'); else arr.forEach((x) => console.log('  - ' + x)); console.log(''); };
dump('ERROR', ERROR);
dump('WARN', WARN);
dump('INFO', INFO);
console.log(`summary: ${ERROR.length} error(s), ${WARN.length} warning(s), ${INFO.length} info`);
console.log('Widget behaviour (sandbox default-run, mutator broken-fails, tolerance) is covered by widgetAudit.test.ts, not re-checked here.');
process.exit(0);
