/**
 * One-shot repair for the two hand-assembled bundles that dropped/added a closing
 * brace. This script is SELF-VERIFYING: it only writes a file back if the repaired
 * text passes JSON.parse AND the lesson count matches the expected value. If any
 * check fails it leaves the file untouched and exits non-zero, so it can never
 * corrupt a bundle further.
 *
 *   node scripts/repair-content.mjs
 *
 * Defects being repaired (both are single-brace errors at a known location):
 *  - sd02-data-consistency.json: the file tail after the last widget's widgetId
 *    is missing the lessons-array `]` closer. Fix: truncate after the last
 *    `"widgetId": "sd-model-lab"` and append the canonical bundle tail.
 *  - sd06-case-studies.json: (a) the geo->collab lesson junction is missing one
 *    `}` (widget close); (b) the file tail has one extra `}` before the final `]}`.
 *
 * After running this, confirm with:  npm run validate:content
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const SD = join(ROOT, 'src', 'content', 'system-design');

let failures = 0;

function verifyAndWrite(file, text, expectedLessons, expectedModule) {
  let bundle;
  try {
    bundle = JSON.parse(text);
  } catch (err) {
    console.error(`[repair] ${file}: still not valid JSON after repair - ${err.message}`);
    failures++;
    return;
  }
  if (bundle.kind !== 'track-module') {
    console.error(`[repair] ${file}: kind is not track-module`);
    failures++;
    return;
  }
  const n = Array.isArray(bundle.lessons) ? bundle.lessons.length : 0;
  if (n !== expectedLessons) {
    console.error(`[repair] ${file}: expected ${expectedLessons} lessons, parsed ${n}`);
    failures++;
    return;
  }
  if (bundle.module && bundle.module.id !== expectedModule) {
    console.error(`[repair] ${file}: module id mismatch (${bundle.module.id})`);
    failures++;
    return;
  }
  writeFileSync(file, text, 'utf8');
  console.log(`[repair] ${file}: OK - ${n} lessons, module ${expectedModule}, JSON.parse passed (${text.length} bytes)`);
}

function count(haystack, needle) {
  let c = 0;
  let i = haystack.indexOf(needle);
  while (i !== -1) {
    c++;
    i = haystack.indexOf(needle, i + needle.length);
  }
  return c;
}

// ---- sd02: rebuild the tail after the last widget's widgetId ----
{
  const file = join(SD, 'sd02-data-consistency.json');
  const text = readFileSync(file, 'utf8');
  const anchor = '"widgetId": "sd-model-lab"';
  const i = text.lastIndexOf(anchor);
  if (i === -1) {
    console.error(`[repair] sd02: anchor not found (${anchor})`);
    failures++;
  } else {
    // After the last prop of the last widget of the last lesson, the only legal
    // closers are: props} widget} widgets] content} lesson} lessons] root}
    const fixed = text.slice(0, i + anchor.length) + '}}]}}]}';
    verifyAndWrite(file, fixed, 4, 'sd02-data-consistency');
  }
}

// ---- sd06: junction fix + tail fix ----
{
  const file = join(SD, 'sd06-case-studies.json');
  let text = readFileSync(file, 'utf8');

  const junctionFind = '"label": "no"}]}}]}}, {"id": "sd-case-collab"';
  const junctionReplace = '"label": "no"}]}}}]}}, {"id": "sd-case-collab"';
  const jc = count(text, junctionFind);
  if (jc !== 1) {
    console.error(`[repair] sd06: geo->collab junction expected once, found ${jc}`);
    failures++;
  } else {
    text = text.replace(junctionFind, junctionReplace);
  }

  const tailFindNoNl = '}}]}}]}}}]}';
  const tailReplace = '}}]}}]}}]}';
  // The file has no trailing newline; match the exact 11-closer tail.
  const tc = count(text, tailFindNoNl);
  if (tc !== 1) {
    console.error(`[repair] sd06: tail expected once, found ${tc} (leaving tail unchanged)`);
    failures++;
  } else {
    text = text.replace(tailFindNoNl, tailReplace);
  }

  verifyAndWrite(file, text, 11, 'sd06-case-studies');
}

if (failures > 0) {
  console.error(`\n[repair] ${failures} check(s) failed - no unsafe writes were made for the failing file(s).`);
  process.exit(1);
}
console.log('\n[repair] done. Now run: npm run validate:content');
