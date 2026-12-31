/**
 * One-shot, self-verifying promotion of sd10 Part B (3 lessons).
 *
 * Appends the verified draft lessons to the live sd10-more-cases bundle by STRING
 * surgery, so the three Part A lessons stay byte-for-byte untouched (append-only,
 * AGENTS.md section 8). It refuses to write unless every check passes, backs up the
 * original to _removed/, and is idempotent (a second run is a no-op).
 *
 * Run:  node scripts/promote-sd10b.mjs
 * Then: npm run validate:content   (and npx vitest run for the full schema gate)
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const livePath = join(root, 'src', 'content', 'system-design', 'sd10-more-cases.json');
const draftPath = join(root, 'src', 'content', '_drafts', 'system-design', 'sd10-partB.lessons.json');
const bytes = (s) => Buffer.byteLength(s, 'utf8');

const NEW_IDS = ['sd-case-job-scheduler', 'sd-case-payment', 'sd-case-file-sync'];
const PART_A = ['sd-case-typeahead', 'sd-case-leaderboard', 'sd-case-distributed-queue'];

const liveText = readFileSync(livePath, 'utf8');
const data = JSON.parse(liveText); // authoritative parse of the real file
if (data.kind !== 'track-module' || data.module?.id !== 'sd10-more-cases') {
  throw new Error('live file is not the sd10-more-cases bundle');
}
const ids = data.lessons.map((l) => l.id);
const present = NEW_IDS.filter((id) => ids.includes(id));
if (present.length === NEW_IDS.length) {
  console.log('[promote-sd10b] all three Part B lessons already present; no-op. lessons=' + ids.length);
  process.exit(0);
}
if (present.length !== 0) {
  throw new Error('partial Part B state detected (some but not all present): ' + JSON.stringify(present));
}
if (ids.length !== 3 || ids[0] !== PART_A[0] || ids[1] !== PART_A[1] || ids[2] !== PART_A[2]) {
  throw new Error('expected exactly ' + JSON.stringify(PART_A) + ', got ' + JSON.stringify(ids));
}

const draftText = readFileSync(draftPath, 'utf8').trim();
const lessons = JSON.parse(draftText);
if (!Array.isArray(lessons) || lessons.length !== 3) throw new Error('draft must be an array of 3 lessons');
lessons.forEach((lesson, i) => {
  if (lesson.id !== NEW_IDS[i]) throw new Error('draft lesson ' + i + ' id is not ' + NEW_IDS[i]);
  if (lesson.metadata?.difficulty !== 'advanced') throw new Error(lesson.id + ' is not advanced');
  // depth floor (audit method: whitespace split, code included)
  const words = lesson.content.markdown.split(/\s+/).filter(Boolean).length;
  if (words < 2000) throw new Error(lesson.id + ' under advanced floor: ' + words + ' < 2000');
  // marker parity both directions
  const markers = new Set([...lesson.content.markdown.matchAll(/\{\{widget:([^}]+)\}\}/g)].map((m) => m[1]));
  const wids = new Set(lesson.content.widgets.map((w) => w.id));
  for (const m of markers) if (!wids.has(m)) throw new Error(lesson.id + ' marker without widget: ' + m);
  for (const w of wids) if (!markers.has(w)) throw new Error(lesson.id + ' widget without marker: ' + w);
  for (const w of lesson.content.widgets) {
    if (w.type === 'context-diagram') {
      const d = w.props.diagram;
      if (d.nodes.length < 2 || d.nodes.length > 8) throw new Error(lesson.id + ' diagram nodes out of range');
      if (d.edges.length < 1 || d.edges.length > 10) throw new Error(lesson.id + ' diagram edges out of range');
      for (const e of d.edges) if (e.label && e.label.length > 15) throw new Error(lesson.id + ' edge label > 15: ' + e.label);
      for (const n of d.nodes) if (n.label.length > 20) throw new Error(lesson.id + ' node label > 20: ' + n.label);
      if (d.type === 'flow') {
        if (!d.nodes.some((n) => n.type === 'input')) throw new Error(lesson.id + ' flow lacks input');
        if (!d.nodes.some((n) => n.type === 'output')) throw new Error(lesson.id + ' flow lacks output');
      }
      for (const n of d.nodes) {
        if (n.type === 'decision' && d.edges.filter((e) => e.from === n.id).length < 2) {
          throw new Error(lesson.id + ' decision < 2 branches: ' + n.id);
        }
      }
    }
    if (w.type === 'trade-off') {
      if (w.props.options.length < 2 || w.props.options.length > 4) throw new Error(lesson.id + ' trade-off options out of range');
      for (const o of w.props.options) for (const v of Object.values(o.metrics)) if (v < 1 || v > 10) throw new Error(lesson.id + ' metric out of 1..10');
    }
    if (w.type === 'mutator') {
      if (!Array.isArray(w.props.testCases) || w.props.testCases.length === 0) throw new Error(lesson.id + ' mutator has no test cases');
      for (const tc of w.props.testCases) if (!tc.includes('=>')) throw new Error(lesson.id + ' mutator test missing => : ' + tc);
    }
  }
});

// append by string surgery: replace the final ']}' (lessons] root}) with ', <lessons>]}'
if (!liveText.endsWith(']}')) throw new Error('unexpected live tail; refusing to append');
if (draftText[0] !== '[' || draftText[draftText.length - 1] !== ']') throw new Error('draft is not a bare JSON array');
const inner = draftText.slice(1, -1); // strip the outer array brackets
const next = liveText.slice(0, -2) + ', ' + inner + ']}';
const reparsed = JSON.parse(next); // must parse before we write
if (reparsed.lessons.length !== 6) throw new Error('post-append lesson count != 6');
NEW_IDS.forEach((id, i) => {
  if (reparsed.lessons[3 + i].id !== id) throw new Error('appended lesson ' + i + ' is not ' + id);
});
// existing lessons byte-untouched: the prefix is identical by construction
if (next.slice(0, liveText.length - 2) !== liveText.slice(0, -2)) throw new Error('prefix changed');
// envelope unchanged
if (JSON.stringify(reparsed.module) !== JSON.stringify(data.module)) throw new Error('module envelope changed');
if (reparsed.kind !== data.kind) throw new Error('kind changed');

// backup, write, re-read
const removed = join(root, '_removed');
if (!existsSync(removed)) mkdirSync(removed, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
writeFileSync(join(removed, 'sd10-more-cases.before-partB-' + stamp + '.json'), liveText);
writeFileSync(livePath, next);
const reread = readFileSync(livePath, 'utf8');
if (reread !== next) throw new Error('write/read mismatch');

const wordReport = lessons.map((l) => l.id + '=' + l.content.markdown.split(/\s+/).filter(Boolean).length).join(', ');
console.log('[promote-sd10b] appended 3 lessons (' + wordReport + ' words).');
console.log('[promote-sd10b] bytes ' + bytes(liveText) + ' -> ' + bytes(reread) + ' (predicted 107515); lessons ' + reparsed.lessons.length);
console.log('[promote-sd10b] backup in _removed/. Now run: npm run validate:content');
