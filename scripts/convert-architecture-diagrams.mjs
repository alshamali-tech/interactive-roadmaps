/**
 * convert-architecture-diagrams.mjs — re-type the `architecture` diagrams whose
 * meaning is a dependency flow, and leave the genuine layer/capability maps alone.
 *
 * ── Why this is a TYPE change and not an authoring change ──
 * `layoutArchitecture` in src/lib/diagramLayout.ts groups nodes BY NODE TYPE and
 * never reads the edges: input row 0, every process+service row 1, decision row 2,
 * storage row 3, output row 4. A layered model authored as `architecture` therefore
 * dumps all its middle layers onto ONE row in alphabetical order, and every
 * dependency between two of those layers renders as a sideways elbow between
 * neighbours. That is the whole "wiring tangle / flat middle row / wasted canvas"
 * review, and no amount of edge authoring can fix a layout that ignores edges.
 * `layoutFlow` ranks by longest dependency path instead.
 *
 * ── The eligibility rule is OBJECTIVE, not a judgement call ──
 * A diagram is converted only when ALL of these hold:
 *   1. type is 'architecture' (flow/relationship/sequence are never touched);
 *   2. connected, ACYCLIC, and no decision node (a decision would need >=2
 *      branches, and a graph with a cycle has no dependency ranking at all);
 *   3. entry/exit shapes are unambiguous: it already has an input AND an output,
 *      or it has exactly ONE pure source or exactly ONE pure sink. In a dependency
 *      DAG a pure source IS a foundation and a pure sink IS a terminal consumer, so
 *      re-typing those is the same convention the design-systems fix used by hand
 *      (Primitives -> input, Product UI -> output). Many sources AND many sinks is a
 *      taxonomy/hub map, not a spine — skipped for hand-authoring;
 *   4. **the flow layout is strictly less crowded than the architecture layout**:
 *      max nodes on one flow rank < max nodes on one architecture row. This is the
 *      measurable form of the review's complaint;
 *   5. **the flow has at least 3 ranks.** This is what separates a layered model
 *      from a fan-in: a hub with five satellites all of type `process` DOES get
 *      less crowded by the switch (6 on a row -> 5 on a rank), but it only has two
 *      ranks — there is no dependency story to tell, and re-typing five satellites
 *      as `input` would assert a foundation role they do not have. Verified by
 *      fixture: the crowding gate alone lets that case through, so the rank floor
 *      is a separate, necessary condition;
 *   6. the result passes the full DiagramSchema port below.
 *
 * Nothing else changes: node ids, labels, descriptions, icons, colours, every edge
 * and the title are preserved byte-for-byte; markdown and every other widget are
 * deep-compared unchanged; each touched lesson gets a minor version bump; one
 * backup per file in _removed/; idempotent; the file is re-read and compared.
 *
 * DRY RUN BY DEFAULT — prints the decision for every architecture diagram and
 * writes nothing. Pass --write to apply.
 *
 *   node scripts/convert-architecture-diagrams.mjs            # plan
 *   node scripts/convert-architecture-diagrams.mjs --write    # apply
 *   npm run gen:catalog                                       # LAST, after this
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const CONTENT = join(ROOT, 'src', 'content');
const WRITE = process.argv.includes('--write');

// ─── canonical JSON (key-order independent) ─────────────────────────────────
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

// ─── exact port of the DiagramSchema rules (same as fix-design-systems) ─────
function diagramProblems(d) {
  const p = [];
  const ids = d.nodes.map((n) => n.id);
  if (new Set(ids).size !== ids.length) p.push('duplicate node ids');
  if (d.nodes.length < 2 || d.nodes.length > 8) p.push(`node count ${d.nodes.length}`);
  if (d.edges.length < 1 || d.edges.length > 10) p.push(`edge count ${d.edges.length}`);
  if (typeof d.title !== 'string' || d.title.length < 1 || d.title.length > 50) p.push('title length');
  for (const n of d.nodes) {
    if (!n.label || n.label.length > 20) p.push(`label ${n.id}`);
    if (n.description && n.description.length > 200) p.push(`description ${n.id}`);
    if (!['input', 'process', 'decision', 'output', 'storage', 'service'].includes(n.type)) p.push(`type ${n.id}`);
    if (n.icon && !/^[A-Za-z][A-Za-z0-9-]*$/.test(n.icon)) p.push(`icon ${n.id}`);
  }
  const set = new Set(ids);
  for (const e of d.edges) {
    if (!set.has(e.from) || !set.has(e.to)) p.push(`dangling ${e.from}->${e.to}`);
    if (e.label && e.label.length > 15) p.push(`edge label ${e.label}`);
  }
  const touched = new Set(d.edges.flatMap((e) => [e.from, e.to]));
  for (const id of ids) if (!touched.has(id)) p.push(`orphan ${id}`);
  const adj = new Map(ids.map((i) => [i, new Set()]));
  for (const e of d.edges) { adj.get(e.from).add(e.to); adj.get(e.to).add(e.from); }
  const seen = new Set([ids[0]]);
  const stack = [ids[0]];
  while (stack.length) for (const nb of adj.get(stack.pop())) if (!seen.has(nb)) { seen.add(nb); stack.push(nb); }
  if (seen.size !== ids.length) p.push('disconnected');
  if (!isAcyclic(ids, d.edges)) p.push('cycle');
  if (d.type === 'flow') {
    if (!d.nodes.some((n) => n.type === 'input')) p.push('flow needs input');
    if (!d.nodes.some((n) => n.type === 'output')) p.push('flow needs output');
    for (const n of d.nodes) {
      if (n.type === 'decision' && d.edges.filter((e) => e.from === n.id).length < 2) p.push(`decision ${n.id}`);
    }
  }
  return p;
}

/** Kahn: true only when EVERY node is drained (a cycle leaves nodes stuck). */
function isAcyclic(ids, edges) {
  const indeg = new Map(ids.map((i) => [i, 0]));
  for (const e of edges) if (indeg.has(e.to)) indeg.set(e.to, indeg.get(e.to) + 1);
  const q = ids.filter((i) => indeg.get(i) === 0);
  let visited = 0;
  while (q.length) {
    const c = q.shift();
    visited++;
    for (const e of edges) {
      if (e.from !== c) continue;
      indeg.set(e.to, indeg.get(e.to) - 1);
      if (indeg.get(e.to) === 0) q.push(e.to);
    }
  }
  return visited === ids.length;
}

/** Row index for layoutArchitecture — a pure function of node type. */
function archRow(type) {
  if (type === 'input') return 0;
  if (type === 'process' || type === 'service') return 1;
  if (type === 'decision') return 2;
  if (type === 'storage') return 3;
  if (type === 'output') return 4;
  return 1;
}

/** Longest-path depth, computed in topological order — mirrors layoutFlowRanks. */
function flowDepth(nodes, edges) {
  const ids = nodes.map((n) => n.id);
  const adj = new Map(ids.map((i) => [i, []]));
  const indeg = new Map(ids.map((i) => [i, 0]));
  for (const e of edges) {
    if (!adj.has(e.from) || !indeg.has(e.to)) continue;
    adj.get(e.from).push(e.to);
    indeg.set(e.to, indeg.get(e.to) + 1);
  }
  const ready = ids.filter((i) => indeg.get(i) === 0).sort();
  const order = [];
  const seen = new Set();
  while (ready.length) {
    const c = ready.shift();
    order.push(c);
    seen.add(c);
    for (const nb of adj.get(c)) {
      indeg.set(nb, indeg.get(nb) - 1);
      if (indeg.get(nb) === 0) { ready.push(nb); ready.sort(); }
    }
  }
  for (const i of [...ids].sort()) if (!seen.has(i)) order.push(i);
  const depth = new Map(ids.map((i) => [i, 0]));
  for (const id of order) {
    for (const nb of adj.get(id)) depth.set(nb, Math.max(depth.get(nb), depth.get(id) + 1));
  }
  return depth;
}

function biggestGroup(keys) {
  const sizes = new Map();
  for (const k of keys) sizes.set(k, (sizes.get(k) ?? 0) + 1);
  return Math.max(...sizes.values());
}

/**
 * Decide one diagram. Returns { action, reason, next, before, after } where
 * action is 'convert' | 'skip'. `next` is a full replacement diagram object.
 */
function decide(d) {
  const nodes = d.nodes;
  const edges = d.edges ?? [];
  const ids = nodes.map((n) => n.id);
  const facts = {
    archRow: biggestGroup(nodes.map((n) => archRow(n.type))),
    sources: ids.filter((i) => !edges.some((e) => e.to === i)),
    sinks: ids.filter((i) => !edges.some((e) => e.from === i)),
  };

  if (nodes.some((n) => n.type === 'decision')) {
    return { action: 'skip', reason: 'has a decision node (flowchart grammar, not a layer map)', facts };
  }
  if (!isAcyclic(ids, edges)) {
    return { action: 'skip', reason: 'cyclic — no dependency ranking exists', facts };
  }

  const hasInput = nodes.some((n) => n.type === 'input');
  const hasOutput = nodes.some((n) => n.type === 'output');
  const retypes = new Map();
  if (!(hasInput && hasOutput)) {
    if (facts.sources.length !== 1 && facts.sinks.length !== 1) {
      return {
        action: 'skip',
        reason: `ambiguous entry/exit (${facts.sources.length} sources, ${facts.sinks.length} sinks) — taxonomy/hub map, needs hand-authoring`,
        facts,
      };
    }
    if (!hasInput) for (const id of facts.sources) retypes.set(id, 'input');
    if (!hasOutput) for (const id of facts.sinks) retypes.set(id, 'output');
  }

  const nextNodes = nodes.map((n) => (retypes.has(n.id) ? { ...n, type: retypes.get(n.id) } : n));
  const depth = flowDepth(nextNodes, edges);
  const flowRow = biggestGroup(nextNodes.map((n) => depth.get(n.id)));
  const rankCount = new Set(nextNodes.map((n) => depth.get(n.id))).size;
  facts.flowRow = flowRow;
  facts.ranks = rankCount;
  facts.retypes = [...retypes.entries()].map(([id, t]) => `${id}->${t}`);

  if (rankCount < 3) {
    return {
      action: 'skip',
      reason: `only ${rankCount} flow rank(s) — a fan-in/taxonomy, not a layered dependency story`,
      facts,
    };
  }
  if (flowRow >= facts.archRow) {
    return {
      action: 'skip',
      reason: `no layout gain (architecture max row ${facts.archRow}, flow max rank ${flowRow})`,
      facts,
    };
  }

  const next = { ...d, type: 'flow', nodes: nextNodes, edges };
  const problems = diagramProblems(next);
  if (problems.length) return { action: 'skip', reason: `schema: ${problems.join('; ')}`, facts };
  return { action: 'convert', reason: `max row ${facts.archRow} -> max rank ${flowRow}`, next, facts };
}

/** Every node field except `type` — the only field a conversion may change. */
function withoutType(node) {
  const out = {};
  for (const k of Object.keys(node)) if (k !== 'type') out[k] = node[k];
  return out;
}

// ─── walk the corpus ────────────────────────────────────────────────────────
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.json')) out.push(p);
  }
  return out;
}

const plan = [];   // { file, lessonId, widgetId, decision }
const skipped = [];
let diagrams = 0;

for (const file of walk(CONTENT).sort()) {
  let bundle;
  try { bundle = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
  for (const lesson of bundle.lessons ?? []) {
    for (const w of lesson.content?.widgets ?? []) {
      if (w.type !== 'context-diagram') continue;
      const d = w.props?.diagram;
      if (!d?.nodes?.length) continue;
      diagrams++;
      if (d.type !== 'architecture') continue;
      const decision = decide(d);
      const row = { file, lessonId: lesson.id, widgetId: w.id, decision };
      if (decision.action === 'convert') plan.push(row);
      else skipped.push(row);
    }
  }
}

console.log(`\n=== architecture -> flow conversion (${WRITE ? 'WRITE' : 'DRY RUN'}) ===`);
console.log(`${diagrams} context-diagrams scanned; ${plan.length} convertible, ${skipped.length} left alone\n`);

for (const r of plan) {
  const f = r.decision.facts;
  console.log(`CONVERT ${r.lessonId} (${r.widgetId})`);
  console.log(`        ${r.decision.reason}; ${f.ranks} ranks; shapes: ${f.retypes.length ? f.retypes.join(', ') : 'unchanged'}`);
}
for (const r of skipped) {
  console.log(`SKIP    ${r.lessonId}: ${r.decision.reason}`);
}

if (!WRITE) {
  console.log('\nNothing was written. Re-run with --write to apply, then npm run gen:catalog.');
  process.exit(0);
}
if (plan.length === 0) {
  console.log('\nNothing to apply.');
  process.exit(0);
}

// ─── apply, one file at a time, with the full surgery guards ────────────────
const byFile = new Map();
for (const r of plan) {
  if (!byFile.has(r.file)) byFile.set(r.file, []);
  byFile.get(r.file).push(r);
}

if (!existsSync(join(ROOT, '_removed'))) mkdirSync(join(ROOT, '_removed'), { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
let applied = 0;

for (const [file, rows] of byFile) {
  const original = readFileSync(file, 'utf8');
  const before = JSON.parse(original);

  // Refuse to reformat a file whose on-disk formatting is not plain indent-2.
  // A few bundles use bespoke inline arrays; rewriting them would produce a huge
  // content-inert diff and hide the one-field change this script is supposed to make.
  if (JSON.stringify(before, null, 2) !== original) {
    console.error(`[convert] REFUSED ${relative(ROOT, file)}: not plain indent-2 JSON; apply this one by hand.`);
    continue;
  }

  const after = structuredClone(before);
  const touched = new Set();

  for (const r of rows) {
    const bLesson = before.lessons.find((l) => l.id === r.lessonId);
    const aLesson = after.lessons.find((l) => l.id === r.lessonId);
    const bWidget = bLesson.content.widgets.find((w) => w.id === r.widgetId);
    const aWidget = aLesson.content.widgets.find((w) => w.id === r.widgetId);

    // Re-decide against the live bytes: never trust the scan pass.
    const again = decide(bWidget.props.diagram);
    if (again.action !== 'convert' || canonical(again.next) !== canonical(r.decision.next)) {
      throw new Error(`[convert] ${r.lessonId}: file changed since the scan — aborting, nothing written for this file`);
    }
    aWidget.props.diagram = again.next;

    const [maj, min] = bLesson.metadata.version.split('.');
    aLesson.metadata.version = `${maj}.${Number(min) + 1}.0`;
    touched.add(r.lessonId);
  }

  // ── guards: nothing outside the target diagrams may move ──
  if (canonical(before.track) !== canonical(after.track)) throw new Error('[convert] track changed');
  if (canonical(before.module) !== canonical(after.module)) throw new Error('[convert] module changed');
  if (before.lessons.length !== after.lessons.length) throw new Error('[convert] lesson count changed');
  for (const l of after.lessons) {
    const b = before.lessons.find((x) => x.id === l.id);
    if (!touched.has(l.id)) {
      if (canonical(b) !== canonical(l)) throw new Error(`[convert] non-target lesson changed: ${l.id}`);
      continue;
    }
    if (b.content.markdown !== l.content.markdown) throw new Error(`[convert] markdown changed: ${l.id}`);
    if (b.content.widgets.length !== l.content.widgets.length) throw new Error(`[convert] widget count changed: ${l.id}`);
    if (canonical(b.prerequisites) !== canonical(l.prerequisites)) throw new Error(`[convert] prereqs changed: ${l.id}`);
    for (const [i, w] of l.content.widgets.entries()) {
      const bw = b.content.widgets[i];
      if (w.type !== 'context-diagram') {
        if (canonical(bw) !== canonical(w)) throw new Error(`[convert] other widget changed: ${w.id}`);
        continue;
      }
      const bd = bw.props.diagram;
      const ad = w.props.diagram;
      if (bd.title !== ad.title) throw new Error(`[convert] title changed: ${w.id}`);
      if (canonical(bd.edges) !== canonical(ad.edges)) throw new Error(`[convert] edges changed: ${w.id}`);
      const oldIds = bd.nodes.map((n) => n.id);
      const newIds = ad.nodes.map((n) => n.id);
      if (canonical(oldIds) !== canonical(newIds)) throw new Error(`[convert] node ids changed: ${w.id}`);
      for (const [k, n] of ad.nodes.entries()) {
        const bn = bd.nodes[k];
        if (canonical(withoutType(n)) !== canonical(withoutType(bn))) {
          throw new Error(`[convert] node content changed beyond type: ${n.id}`);
        }
      }
      const problems = diagramProblems(ad);
      if (problems.length) throw new Error(`[convert] ${w.id} invalid after change: ${problems.join('; ')}`);
    }
  }

  const text = JSON.stringify(after, null, 2);
  const base = file.split(/[\\/]/).pop().replace(/\.json$/, '');
  const backup = join(ROOT, '_removed', `${base}.pre-flow-convert-${stamp}.json`);
  writeFileSync(backup, original, 'utf8');
  writeFileSync(file, text, 'utf8');
  if (canonical(JSON.parse(readFileSync(file, 'utf8'))) !== canonical(after)) {
    throw new Error(`[convert] disk re-read mismatch: ${file}`);
  }
  applied += rows.length;
  console.log(`\n[convert] ${relative(ROOT, file)}: ${rows.length} diagram(s); bytes ${Buffer.byteLength(original)} -> ${Buffer.byteLength(text)}`);
  console.log(`[convert] backup ${backup}`);
}

console.log(`\n[convert] applied ${applied}, skipped ${skipped.length}.`);
console.log('[convert] Now run: npm run gen:catalog, then npm run validate:content');