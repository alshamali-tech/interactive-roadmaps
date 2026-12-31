/**
 * Promote sa08 Part B (sa-communication, sa-landscape) into the live
 * sa08-architect-in-practice.json bundle. Append-only string surgery: the three
 * Part A lessons (sa-arch-levels, sa-requirements, sa-build-vs-buy) stay
 * byte-untouched.
 *
 *   node scripts/promote-sa08b.mjs
 *
 * Refuses unless: Part A present, Part B absent (idempotent), every Part B lesson
 * clears the 2000-word advanced floor under BOTH count methods, marker parity
 * holds, diagrams pass the schema rules, trade-offs are well-formed, prereqs
 * resolve. Backs the original up to _removed/, writes, re-reads to prove it.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';

const ROOT = process.cwd();
const LIVE = join(ROOT, 'src', 'content', 'software-architecture', 'sa08-architect-in-practice.json');
const DRAFT = join(ROOT, 'src', 'content', '_drafts', 'software-architecture', 'sa08-partB.lessons.json');
const REMOVED = join(ROOT, '_removed');

// ---- wordStats port (src/lib/wordStats.ts) ----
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

function checkDiagram(d) {
  const e = [];
  const nodes = d.nodes || [], edges = d.edges || [];
  if (nodes.length < 2 || nodes.length > 8) e.push('nodes count');
  if (edges.length < 1 || edges.length > 10) e.push('edges count');
  if (typeof d.title !== 'string' || d.title.length < 1 || d.title.length > 50) e.push('title');
  const ids = nodes.map((n) => n.id);
  if (new Set(ids).size !== ids.length) e.push('dup id');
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
  // connected components (undirected)
  const adj = {}; ids.forEach((i) => (adj[i] = []));
  edges.forEach((ed) => { adj[ed.from].push(ed.to); adj[ed.to].push(ed.from); });
  const seen = new Set(); let comps = 0;
  for (const i of ids) {
    if (seen.has(i)) continue;
    comps++; const stack = [i];
    while (stack.length) { const u = stack.pop(); if (seen.has(u)) continue; seen.add(u); stack.push(...adj[u]); }
  }
  if (comps > 1) e.push('disconnected');
  if (d.type === 'flow') {
    const da = {}; ids.forEach((i) => (da[i] = []));
    edges.forEach((ed) => da[ed.from].push(ed.to));
    const col = {}; ids.forEach((i) => (col[i] = 0));
    const dfs = (u) => { col[u] = 1; for (const v of da[u]) { if (col[v] === 1) return true; if (col[v] === 0 && dfs(v)) return true; } col[u] = 2; return false; };
    if (ids.some((i) => col[i] === 0 && dfs(i))) e.push('cycle');
    if (!nodes.some((n) => n.type === 'input')) e.push('no input');
    if (!nodes.some((n) => n.type === 'output')) e.push('no output');
  }
  for (const n of nodes) if (n.type === 'decision' && edges.filter((e) => e.from === n.id).length < 2) e.push('decision<2 ' + n.id);
  return e;
}

const original = readFileSync(LIVE, 'utf8');
const bundle = JSON.parse(original);
const liveIds = bundle.lessons.map((l) => l.id);
for (const need of ['sa-arch-levels', 'sa-requirements', 'sa-build-vs-buy']) if (!liveIds.includes(need)) throw new Error('Part A lesson missing: ' + need);
const draft = JSON.parse(readFileSync(DRAFT, 'utf8'));
const draftIds = draft.map((l) => l.id);
const already = draftIds.filter((id) => liveIds.includes(id));
if (already.length === draftIds.length) { console.log('[promote-sa08b] already promoted (idempotent no-op): ' + already.join(', ')); process.exit(0); }
if (already.length > 0) throw new Error('partial state - some Part B lessons already live: ' + already.join(', '));

// corpus for prereq resolution
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}
const corpus = new Set(liveIds);
for (const f of walk(join(ROOT, 'src', 'content'))) {
  try { for (const l of (JSON.parse(readFileSync(f, 'utf8')).lessons || [])) corpus.add(l.id); } catch {}
}
for (const id of draftIds) corpus.add(id);

const MARKER = /\{\{widget:([A-Za-z0-9_-]+)\}\}/g;
for (const l of draft) {
  const md = l.content.markdown;
  const pw = proseWords(md), rw = rawWords(md);
  if (pw < 2000 || rw < 2000) throw new Error(`${l.id}: under floor (prose ${pw}, raw ${rw})`);
  const markers = new Set([...md.matchAll(MARKER)].map((m) => m[1]));
  const wids = new Set(l.content.widgets.map((w) => w.id));
  if (markers.size !== wids.size || [...markers].some((m) => !wids.has(m))) throw new Error(`${l.id}: marker parity`);
  for (const p of l.prerequisites) if (!corpus.has(p)) throw new Error(`${l.id}: prereq ${p} not in corpus`);
  for (const w of l.content.widgets) {
    if (w.type === 'context-diagram') { const e = checkDiagram(w.props.diagram); if (e.length) throw new Error(`${l.id} diagram: ${e.join(', ')}`); }
    if (w.type === 'trade-off') {
      const o = w.props.options;
      if (o.length < 2 || o.length > 4 || new Set(o.map((x) => x.id)).size !== o.length) throw new Error(`${l.id}: trade-off options`);
      for (const x of o) for (const v of Object.values(x.metrics)) if (typeof v !== 'number' || v < 1 || v > 10) throw new Error(`${l.id}: metric range`);
    }
  }
  console.log(`[promote-sa08b] ${l.id}: prose ${pw} / raw ${rw}, ${l.content.widgets.length} widgets, prereqs OK`);
}

// append-only surgery: insert before the lessons-array close "\n  ]\n}"
const closeTag = '\n  ]\n}';
const idx = original.lastIndexOf(closeTag);
if (idx === -1) throw new Error('lessons-array close not found (unexpected format)');
const indent = (s) => s.split('\n').map((ln) => '    ' + ln).join('\n');
const lessonsText = draft.map((l) => indent(JSON.stringify(l, null, 2))).join(',\n');
const text = original.slice(0, idx) + ',\n' + lessonsText + original.slice(idx);

const after = JSON.parse(text);
if (after.lessons.length !== bundle.lessons.length + draft.length) throw new Error('lesson count wrong');
const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (let i = 0; i < bundle.lessons.length; i++) if (!deepEq(bundle.lessons[i], after.lessons[i])) throw new Error('Part A lesson ' + bundle.lessons[i].id + ' changed');
for (let i = 0; i < draft.length; i++) if (!deepEq(draft[i], after.lessons[bundle.lessons.length + i])) throw new Error('Part B lesson ' + draft[i].id + ' mismatch');
if (text.slice(0, idx) !== original.slice(0, idx)) throw new Error('prefix bytes changed');

if (!existsSync(REMOVED)) mkdirSync(REMOVED, { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-');
const backup = join(REMOVED, 'sa08-architect-in-practice.pre-sa08b-' + ts + '.json');
writeFileSync(backup, original);
writeFileSync(LIVE, text);
const reread = JSON.parse(readFileSync(LIVE, 'utf8'));
if (reread.lessons.length !== 5) throw new Error('disk re-read lesson count');
console.log(`[promote-sa08b] OK - sa08 now ${reread.lessons.length} lessons, ${Buffer.byteLength(text, 'utf8')} bytes (was ${Buffer.byteLength(original, 'utf8')}). backup ${basename(backup)}`);

let bundles = 0, modules = 0, lessons = 0, widgets = 0;
for (const f of walk(join(ROOT, 'src', 'content'))) {
  try { const b = JSON.parse(readFileSync(f, 'utf8')); bundles++; modules++; for (const l of (b.lessons || [])) { lessons++; widgets += (l.content.widgets || []).length; } } catch {}
}
console.log(`[promote-sa08b] census: ${bundles} bundles, ${modules} modules, ${lessons} lessons, ${widgets} widgets`);
