/**
 * Rubric grading + schema + corpus integrity.
 *
 * The grading math is pinned to the guided-project briefs (Correctness 40 =
 * round(40 × gates/12), so 11/12 → 37, the p7 mock-only ceiling). The corpus test
 * validates every shipped rubric and pins the all-or-nothing application: the eight
 * m40 projects either all carry a rubric or none do (a partial run is a bug).
 */
import { describe, it, expect } from 'vitest';
import { gradeRubric, rubricBand } from './rubric';
import { RubricSchema, type Rubric } from './generatorSchema';
import { loadJsonTracks } from '@/curriculum/jsonTracks';

const PROJECT_IDS = [
  'be-proj-crud',
  'be-proj-auth',
  'be-proj-cache-queue',
  'be-proj-observe',
  'be-proj-search',
  'be-proj-distributed',
  'be-proj-ai',
  'be-proj-refactor',
];

/**
 * The four FRONTEND graded builds (fe40-projects). Unlike the backend groups
 * these are authored inline with the lesson, not applied by a script, so they
 * are always present — but they are still a distinct group: a rubric appearing
 * on any OTHER lesson is a bug this test must catch.
 */
const FE_PROJECT_IDS = [
  'fe-proj-dashboard',
  'fe-proj-storefront',
  'fe-proj-realtime',
  'fe-proj-capstone',
];

/**
 * The two AI graded builds (ai40-projects). Like the frontend group these are
 * authored inline with the lesson rather than applied by a script, and they use
 * the same 100-point shape (correctness 40 from twelve gates, passScore 60). They
 * are still a DISTINCT group: a rubric on any other lesson is a bug.
 */
const AI_PROJECT_IDS = ['ai-proj-prompt-library', 'ai-proj-assistant'];

/** The four capstones graded by scripts/add-capstone-rubrics.mjs. */
const CAPSTONE_IDS = [
  'be-capstone-crud-api',
  'be-capstone-production',
  'be-capstone-scale',
  'be-capstone-ai',
];

/** A minimal two-criterion rubric shaped like the projects' correctness + tests. */
const fixture: Rubric = {
  passScore: 60,
  criteria: [
    { id: 'correctness', title: 'Correctness', weight: 40, evidence: { kind: 'gates', total: 12 } },
    { id: 'tests', title: 'Tests', weight: 15, evidence: { kind: 'manual' } },
  ],
};

describe('gradeRubric', () => {
  it('reproduces the brief: 11/12 gates -> 37 correctness points', () => {
    const g = gradeRubric(fixture, { gates: { correctness: 11 }, attest: {} });
    expect(g.results[0].earned).toBe(37);
    expect(g.results[0].gatesPassed).toBe(11);
    expect(g.results[1].earned).toBe(0);
    expect(g.earned).toBe(37);
    expect(g.total).toBe(55);
  });

  it('12/12 -> 40 and an attested manual criterion earns full weight', () => {
    const g = gradeRubric(fixture, { gates: { correctness: 12 }, attest: { tests: 123 } });
    expect(g.earned).toBe(55);
    expect(g.percent).toBe(100);
    expect(g.passed).toBe(true);
    expect(g.band).toBe('distinction');
    expect(g.results.every((r) => r.met)).toBe(true);
  });

  it('clamps out-of-range / non-numeric gate counts', () => {
    expect(gradeRubric(fixture, { gates: { correctness: 99 }, attest: {} }).results[0].gatesPassed).toBe(12);
    expect(gradeRubric(fixture, { gates: { correctness: -5 }, attest: {} }).results[0].gatesPassed).toBe(0);
    expect(gradeRubric(fixture, { gates: { correctness: Number.NaN }, attest: {} }).results[0].gatesPassed).toBe(0);
    expect(gradeRubric(fixture, { gates: {}, attest: {} }).results[0].earned).toBe(0);
  });

  it('pass threshold and bands follow the project scale', () => {
    // 8 gates (27) + tests (15) = 42/55 = 76% -> solid, passed
    const g = gradeRubric(fixture, { gates: { correctness: 8 }, attest: { tests: 1 } });
    expect(g.earned).toBe(42);
    expect(g.percent).toBe(76);
    expect(g.passed).toBe(true);
    expect(g.band).toBe('solid');
    // 6 gates only = 20/55 = 36% -> redo, not passed
    const low = gradeRubric(fixture, { gates: { correctness: 6 }, attest: {} });
    expect(low.percent).toBe(36);
    expect(low.passed).toBe(false);
    expect(low.band).toBe('redo');
  });

  it('rubricBand boundaries', () => {
    expect(rubricBand(90)).toBe('distinction');
    expect(rubricBand(89)).toBe('solid');
    expect(rubricBand(75)).toBe('solid');
    expect(rubricBand(74)).toBe('pass');
    expect(rubricBand(60)).toBe('pass');
    expect(rubricBand(59)).toBe('redo');
  });
});

describe('RubricSchema', () => {
  it('accepts a valid rubric', () => {
    expect(RubricSchema.safeParse(fixture).success).toBe(true);
  });
  it('rejects duplicate criterion ids', () => {
    const dup = { ...fixture, criteria: [fixture.criteria[0], { ...fixture.criteria[1], id: 'correctness' }] };
    expect(RubricSchema.safeParse(dup).success).toBe(false);
  });
  it('rejects non-positive weights, bad gate totals, unknown evidence kinds, out-of-range passScore', () => {
    expect(RubricSchema.safeParse({ ...fixture, criteria: [{ ...fixture.criteria[0], weight: 0 }, fixture.criteria[1]] }).success).toBe(false);
    expect(RubricSchema.safeParse({ ...fixture, criteria: [{ ...fixture.criteria[0], evidence: { kind: 'gates', total: 0 } }, fixture.criteria[1]] }).success).toBe(false);
    expect(RubricSchema.safeParse({ ...fixture, criteria: [{ ...fixture.criteria[0], evidence: { kind: 'vibes' } }, fixture.criteria[1]] }).success).toBe(false);
    expect(RubricSchema.safeParse({ ...fixture, passScore: 0 }).success).toBe(false);
    expect(RubricSchema.safeParse({ ...fixture, criteria: [fixture.criteria[0]] }).success).toBe(false);
  });
  it('strips unknown keys (fingerprint parity with gen-catalog)', () => {
    const parsed = RubricSchema.parse({ ...fixture, bogus: 1, criteria: [{ ...fixture.criteria[0], extra: 'x' }, fixture.criteria[1]] });
    expect(parsed).not.toHaveProperty('bogus');
    expect(parsed.criteria[0]).not.toHaveProperty('extra');
  });
});

describe('shipped rubrics (corpus)', () => {
  it('every rubric is structurally valid; each group is all-or-nothing (8 projects, 4 capstones, 4 frontend, 2 AI)', async () => {
    const tracks = await loadJsonTracks();
    const lessons = tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons));
    const withRubric = lessons.filter((l) => l.rubric !== undefined);

    for (const l of withRubric) {
      const res = RubricSchema.safeParse(l.rubric);
      expect(res.success, `${l.id} rubric must parse`).toBe(true);
      const r = l.rubric!;
      expect(r.passScore).toBeGreaterThanOrEqual(1);
      expect(r.passScore).toBeLessThanOrEqual(100);
      const ids = r.criteria.map((c) => c.id);
      expect(new Set(ids).size, `${l.id} unique criterion ids`).toBe(ids.length);
      expect(r.criteria.reduce((s, c) => s + c.weight, 0), `${l.id} weights sum 100`).toBe(100);
      for (const c of r.criteria) {
        expect(c.weight, `${l.id}/${c.id} weight`).toBeGreaterThan(0);
        if (c.evidence.kind === 'gates') {
          expect(Number.isInteger(c.evidence.total)).toBe(true);
          expect(c.evidence.total).toBeGreaterThan(0);
        }
      }
    }

    // All-or-nothing PER SCRIPT: a partial run (e.g. 3 of 8) is a bug, not a state
    // to ship. The two scripts are independent, so each group is pinned separately.
    const projects = withRubric.filter((l) => PROJECT_IDS.includes(l.id));
    const capstones = withRubric.filter((l) => CAPSTONE_IDS.includes(l.id));
    const feProjects = withRubric.filter((l) => FE_PROJECT_IDS.includes(l.id));
    const aiProjects = withRubric.filter((l) => AI_PROJECT_IDS.includes(l.id));
    expect([0, PROJECT_IDS.length]).toContain(projects.length);
    expect([0, CAPSTONE_IDS.length]).toContain(capstones.length);
    // Authored inline, so these two groups are all-or-nothing by construction.
    expect([0, FE_PROJECT_IDS.length]).toContain(feProjects.length);
    expect([0, AI_PROJECT_IDS.length]).toContain(aiProjects.length);
    expect(
      projects.length + capstones.length + feProjects.length + aiProjects.length,
      'no rubric outside the four graded groups'
    ).toBe(withRubric.length);

    // The frontend and AI briefs use the same 100-point shape as the backend ones.
    for (const id of [...FE_PROJECT_IDS, ...AI_PROJECT_IDS]) {
      const l = lessons.find((x) => x.id === id);
      if (!l?.rubric) continue;
      expect(l.rubric.passScore, `${id} passScore 60`).toBe(60);
      const corr = l.rubric.criteria.find((c) => c.id === 'correctness');
      expect(corr?.evidence, `${id} correctness is 12 gates`).toEqual({ kind: 'gates', total: 12 });
    }

    if (projects.length === PROJECT_IDS.length) {
      for (const id of PROJECT_IDS) {
        const l = lessons.find((x) => x.id === id);
        expect(l?.rubric, `${id} must carry a rubric`).toBeDefined();
        const r = l!.rubric!;
        expect(r.passScore, `${id} passScore 60`).toBe(60);
        const corr = r.criteria.find((c) => c.id === 'correctness');
        expect(corr?.evidence).toEqual({ kind: 'gates', total: 12 });
      }
    }

    if (capstones.length === CAPSTONE_IDS.length) {
      // be-capstone-scale encodes the lesson's own rule: six gates, five is a pass.
      // Split 3+3 at weight 50 each, so 5/6 -> 50+33 = 83 and 4/6 -> 66/67.
      const scale = lessons.find((x) => x.id === 'be-capstone-scale')!.rubric!;
      expect(scale.passScore).toBe(83);
      expect(scale.criteria).toHaveLength(2);
      const [a, b] = scale.criteria;
      const score = (x: number, y: number) =>
        Math.round((a.weight * x) / 3) + Math.round((b.weight * y) / 3);
      expect(score(3, 2)).toBe(83);
      expect(score(2, 3)).toBe(83);
      expect(score(3, 3)).toBe(100);
      expect(score(2, 2)).toBeLessThan(83);
      expect(score(3, 1)).toBeLessThan(83);
    }
  });
});
