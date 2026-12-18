/**
 * Study session tests: prompt shape, turn accounting, and the storage bounds.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildStudySystemPrompt,
  chunkViolations,
  endsWithStopToken,
  extractWeakSpots,
  isTeachBackChunk,
  STOP_TOKEN,
  MAX_CHUNK_WORDS,
  STUDY_DOMAINS,
  STUDY_LEVELS,
} from './studySession';
import { countWords } from '@/lib/wordStats';
import { useStudyStore, buildStudyMemory, composeStudyPrompt } from './studyStore';
import { loadConversation, saveConversation } from './chatHistory';
import type { StudyConfig } from './studySession';

const config: StudyConfig = { topic: 'Postgres connection pooling', domain: 'Backend', level: 'Mid' };

const memory = {
  chunkIndex: 1,
  previousSessions: [],
  weakSpots: [],
};

beforeEach(() => {
  useStudyStore.setState({ sessions: [], activeSessionId: null });
  localStorage.clear();
});

describe('buildStudySystemPrompt', () => {
  it('injects the config so the model cannot guess the topic', () => {
    const prompt = buildStudySystemPrompt(config, memory);
    expect(prompt).toContain('TOPIC:   Postgres connection pooling');
    expect(prompt).toContain('DOMAIN:  Backend');
    expect(prompt).toContain('LEVEL:   Mid');
    expect(prompt).toContain('Prof. Stack');
  });

  it('carries the prime directive, the six loop steps and the stop token', () => {
    const prompt = buildStudySystemPrompt(config, memory);
    expect(prompt).toContain('THE PRIME DIRECTIVE');
    for (const marker of ['BET FIRST', 'THE REVEAL', 'WORKED EXAMPLE', 'YOUR TURN', 'JOKE THAT TEACHES', 'CLIFFHANGER']) {
      expect(prompt).toContain(marker);
    }
    expect(prompt).toContain(STOP_TOKEN);
    expect(prompt).toContain(`Max ${MAX_CHUNK_WORDS} words`);
  });

  it('validates the config instead of emitting a half-empty prompt', () => {
    expect(() => buildStudySystemPrompt({ ...config, topic: '  ' }, memory)).toThrow(/narrow topic/);
    expect(() =>
      buildStudySystemPrompt({ ...config, domain: 'DevOps' as never }, memory)
    ).toThrow(/Unknown domain/);
    expect(() =>
      buildStudySystemPrompt({ ...config, level: 'Expert' as never }, memory)
    ).toThrow(/Unknown level/);
  });

  it('tells chunk 1 to open with recall questions and later chunks to continue', () => {
    const first = buildStudySystemPrompt(config, memory);
    expect(first).toContain('open with 3 rapid recall questions');

    const later = buildStudySystemPrompt(config, { ...memory, chunkIndex: 4 });
    expect(later).toContain('Continue the running case from chunk 3');
    expect(later).not.toContain('open with 3 rapid recall questions');
  });

  it('lists previous sessions for interleaving and names their weak spots', () => {
    const prompt = buildStudySystemPrompt(config, {
      ...memory,
      chunkIndex: 1,
      previousSessions: [
        { topic: 'Idempotency keys', domain: 'Backend', level: 'Senior', weakSpots: ['retries'] },
      ],
    });

    expect(prompt).toContain('Idempotency keys');
    expect(prompt).toContain('shaky on: retries');
  });

  it('explains what to do when there is no history yet', () => {
    expect(buildStudySystemPrompt(config, memory)).toContain('No earlier sessions yet');
  });

  it('adds the teach-back reminder on every 4th chunk only', () => {
    expect(isTeachBackChunk(4)).toBe(true);
    expect(isTeachBackChunk(8)).toBe(true);
    expect(isTeachBackChunk(3)).toBe(false);
    expect(
      buildStudySystemPrompt(config, { ...memory, chunkIndex: 4 })
    ).toContain('every 4th chunk');
  });

  it('surfaces open weak spots for silent re-testing', () => {
    const prompt = buildStudySystemPrompt(config, { ...memory, weakSpots: ['vacuum stalls'] });
    expect(prompt).toContain('KNOWN WEAK SPOTS');
    expect(prompt).toContain('vacuum stalls');
  });
});

describe('turn helpers', () => {
  it('detects the stop token only at the end', () => {
    expect(endsWithStopToken(`answer\n\n${STOP_TOKEN}`)).toBe(true);
    expect(endsWithStopToken(`${STOP_TOKEN} and then some more text`)).toBe(false);
    expect(countWords('one two  three')).toBe(3);
  });

  it('reports both format breaches and nothing for a compliant chunk', () => {
    expect(chunkViolations(`short chunk\n${STOP_TOKEN}`)).toEqual([]);

    const ignoredStop = chunkViolations('a chunk that just keeps talking');
    expect(ignoredStop.join(' ')).toMatch(/stop token/);

    const tooLong = chunkViolations(`${'word '.repeat(520)}${STOP_TOKEN}`);
    expect(tooLong.join(' ')).toMatch(/words/);
  });

  it('reads WEAK lines out of a chunk and ignores prose that merely mentions it', () => {
    expect(extractWeakSpots(`It is C.\nWEAK: vacuum stalls\n${STOP_TOKEN}`)).toEqual([
      'vacuum stalls',
    ]);
    // Markdown emphasis and a stray label inside a sentence still resolve.
    expect(extractWeakSpots('WEAK: **retry storms**\nother text')).toEqual(['retry storms']);
    expect(extractWeakSpots('no marker here at all')).toEqual([]);
    // Empty, and over-long phrases are not concepts.
    expect(extractWeakSpots('WEAK:   \nWEAK: ' + 'x'.repeat(80))).toEqual([]);
  });

  it('stores violations on the session so the bar can warn the learner', () => {
    useStudyStore.getState().startSession(config);
    useStudyStore.getState().appendTurn({ role: 'assistant', content: 'kept going, no stop token' });

    expect(useStudyStore.getState().getActive()?.lastViolations?.length).toBeGreaterThan(0);

    useStudyStore.getState().appendTurn({ role: 'assistant', content: `ok\n${STOP_TOKEN}` });
    expect(useStudyStore.getState().getActive()?.lastViolations).toEqual([]);
  });
});

describe('studyStore', () => {
  it('starts a session and tracks chunk count on assistant turns only', () => {
    const session = useStudyStore.getState().startSession(config);
    expect(useStudyStore.getState().getActive()?.id).toBe(session.id);

    useStudyStore.getState().appendTurn({ role: 'user', content: 'my bet is B' });
    useStudyStore.getState().appendTurn({ role: 'assistant', content: 'Most pick B. It is C.' });

    const stored = useStudyStore.getState().getActive()!;
    expect(stored.turns).toHaveLength(2);
    expect(stored.chunkCount).toBe(1);
  });

  it('resumes the same topic instead of starting over', () => {
    const first = useStudyStore.getState().startSession(config);
    useStudyStore.getState().appendTurn({ role: 'assistant', content: 'chunk 1' });
    useStudyStore.getState().closeSession();

    const again = useStudyStore.getState().startSession(config);
    expect(again.id).toBe(first.id);
    expect(again.chunkCount).toBe(1);
  });

  it('truncates long histories so storage cannot overflow', () => {
    useStudyStore.getState().startSession(config);
    for (let i = 0; i < 90; i++) {
      useStudyStore.getState().appendTurn({ role: 'assistant', content: `chunk ${i}` });
    }

    const stored = useStudyStore.getState().getActive()!;
    expect(stored.turns).toHaveLength(60);
    expect(stored.turns.at(-1)?.content).toBe('chunk 89');
    // Chunk counting keeps going even after history is trimmed.
    expect(stored.chunkCount).toBe(90);
  });

  it('prunes the number of stored sessions', () => {
    for (let i = 0; i < 25; i++) {
      useStudyStore.getState().startSession({ ...config, topic: `topic ${i}` });
    }
    expect(useStudyStore.getState().sessions.length).toBeLessThanOrEqual(20);
  });

  it('records a weak spot from the model marker, once, and drops sessions on delete', () => {
    const session = useStudyStore.getState().startSession(config);
    useStudyStore
      .getState()
      .appendTurn({ role: 'assistant', content: `You guessed B. It is C.\nWEAK: backpressure\n${STOP_TOKEN}` });
    useStudyStore
      .getState()
      .appendTurn({ role: 'assistant', content: `Again.\nWEAK: backpressure\n${STOP_TOKEN}` });

    expect(useStudyStore.getState().getActive()?.weakSpots).toEqual(['backpressure']);

    // A learner-side turn must not invent a weak spot.
    useStudyStore.getState().appendTurn({ role: 'user', content: 'WEAK: not from the model' });
    expect(useStudyStore.getState().getActive()?.weakSpots).toEqual(['backpressure']);

    // The recorded phrase is what the next prompt re-tests, closing the loop.
    const memory = buildStudyMemory(useStudyStore.getState(), session.id);
    expect(memory.weakSpots).toEqual(['backpressure']);
    expect(buildStudySystemPrompt(config, memory)).toContain('KNOWN WEAK SPOTS');

    useStudyStore.getState().deleteSession(session.id);
    expect(useStudyStore.getState().sessions).toHaveLength(0);
    expect(useStudyStore.getState().activeSessionId).toBeNull();
  });

  it('marks a session complete and closes it', () => {
    const session = useStudyStore.getState().startSession(config);
    useStudyStore.getState().markComplete(session.id);

    expect(useStudyStore.getState().sessions[0].done).toBe(true);
    expect(useStudyStore.getState().activeSessionId).toBeNull();
  });

  it('deleting a session also deletes its transcripts, and leaves other sessions alone', () => {
    const doomed = useStudyStore.getState().startSession(config);
    const kept = useStudyStore
      .getState()
      .startSession({ ...config, topic: 'a different narrow topic' });

    // The chat layer stores transcripts under its own keys, not in this store.
    saveConversation(`study:${doomed.id}:study`, [
      { id: '1', role: 'user', content: 'my bet', timestamp: Date.now() },
    ]);
    saveConversation(`study:${doomed.id}:interview`, [
      { id: '2', role: 'user', content: 'my answer', timestamp: Date.now() },
    ]);
    saveConversation(`study:${kept.id}:study`, [
      { id: '3', role: 'user', content: 'other bet', timestamp: Date.now() },
    ]);

    useStudyStore.getState().deleteSession(doomed.id);

    expect(loadConversation(`study:${doomed.id}:study`)).toEqual([]);
    expect(loadConversation(`study:${doomed.id}:interview`)).toEqual([]);
    expect(loadConversation(`study:${kept.id}:study`)).toHaveLength(1);
  });
});

describe('buildStudyMemory / composeStudyPrompt', () => {
  it('advances chunk index with the session', () => {
    useStudyStore.getState().startSession(config);
    useStudyStore.getState().appendTurn({ role: 'assistant', content: 'x' });

    const state = useStudyStore.getState();
    expect(buildStudyMemory(state, state.activeSessionId).chunkIndex).toBe(2);
  });

  it('returns null when there is no topic to build around', () => {
    expect(composeStudyPrompt({ ...config, topic: '' })).toBeNull();
  });

  it('produces a prompt that names the active topic', () => {
    useStudyStore.getState().startSession(config);
    const prompt = composeStudyPrompt(config);
    expect(prompt).toContain('Postgres connection pooling');
  });

  it('exposes the domain and level choices the UI renders', () => {
    expect(STUDY_DOMAINS).toContain('System Design');
    expect(STUDY_LEVELS).toEqual(['Beginner', 'Mid', 'Senior']);
  });
});
