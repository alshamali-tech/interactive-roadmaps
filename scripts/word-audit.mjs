/**
 * Full per-lesson word re-audit — the executable source of truth for the
 * depth contract (beginner >= 1200, intermediate >= 1600, advanced >= 2000).
 *
 * Run:  npm run audit:words
 *       node scripts/word-audit.mjs --write   (also records totals into
 *                                              _drafts/backend/topics.json)
 *
 * It decodes every live `kind: "track-module"` bundle, counts words on the
 * decoded markdown (whitespace split, same method used during authoring),
 * checks each lesson against its difficulty floor, and sums minutes/widgets.
 * Plain Node, run by the owner as a gate.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const contentDir = join(root, 'src', 'content');
const FLOORS = { beginner: 1200, intermediate: 1600, advanced: 2000 };

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '_drafts' || name === '_removed' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.json')) out.push(p);
  }
  return out;
}

const words = (md) => md.split(/\s+/).filter(Boolean).length;
const rows = [];
const violations = [];
let totalWords = 0, totalMinutes = 0, totalWidgets = 0, lessonCount = 0;
const byModule = {};

for (const file of walk(contentDir)) {
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
  if (!data || data.kind !== 'track-module' || !Array.isArray(data.lessons)) continue;
  const mod = data.module?.id ?? relative(contentDir, file);
  byModule[mod] = { lessons: 0, words: 0, minutes: 0, widgets: 0 };
  for (const lesson of data.lessons) {
    const md = lesson.content?.markdown ?? '';
    const w = words(md);
    const mins = lesson.metadata?.estimatedMinutes ?? 0;
    const diff = lesson.metadata?.difficulty ?? 'beginner';
    const widgets = lesson.content?.widgets?.length ?? 0;
    const floor = FLOORS[diff] ?? 1200;
    lessonCount++; totalWords += w; totalMinutes += mins; totalWidgets += widgets;
    byModule[mod].lessons++; byModule[mod].words += w; byModule[mod].minutes += mins; byModule[mod].widgets += widgets;
    rows.push({ module: mod, id: lesson.id, diff, words: w, floor, ok: w >= floor, minutes: mins, widgets });
    if (w < floor) violations.push(`${mod}/${lesson.id}: ${w} words < ${floor} (${diff})`);
  }
}

rows.sort((a, b) => a.module.localeCompare(b.module) || a.id.localeCompare(b.id));
console.log('module'.padEnd(34), 'lesson'.padEnd(30), 'diff'.padEnd(13), 'words', 'floor', 'ok');
for (const r of rows) {
  console.log(r.module.padEnd(34), r.id.padEnd(30), r.diff.padEnd(13), String(r.words).padStart(5), String(r.floor).padStart(5), r.ok ? 'ok' : 'UNDER');
}
console.log('\n--- totals ---');
console.log(`lessons: ${lessonCount}  widgets: ${totalWidgets}`);
console.log(`words:   ${totalWords}`);
console.log(`minutes: ${totalMinutes}  (= ${(totalMinutes / 60).toFixed(1)} h)`);
console.log(`modules: ${Object.keys(byModule).length}`);
if (violations.length) {
  console.log('\nFLOOR VIOLATIONS:\n' + violations.join('\n'));
} else {
  console.log('\nAll lessons meet their difficulty floor.');
}

if (process.argv.includes('--write')) {
  const topicsPath = join(contentDir, '_drafts', 'backend', 'topics.json');
  const topics = JSON.parse(readFileSync(topicsPath, 'utf8'));
  topics.wordAudit = {
    generatedBy: 'scripts/word-audit.mjs',
    lessons: lessonCount, widgets: totalWidgets,
    totalWords, totalMinutes, totalHours: Math.round((totalMinutes / 60) * 10) / 10,
    modules: Object.keys(byModule).length,
    floorViolations: violations,
    byModule,
  };
  writeFileSync(topicsPath, JSON.stringify(topics, null, 1) + '\n');
  console.log(`\nWrote wordAudit block into ${relative(root, topicsPath)}`);
}

process.exit(violations.length ? 1 : 0);
