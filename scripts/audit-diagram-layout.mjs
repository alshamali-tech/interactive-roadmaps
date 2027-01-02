/**
 * audit-diagram-layout.mjs — READ-ONLY. Finds diagrams whose TYPE fights their
 * meaning, which is the real cause of the "wiring tangle" reviews.
 *
 * The discovery that prompted this (fe-design-systems): `layoutArchitecture` in
 * src/lib/diagramLayout.ts groups nodes BY NODE TYPE and never reads the edges —
 * input on row 0, every process+service on row 1, decision row 2, storage row 3,
 * output row 4. So a layered system model authored as `architecture` dumps all
 * its middle layers onto ONE row in alphabetical order, and every dependency
 * between two of those layers renders as a sideways elbow between neighbours.
 * `layoutFlow` ranks by longest dependency path instead, which is what a layered
 * model actually wants.
 *
 * This script measures that mismatch exactly, without needing coordinates:
 *   - architecture rows are a pure function of node type, so an edge is FLAT when
 *     both endpoints land on the same row and BACKWARD when the target's row is
 *     above the source's. Both are rendering artefacts of the type choice.
 *   - flow rows are longest-path depth, so every edge points strictly downward by
 *     construction; a flow diagram can only be crowded, never inverted.
 *
 * It reports, per diagram: type, size, the biggest row, and flat/backward counts,
 * then lists the candidates worth converting to `flow` (or re-authoring). It
 * changes nothing and always exits 0 — the output is a worklist, not a gate.
 *
 *   node scripts/audit-diagram-layout.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const CONTENT = join(ROOT, 'src', 'content');

/** Row index for the architecture strategy — mirrors layoutArchitecture exactly. */
function archRow(type) {
  if (type === 'input') return 0;
  if (type === 'process' || type === 'service') return 1;
  if (type === 'decision') return 2;
  if (type === 'storage') return 3;
  if (type === 'output') return 4;
  return 1;
}

/** Longest-path depth — mirrors layoutFlow's rank computation (cycle-tolerant). */
function flowRanks(nodes, edges) {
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
      if (indeg.get(nb) === 0) {
        ready.push(nb);
        ready.sort();
      }
    }
  }
  for (const i of ids.sort()) if (!seen.has(i)) order.push(i);
  const depth = new Map(ids.map((i) => [i, 0]));
  for (const n of order)
    for (const nb of adj.get(n)) depth.set(nb, Math.max(depth.get(nb), depth.get(n) + 1));
  return depth;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.json')) out.push(p);
  }
  return out;
}

const rows = [];
let files = 0;
let diagrams = 0;
for (const path of walk(CONTENT)) {
  let bundle;
  try {
    bundle = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    console.error(`  (skipped unparseable ${relative(ROOT, path)})`);
    continue;
  }
  files++;
  for (const lesson of bundle.lessons ?? []) {
    for (const w of lesson.content?.widgets ?? []) {
      if (w.type !== 'context-diagram') continue;
      const d = w.props?.diagram;
      if (!d?.nodes?.length) continue;
      diagrams++;
      const nodes = d.nodes;
      const edges = d.edges ?? [];
      const typeOf = new Map(nodes.map((n) => [n.id, n.type]));
      let biggestRow = 0;
      let flat = 0;
      let backward = 0;
      let maxSpan = 0;
      if (d.type === 'architecture') {
        const sizes = new Map();
        for (const n of nodes) {
          const r = archRow(n.type);
          sizes.set(r, (sizes.get(r) ?? 0) + 1);
        }
        biggestRow = Math.max(...sizes.values());
        for (const e of edges) {
          if (!typeOf.has(e.from) || !typeOf.has(e.to)) continue;
          const a = archRow(typeOf.get(e.from));
          const b = archRow(typeOf.get(e.to));
          if (a === b) flat++;
          else if (b < a) backward++;
        }
      } else {
        const depth = flowRanks(nodes, edges);
        const sizes = new Map();
        for (const n of nodes) sizes.set(depth.get(n.id), (sizes.get(depth.get(n.id)) ?? 0) + 1);
        biggestRow = Math.max(...sizes.values());
        for (const e of edges) {
          if (!depth.has(e.from) || !depth.has(e.to)) continue;
          const span = depth.get(e.to) - depth.get(e.from);
          maxSpan = Math.max(maxSpan, span);
          if (span === 0) flat++;
          else if (span < 0) backward++;
        }
      }
      rows.push({
        lesson: lesson.id,
        type: d.type,
        n: nodes.length,
        e: edges.length,
        biggestRow,
        flat,
        backward,
        maxSpan,
      });
    }
  }
}

rows.sort(
  (a, b) =>
    b.flat + b.backward - (a.flat + a.backward) ||
    b.biggestRow - a.biggestRow ||
    a.lesson.localeCompare(b.lesson)
);

console.log(`\n=== diagram layout audit (read-only) ===`);
console.log(`${files} bundles, ${diagrams} context-diagrams\n`);
const byType = new Map();
for (const r of rows) byType.set(r.type, (byType.get(r.type) ?? 0) + 1);
console.log('by type:', [...byType.entries()].map(([t, c]) => `${t}=${c}`).join(', '));

console.log('\nlesson                          type            n/e   biggestRow  flat  back');
for (const r of rows) {
  console.log(
    `${r.lesson.padEnd(31)} ${r.type.padEnd(15)} ${String(r.n).padStart(2)}/${String(r.e).padStart(2)}  ` +
      `${String(r.biggestRow).padStart(10)}  ${String(r.flat).padStart(4)}  ${String(r.backward).padStart(4)}`
  );
}

const candidates = rows.filter((r) => r.type === 'architecture' && (r.flat + r.backward > 0 || r.biggestRow >= 4));
console.log(`\nCONVERSION CANDIDATES (architecture whose meaning is a dependency flow): ${candidates.length}`);
for (const r of candidates) {
  console.log(
    `  - ${r.lesson}: ${r.flat} sideways + ${r.backward} inverted edge(s), ` +
      `${r.biggestRow} nodes on one row -> re-type as 'flow' if it has an input and an output ` +
      `and no decision node with <2 branches`
  );
}
const crowded = rows.filter((r) => r.type !== 'architecture' && r.biggestRow >= 4);
console.log(`\nCROWDED (>=4 nodes share one rank, any type): ${crowded.length}`);
for (const r of crowded) console.log(`  - ${r.lesson} (${r.type}): ${r.biggestRow} on one rank`);
console.log('\nNothing was written. This is a worklist, not a gate.');