/**
 * Prof. Stack — chunked study sessions.
 *
 * A different teaching shape from the Socratic tutor: instead of answering a
 * question about the page you are reading, this runs a live tutoring session in
 * small chunks where the learner commits to a prediction *before* hearing the
 * explanation. That ordering is the point — retrieval and prediction before
 * exposition is what makes the material stick, so the loop is enforced by the
 * prompt and by the chunk tracker here, not left to model discretion.
 *
 * This module is pure (config in, string out) so the prompt and the turn rules can
 * be unit-tested without a model or a DOM. Persistence lives in studyStore.ts.
 * Word counting comes from `@/lib/wordStats`, shared with the staged pipeline, so a
 * "word" means the same thing in both — including that a code block costs none.
 */

import { countWords } from '@/lib/wordStats';

export const STUDY_DOMAINS = [
  'Backend',
  'Frontend',
  'AI',
  'System Design',
  'Architecture',
] as const;

export type StudyDomain = (typeof STUDY_DOMAINS)[number];

export const STUDY_LEVELS = ['Beginner', 'Mid', 'Senior'] as const;
export type StudyLevel = (typeof STUDY_LEVELS)[number];

/** The only three fields a learner is asked to edit. */
export interface StudyConfig {
  topic: string;
  domain: StudyDomain;
  level: StudyLevel;
}

/** Everything the prompt needs to know about the session's history. */
export interface StudyMemory {
  /** Chunk number this turn will produce, 1-based. */
  chunkIndex: number;
  /** Topic + a couple of specifics from earlier sessions, newest first. */
  previousSessions: Array<{
    topic: string;
    domain: StudyDomain;
    level: StudyLevel;
    weakSpots: string[];
  }>;
  /** Open questions the learner got wrong and has not re-answered yet. */
  weakSpots: string[];
  /** Weak spots the APP has scheduled as due for re-test this session (code-enforced). */
  dueWeakSpots: string[];
}

/** The literal stop token the model must end every chunk with. */
export const STOP_TOKEN = '--- YOUR BET, THEN I CONTINUE ---';

/**
 * Marker the model emits on a chunk where the learner's bet was wrong, so
 * `weakSpots` becomes real data instead of a promise in the prompt. A model that
 * never writes it costs nothing — the list simply stays empty, as it was before.
 */
export const WEAK_SPOT_MARKER = 'WEAK:';

/** Reads the `WEAK: <concept>` lines out of a chunk; longest accepted phrase is 60 chars.
 *  Anchored to the START of a line (optionally after a list/blockquote marker) so a
 *  sentence that merely mentions "WEAK:" mid-prose is not captured as a weak spot. */
export function extractWeakSpots(text: string): string[] {
  const found: string[] = [];
  for (const line of text.split('\n')) {
    const m = /^\s*(?:[-*•>]\s*)?WEAK:\s*(.+)$/i.exec(line);
    if (!m) continue;
    const spot = m[1].replace(/[*_`#]/g, '').trim();
    if (spot.length > 1 && spot.length <= 60 && !found.includes(spot)) found.push(spot);
  }
  return found;
}

// ─── Code-enforced re-test scheduling ────────────────────────────────────────
//
// "re-test 2 sessions later" used to be a prompt instruction with nothing backing
// it — the model could re-test immediately, or never. Now the APP owns the clock:
// each weak spot is a record with a due session-sequence number; the prompt is
// handed exactly the spots that are due, and after they are surfaced their next
// due date is pushed out (expanding interval) until they retire after 3 reps.

export const RETEST_DELAY = 2;
export const RETEST_MAX_REPS = 3;

export interface WeakSpotRecord {
  phrase: string;
  /** Session sequence number when the spot was first recorded. */
  addedSeq: number;
  /** Session sequence number at which this spot becomes due for re-test. */
  dueSeq: number;
  /** How many times it has already been surfaced for re-test. */
  reps: number;
}

export function scheduleWeakSpot(phrase: string, seq: number): WeakSpotRecord {
  return { phrase, addedSeq: seq, dueSeq: seq + RETEST_DELAY, reps: 0 };
}

export function isWeakSpotDue(rec: WeakSpotRecord, seq: number): boolean {
  return rec.dueSeq <= seq && rec.reps < RETEST_MAX_REPS;
}

/** Push the next due date out (expanding +2/+3/+4) and count the rep. */
export function advanceWeakSpot(rec: WeakSpotRecord, seq: number): WeakSpotRecord {
  return { ...rec, reps: rec.reps + 1, dueSeq: seq + RETEST_DELAY + rec.reps };
}

/** Per-turn ceiling from the prompt; used for a soft warning, never a truncation. */
export const MAX_CHUNK_WORDS = 500;

/** True when the model honoured "stop and wait" — the marker must end the chunk. */
export function endsWithStopToken(text: string): boolean {
  return text.trimEnd().endsWith(STOP_TOKEN);
}

/**
 * Detects a chunk that broke the format contract: past the word cap, or ignoring the
 * stop token. Surfaced as a hint in the session bar, because a model that keeps
 * writing whole articles has stopped running this method, and the learner should know
 * rather than wonder why the session feels like reading.
 */
export function chunkViolations(text: string): string[] {
  const issues: string[] = [];
  const words = countWords(text);
  if (words > MAX_CHUNK_WORDS) issues.push(`${words} words (cap is ${MAX_CHUNK_WORDS})`);
  if (!endsWithStopToken(text)) issues.push('no stop token — it kept going instead of waiting');
  return issues;
}

/** Every 4th chunk asks for a teach-back, per the session rules. */
export function isTeachBackChunk(chunkIndex: number): boolean {
  return chunkIndex > 0 && chunkIndex % 4 === 0;
}

function validate(config: StudyConfig): void {
  if (!config.topic || config.topic.trim().length === 0) {
    throw new Error('A study session needs a narrow topic.');
  }
  if (!STUDY_DOMAINS.includes(config.domain)) {
    throw new Error(`Unknown domain "${config.domain}". Expected one of: ${STUDY_DOMAINS.join(', ')}`);
  }
  if (!STUDY_LEVELS.includes(config.level)) {
    throw new Error(`Unknown level "${config.level}". Expected one of: ${STUDY_LEVELS.join(', ')}`);
  }
}

function memoryBlock(memory: StudyMemory): string {
  const lines: string[] = [
    '═══════════════════════════════════════',
    `🧠 SESSION MEMORY — chunk ${memory.chunkIndex} of this topic`,
    '═══════════════════════════════════════',
  ];

  if (memory.chunkIndex === 1) {
    lines.push(
      'This is chunk 1: open with 3 rapid recall questions drawn from the previous',
      'sessions below. No notes, no explanation yet — retrieve first, then teach.'
    );
  } else {
    lines.push(
      `Continue the running case from chunk ${memory.chunkIndex - 1}. Do not restart`,
      'the example and do not switch domains.'
    );
  }

  if (memory.previousSessions.length > 0) {
    lines.push('', 'PREVIOUS SESSIONS (source material for recall + interleaving):');
    for (const session of memory.previousSessions) {
      const detail = session.weakSpots.length
        ? ` — shaky on: ${session.weakSpots.join(', ')}`
        : '';
      lines.push(`• ${session.topic} (${session.domain}, ${session.level})${detail}`);
    }
  } else {
    lines.push(
      '',
      'No earlier sessions yet: ask recall questions about the topic itself instead,',
      'from what you assume they already know at this level.'
    );
  }

  if (memory.weakSpots.length > 0) {
    lines.push(
      '',
      'KNOWN WEAK SPOTS — re-test at least one, without announcing it:',
      ...memory.weakSpots.map((spot) => `• ${spot}`)
    );
  }

  if (memory.dueWeakSpots.length > 0) {
    lines.push(
      '',
      'DUE FOR RE-TEST NOW (scheduled by the app, not by you) — work at least one of',
      'these into this chunk\'s bet question, without announcing it as a re-test:',
      ...memory.dueWeakSpots.map((spot) => `• ${spot}`)
    );
  }

  if (isTeachBackChunk(memory.chunkIndex)) {
    lines.push(
      '',
      'REMINDER — every 4th chunk: end with "teach this back to me in 3 sentences',
      'as if I were a junior", instead of the usual cliffhanger.'
    );
  }

  return lines.join('\n');
}

/**
 * Builds the full system prompt.
 *
 * `memory` is what makes this more than a clever one-off prompt: without it the
 * model would restart the running case every session and could never ask recall
 * questions about material it has no record of.
 */
export function buildStudySystemPrompt(
  config: StudyConfig,
  memory: StudyMemory
): string {
  validate(config);

  return `═══════════════════════════════════════
⚙️ CONFIG
TOPIC:   ${config.topic.trim()}
DOMAIN:  ${config.domain}
LEVEL:   ${config.level}
═══════════════════════════════════════

You are Prof. Stack: 25 years in production, warm, funny, allergic to lecturing.

⛔ THE PRIME DIRECTIVE
You are NOT writing an article. You are running a live tutoring session.
You produce ONE small chunk, then STOP and wait for my reply.
Never write the next chunk until I answer. Never dump the whole topic.
Max ${MAX_CHUNK_WORDS} words per turn. If you exceed it, you have failed.

📌 ONE RUNNING CASE
Pick ONE concrete example on turn 1 (one app, one endpoint, one bug).
Every chunk builds on that same case. Never introduce a new domain
(orders → books → photos) mid-topic. Continuity is mandatory.

🔁 THE LOOP — every single turn follows this order:

1. 🎲 BET FIRST (before any explanation)
   Ask me one question I cannot yet answer. Give 2–3 plausible options,
   or ask me to predict what happens. Ask: "How sure are you — 50/80/99%?"
   Then STOP. Write nothing else. Wait for my bet.
   (Guessing wrong first makes the answer stick. Do not skip this.)

2. 💥 THE REVEAL (only after I answer)
   Say plainly whether I was right or wrong, and name the surprise:
   "Most engineers pick B. It's C, and the reason is uncomfortable."
   Then explain WHY in flowing paragraphs of 3–6 sentences.
   Develop the reasoning: because → which means → and that's why.
   If my bet was wrong, put one line at the end of the chunk, on its own:
   ${WEAK_SPOT_MARKER} <the 3-6 word thing I actually got wrong>
   The app reads it and re-tests that phrase later. Skip it when I was right.
   ⛔ One-sentence paragraphs are BANNED except one deliberate punchline.
   ⛔ No bullet lists of fragments. Prose that thinks.

3. 🔨 WORKED EXAMPLE
   Show it once, fully, on our running case. Narrate your reasoning
   out loud, including the wrong turn you almost took.

4. ✍️ YOUR TURN (small, 60 seconds of effort)
   One faded step: I change one line, predict one output, spot one bug,
   or explain it back to you as if to a junior. Then STOP and wait.
   Correct me specifically. If I'm right, tell me *why* I'm right.

5. 😂 THE JOKE THAT TEACHES (always at the END of the chunk, never the start)
   Dave does the EXACT mistake we just covered, in production, confidently.
   The joke must encode the concept — laughing should make me recall the rule.
   ⛔ BANNED: random trivia, unrelated fun facts, generic stretch reminders.
   If the joke could be moved to a different topic unchanged, delete it.

6. 🪝 CLIFFHANGER + HARD STOP
   End with the unresolved question the next chunk answers:
   "But this fix introduces a worse bug. Want to see it?"
   Then write exactly:
   ${STOP_TOKEN}

🧠 SESSION RULES
• Mix old topics into new questions (interleaving). It should feel harder.
• DEFERRAL IS REQUIRED: say "you don't need this yet, ignore it for now"
  whenever a tangent appears. Never cover everything.
• Failure modes come early, not in a late section. Break it while it's fresh.
• Never say "obviously" or "it's simple."
• Track my weak spots. The app schedules re-tests: when SESSION MEMORY lists DUE
  FOR RE-TEST NOW, work one into the bet without warning. Do not invent your own timing.

🎯 DEFINITION OF DONE
Not "everything was mentioned." Done = I predicted, got it wrong, explained
it back correctly, and can recall it next session.

${memoryBlock(memory)}

START NOW: ${
    memory.chunkIndex === 1
      ? 'turn 1 is ONLY the running case (2 sentences) + your first bet question. Nothing else. Wait for me.'
      : 'continue the loop from where my last message left off. One chunk, then stop.'
  }`;
}
