/**
 * One-shot, self-verifying promotion of sd-boundary-depth (sd08 Part B).
 *
 * Appends the verified draft lesson to the live sd08 bundle by STRING surgery,
 * so the two existing lessons stay byte-for-byte untouched (append-only, AGENTS.md
 * section 8). It refuses to write unless every check passes, backs up the original
 * to _removed/, and is idempotent (a second run is a no-op).
 *
 * Run:  node scripts/promote-sd08b.mjs
 * Then: npm run validate:content   (and npx vitest run for the full schema gate)
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const livePath = join(root, 'src', 'content', 'system-design', 'sd08-patterns-depth.json');
const draftPath = join(root, 'src', 'content', '_drafts', 'system-design', 'sd-boundary-depth.lesson.json');
const bytes = (s) => Buffer.byteLength(s, 'utf8');

const liveText = readFileSync(livePath, 'utf8');
const data = JSON.parse(liveText); // authoritative parse of the real file
if (data.kind !== 'track-module' || data.module?.id !== 'sd08-patterns-depth') {
  throw new Error('live file is not the sd08-patterns-depth bundle');
}
const ids = data.lessons.map((l) => l.id);
if (ids.includes('sd-boundary-depth')) {
  console.log('[promote-sd08b] sd-boundary-depth already present; no-op. lessons=' + ids.length);
  process.exit(0);
}
if (ids.length !== 2 || ids[0] !== 'sd-pubsub-choreography' || ids[1] !== 'sd-cqrs-eventsourcing') {
  throw new Error('expected exactly [sd-pubsub-choreography, sd-cqrs-eventsourcing], got ' + JSON.stringify(ids));
}

const draftText = readFileSync(draftPath, 'utf8').trim();
const lesson = JSON.parse(draftText);
if (lesson.id !== 'sd-boundary-depth') throw new Error('draft lesson id is not sd-boundary-depth');
if (lesson.metadata?.difficulty !== 'advanced') throw new Error('draft is not advanced');

// depth floor (audit method: whitespace split, code included)
const words = lesson.content.markdown.split(/\s+/).filter(Boolean).length;
if (words < 2000) throw new Error('draft under advanced floor: ' + words + ' < 2000');

// marker parity both directions
const markers = new Set([...lesson.content.markdown.matchAll(/\{\{widget:([^}]+)\}\}/g)].map((m) => m[1]));
const wids = new Set(lesson.content.widgets.map((w) => w.id));
for (const m of markers) if (!wids.has(m)) throw new Error('marker without widget: ' + m);
for (const w of wids) if (!markers.has(w)) throw new Error('widget without marker: ' + w);

// diagram caps + edge label cap (DiagramSchema)
for (const w of lesson.content.widgets) {
  if (w.type === 'context-diagram') {
    const d = w.props.diagram;
    if (d.nodes.length < 2 || d.nodes.length > 8) throw new Error('diagram nodes out of range');
    if (d.edges.length < 1 || d.edges.length > 10) throw new Error('diagram edges out of range');
    for (const e of d.edges) if (e.label && e.label.length > 15) throw new Error('edge label > 15: ' + e.label);
    for (const n of d.nodes) if (n.label.length > 20) throw new Error('node label > 20: ' + n.label);
  }
  if (w.type === 'trade-off') {
    if (w.props.options.length < 2 || w.props.options.length > 4) throw new Error('trade-off options out of range');
    for (const o of w.props.options) for (const v of Object.values(o.metrics)) if (v < 1 || v > 10) throw new Error('metric out of 1..10');
  }
}

// append by string surgery: replace the final ']}' (lessons] root}) with ', <lesson>]}'
if (!liveText.endsWith(']}')) throw new Error('unexpected live tail; refusing to append');
const next = liveText.slice(0, -2) + ', ' + draftText + ']}';
const reparsed = JSON.parse(next); // must parse before we write
if (reparsed.lessons.length !== 3) throw new Error('post-append lesson count != 3');
if (reparsed.lessons[2].id !== 'sd-boundary-depth') throw new Error('appended lesson is not last');
// existing lessons byte-untouched: the prefix is identical by construction
if (next.slice(0, liveText.length - 2) !== liveText.slice(0, -2)) throw new Error('prefix changed');

// backup, write, re-read
const removed = join(root, '_removed');
if (!existsSync(removed)) mkdirSync(removed, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
writeFileSync(join(removed, 'sd08-patterns-depth.before-boundary-' + stamp + '.json'), liveText);
writeFileSync(livePath, next);
const reread = readFileSync(livePath, 'utf8');
if (reread !== next) throw new Error('write/read mismatch');

console.log('[promote-sd08b] appended sd-boundary-depth (' + words + ' words).');
console.log('[promote-sd08b] bytes ' + bytes(liveText) + ' -> ' + bytes(reread) + ' (predicted 55873); lessons ' + reparsed.lessons.length);
console.log('[promote-sd08b] backup in _removed/. Now run: npm run validate:content');
