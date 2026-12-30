/**
 * Executable widget audit — the scalable answer to "review every widget".
 *
 * contentValidation.test.ts proves every widget is *schema-valid* and every marker
 * matches. This suite goes further and *runs* the authored widget code, catching the
 * defect classes that schema validation cannot see and that have actually bitten this
 * project: a sandbox whose processFunction throws on its own default input, a mutator
 * whose "broken" code already passes every test (nothing to fix), and a trade-off with
 * out-of-range metrics. It mirrors the real runtime semantics of Sandbox.tsx and
 * Mutator.tsx so a pass here means the widget behaves, not just that it parses.
 *
 * Hard assertions (must pass): sandbox runs on its default without throwing; mutator
 * broken code fails >= 1 test; trade-off shape is sane. Tolerance and dead-input findings
 * for key=value labs are *reported* (console.warn) rather than asserted, so a legacy lab
 * surfaces as a finding to fix instead of silently breaking the whole suite.
 *
 * No custom CLI script: this runs under the existing Vitest runner (AGENTS.md).
 */
import { describe, it, expect } from 'vitest';
import { WidgetConfigSchema } from './generatorSchema';
import type { WidgetConfig } from './generatorSchema';

interface LooseLesson {
  id?: string;
  content?: { markdown?: string; widgets?: WidgetConfig[] };
}

// Raw + guarded parse: a malformed bundle must surface as a named test failure, not
// kill the suite at load time with an unattributed Vite JSON error.
const jsonFiles = import.meta.glob('../content/**/*.json', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const unreadableJson: string[] = [];
const parsedJson: [string, unknown][] = [];
for (const [filePath, text] of Object.entries(jsonFiles)) {
  try {
    parsedJson.push([filePath, JSON.parse(text)]);
  } catch (error) {
    unreadableJson.push(`${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const widgets: { lessonId: string; widget: WidgetConfig }[] = [];
for (const [filePath, data] of parsedJson) {
  if (filePath.includes('/_drafts/')) continue;
  if (!data || typeof data !== 'object') continue;
  const obj = data as { kind?: unknown; lessons?: unknown };
  if (obj.kind !== 'track-module' || !Array.isArray(obj.lessons)) continue;
  for (const lesson of obj.lessons as LooseLesson[]) {
    for (const w of lesson.content?.widgets ?? []) {
      const parsed = WidgetConfigSchema.safeParse(w);
      if (parsed.success) widgets.push({ lessonId: String(lesson.id), widget: parsed.data });
    }
  }
}

// ── Sandbox executor: mirrors Sandbox.tsx computeOutput exactly ──────────────
function runSandbox(processFunction: string, input: string): { out: string; err: string | null } {
  try {
    // Authored lesson code, run the same way the widget runs it. Strict mode; the
    // function body is authored content, never learner input in this audit.
    // eslint-disable-next-line no-new-func
    const executor = new Function(
      'input',
      `"use strict";\n${processFunction}\nif (typeof process !== "function") { throw new Error("must define process(input)"); }\nreturn process(input);`
    );
    const result = executor(input);
    return { out: result == null ? '' : String(result), err: null };
  } catch (e) {
    return { out: '', err: e instanceof Error ? e.message : String(e) };
  }
}

// ── Mutator semantics: ported from Mutator.tsx ───────────────────────────────
function parseTestCase(raw: string): { call: string; expected: string } | null {
  const i = raw.lastIndexOf('=>');
  if (i === -1) return null;
  const call = raw.slice(0, i).trim();
  const expected = raw.slice(i + 2).trim();
  return call && expected ? { call, expected } : null;
}
function parseExpected(raw: string): unknown {
  const t = raw.trim();
  if (t === 'null') return null;
  if (t === 'undefined') return undefined;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  try {
    // Authored expected literals are JS (unquoted keys), not JSON — same as Mutator.tsx.
    // eslint-disable-next-line no-new-func
    return new Function(`return (${t})`)();
  } catch {
    return t;
  }
}
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
function runMutator(brokenCode: string, call: string): { actual: unknown; error: string | null } {
  try {
    // Runs the authored broken code against an authored test call — the exercise itself.
    // eslint-disable-next-line no-new-func
    const fn = new Function(`"use strict";\n${brokenCode}\nreturn (${call});`);
    return { actual: fn(), error: null };
  } catch (e) {
    return { actual: undefined, error: e instanceof Error ? e.message : String(e) };
  }
}

const byType = (t: string) => widgets.filter((w) => w.widget.type === t);
const toleranceFindings: string[] = [];
const deadKeyFindings: string[] = [];

describe('widget audit — census', () => {
  it('every content JSON file parses', () => {
    // The app now skips an unparseable bundle instead of failing to build, so without
    // this assertion a broken file would only ever show up as a missing module.
    expect(unreadableJson).toEqual([]);
  });

  it('collects widgets non-vacuously and reports the type census', () => {
    expect(widgets.length).toBeGreaterThan(0);
    const census: Record<string, number> = {};
    for (const { widget } of widgets) census[widget.type] = (census[widget.type] ?? 0) + 1;
    // eslint-disable-next-line no-console
    console.info('[widget audit] census:', JSON.stringify(census), 'total', widgets.length);
    // Factual offline-coverage census. The old label called ALL socratic widgets
    // "provider-gated", which overstated it: interview/challenge widgets with an
    // authored question bank self-run / self-check with no provider. Report mode +
    // bank counts so provider dependence is visible, not guessed.
    const socratic = byType('socratic-chat');
    const modeCensus: Record<string, number> = {};
    let withBank = 0;
    for (const { widget } of socratic) {
      const p = widget.props as { mode?: string; challengeQuestions?: unknown[] };
      const mode = p.mode ?? 'tutor';
      modeCensus[mode] = (modeCensus[mode] ?? 0) + 1;
      if (Array.isArray(p.challengeQuestions) && p.challengeQuestions.length > 0) withBank++;
    }
    // eslint-disable-next-line no-console
    console.info('[widget audit] socratic-chat:', socratic.length, 'by mode:', JSON.stringify(modeCensus), '| with offline question bank:', withBank);
  });
});

describe('widget audit — sandbox runs on its default', () => {
  it.each(byType('sandbox').map((w) => [w.lessonId, w.widget.id, w.widget]))(
    '%s / %s',
    (lessonId, widgetId, widget) => {
      const props = (widget as { props: { processFunction?: string; initialState: string } }).props;
      if (!props.processFunction) return; // echo sandbox: input passes through, nothing to run
      // Capture into a const: TS property narrowing does not survive the .some()
      // callback below, so passing props.processFunction there is string|undefined.
      const pf = props.processFunction;
      const { err } = runSandbox(pf, props.initialState);
      expect(err, `sandbox ${widgetId} in ${lessonId} threw on its own default: ${err}`).toBeNull();

      // Report-only: key=value labs should tolerate reordering and have no dead keys.
      // Extract COMPLETE pairs: keys may contain digits (e2e, n1) and values may be
      // decimals (tls=1.3, avail=99.9), URLs (origin=https://app.example.com) or
      // pipe-lists (headers=content-type|authorization). The value class must mirror
      // the labs' own grammar ([^\s,]+ = any run that is not whitespace or a comma).
      // An earlier [A-Za-z0-9._-]+ class truncated at ':' and '|', so the reordered
      // probe fed a DIFFERENT config (origin=https, headers=content-type) and reported
      // a false "reorder changes output" finding for be-cors-csp-widget-1, whose parser
      // is in fact order-invariant (verified over all 120 permutations of its 5 pairs).
      const pairs = props.initialState.match(/[A-Za-z][A-Za-z0-9]*\s*[=:]\s*[^\s,]+/g);
      if (pairs && pairs.length >= 2 && /^\s*[A-Za-z][A-Za-z0-9]*\s*[=:]/.test(props.initialState)) {
        const base = runSandbox(pf, props.initialState).out;
        const reordered = runSandbox(pf, [...pairs].reverse().join(' ')).out;
        if (reordered !== base) toleranceFindings.push(`${lessonId}/${widgetId}: reorder changes output`);
        const TOGGLE: Record<string, string> = { no: 'yes', yes: 'no', open: 'closed', closed: 'open', up: 'down', down: 'up', on: 'off', off: 'on', true: 'false', false: 'true', fixed: 'sliding', sliding: 'fixed' };
        for (const pair of pairs) {
          // Split on the FIRST separator only: a URL value (https://...) contains
          // further ':' that a naive split(/[=:]/)[1] would truncate.
          const sep = pair.search(/[=:]/);
          const key = pair.slice(0, sep).trim();
          const val = pair.slice(sep + 1).trim();
          // Perturb with a value that can actually flip behaviour (numeric bump
          // or enum toggle), and also try removing the key. A key is only flagged
          // when NONE of those change the output - and even then it is usually a
          // conditional key, not a defect, so the label says verify.
          const alts = /^\d+(\.\d+)?$/.test(val) ? [String(Number(val) + 1), '999999'] : [(TOGGLE[val.toLowerCase()] || val + 'x'), '999999'];
          const removed = runSandbox(pf, props.initialState.replace(pair, '')).out;
          const changed = removed !== base || alts.some((alt) => runSandbox(pf, props.initialState.replace(pair, `${key}=${alt}`)).out !== base);
          if (!changed) {
            deadKeyFindings.push(`${lessonId}/${widgetId}: key "${key}" shows no output change under perturbation or removal (likely conditional/enum - verify manually)`);
          }
        }
      }
    }
  );
});

describe('widget audit — mutator broken code is genuinely broken', () => {
  it.each(byType('mutator').map((w) => [w.lessonId, w.widget.id, w.widget]))(
    '%s / %s',
    (lessonId, widgetId, widget) => {
      const props = (widget as { props: { brokenCode: string; testCases: string[] } }).props;
      expect(props.testCases.length, `mutator ${widgetId} has no tests`).toBeGreaterThan(0);
      let failures = 0;
      for (const raw of props.testCases) {
        const parsed = parseTestCase(raw);
        expect(parsed, `mutator ${widgetId}: unparseable test "${raw}"`).not.toBeNull();
        if (!parsed) continue;
        const { actual, error } = runMutator(props.brokenCode, parsed.call);
        const passed = error === null && deepEqual(actual, parseExpected(parsed.expected));
        if (!passed) failures++;
      }
      expect(failures, `mutator ${widgetId} in ${lessonId}: broken code passes ALL tests (nothing to fix)`).toBeGreaterThan(0);
    }
  );
});

describe('widget audit — trade-off shape', () => {
  it.each(byType('trade-off').map((w) => [w.lessonId, w.widget.id, w.widget]))(
    '%s / %s',
    (_lessonId, widgetId, widget) => {
      const props = (widget as { props: { options: { metrics: Record<string, number> }[] } }).props;
      expect(props.options.length).toBeGreaterThanOrEqual(2);
      expect(props.options.length).toBeLessThanOrEqual(4);
      for (const opt of props.options) {
        for (const [k, v] of Object.entries(opt.metrics)) {
          expect(v, `${widgetId} metric ${k} out of 1-10`).toBeGreaterThanOrEqual(1);
          expect(v, `${widgetId} metric ${k} out of 1-10`).toBeLessThanOrEqual(10);
        }
      }
    }
  );
});

describe('widget audit — findings report (report-only)', () => {
  it('logs tolerance and dead-key findings for key=value labs', () => {
    if (toleranceFindings.length) {
      // eslint-disable-next-line no-console
      console.warn('[widget audit] tolerance findings:\n' + toleranceFindings.join('\n'));
    }
    if (deadKeyFindings.length) {
      // eslint-disable-next-line no-console
      console.warn('[widget audit] dead-key findings:\n' + deadKeyFindings.join('\n'));
    }
    // eslint-disable-next-line no-console
    console.info(`[widget audit] tolerance findings: ${toleranceFindings.length}, dead-key findings: ${deadKeyFindings.length}`);
    expect(true).toBe(true);
  });
});
