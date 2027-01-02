/**
 * Rubric grading — pure math over a lesson's rubric + the learner's recorded
 * evidence (engine/signals.ts). No React, no storage, no clock: fully unit-testable.
 *
 * The guided-project briefs define a 100-point rubric:
 *   Correctness 40 = round(40 × gates_passed / 12) · Tests 15 · Failure handling 20
 *   · Clean design 15 · Observability 10.  Bands: ≥90 distinction · 75–89 solid ·
 *   60–74 pass with gaps · <60 redo.
 * This module reproduces that exactly (Math.round per criterion, so 11/12 → 37,
 * the mock-only ceiling p7 states) and generalizes to any weighted rubric.
 *
 * Honesty: `gates` counts are self-reported and `manual` deliverables self-attested —
 * a static site cannot run the learner's repo or see their deploy. The UI says so.
 * Widget activity (the auto-collected part) is shown as supporting evidence by the
 * panel, not scored here, because the briefs' point math is fixed at 100.
 */
import type { Rubric, RubricCriterion } from '@/engine/generatorSchema';

export type RubricBand = 'distinction' | 'solid' | 'pass' | 'redo';

/** The guided-project band scale (matches every backend project brief). */
export function rubricBand(percent: number): RubricBand {
  if (percent >= 90) return 'distinction';
  if (percent >= 75) return 'solid';
  if (percent >= 60) return 'pass';
  return 'redo';
}

export const BAND_LABEL: Record<RubricBand, string> = {
  distinction: 'Distinction',
  solid: 'Solid',
  pass: 'Pass with gaps',
  redo: 'Redo',
};

export interface CriterionResult {
  criterion: RubricCriterion;
  /** Points earned (0..weight), rounded per criterion for `gates`. */
  earned: number;
  met: boolean;
  /** Present for `gates` criteria: the clamped recorded count. */
  gatesPassed?: number;
}

export interface RubricGrade {
  results: CriterionResult[];
  earned: number;
  total: number;
  /** 0..100, rounded. */
  percent: number;
  passed: boolean;
  band: RubricBand;
}

export interface RubricEvidence {
  /** criterionId → recorded gates passed. */
  gates: Record<string, number>;
  /** criterionId → attestation timestamp (presence = attested). */
  attest: Record<string, unknown>;
}

function clampInt(n: unknown, max: number): number {
  return typeof n === 'number' && Number.isFinite(n)
    ? Math.max(0, Math.min(max, Math.floor(n)))
    : 0;
}

/** Pure: grade a rubric against recorded evidence. Same inputs → same grade. */
export function gradeRubric(rubric: Rubric, evidence: RubricEvidence): RubricGrade {
  let earned = 0;
  let total = 0;
  const results: CriterionResult[] = rubric.criteria.map((criterion) => {
    total += criterion.weight;
    let points: number;
    let gatesPassed: number | undefined;
    if (criterion.evidence.kind === 'gates') {
      const passed = clampInt(evidence.gates[criterion.id], criterion.evidence.total);
      gatesPassed = passed;
      points = Math.round((criterion.weight * passed) / criterion.evidence.total);
    } else {
      points = evidence.attest[criterion.id] !== undefined ? criterion.weight : 0;
    }
    earned += points;
    return { criterion, earned: points, met: points === criterion.weight, gatesPassed };
  });
  const percent = total > 0 ? Math.round((earned / total) * 100) : 0;
  return {
    results,
    earned,
    total,
    percent,
    passed: percent >= rubric.passScore,
    band: rubricBand(percent),
  };
}
