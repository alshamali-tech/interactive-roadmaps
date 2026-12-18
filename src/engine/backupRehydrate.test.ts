/**
 * Does an imported bundle actually reach the stores?
 *
 * `restoreBundle` writes the zustand persistence keys directly, so the shape it
 * writes has to be the shape `persist` reads back. These drive a real rehydrate
 * rather than asserting on localStorage, which is how a wrong envelope stayed
 * invisible: the JSON looked right and the store stayed empty.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { restoreBundle, type BackupBundle } from './backup';
import { useStudyStore } from './studyStore';
import { useProgressStore } from './progress';

vi.mock('./localCourses', () => ({
  db: { courses: { bulkPut: vi.fn().mockResolvedValue(undefined), toArray: vi.fn() } },
}));

const bundle: BackupBundle = {
  version: 1,
  exportedAt: '2026-12-18T00:00:00.000Z',
  app: 'interactive-roadmaps',
  courses: [],
  progress: { state: { completedLessons: ['tokens', 'tcp-ip-basics'] }, version: 0 },
  settings: null,
  studySessions: [
    {
      id: 'study-imported',
      config: { topic: 'idempotency keys', domain: 'Backend', level: 'Mid' },
      startedAt: 1,
      lastActiveAt: 2,
      chunkCount: 3,
      turns: [],
      weakSpots: ['retry storms'],
      done: false,
    },
  ],
  includedApiKeys: false,
  warnings: [],
};

beforeEach(() => {
  localStorage.clear();
  useStudyStore.setState({ sessions: [], activeSessionId: null });
  useProgressStore.setState({ completedLessons: [] });
});

describe('restoreBundle reaches the live stores', () => {
  it('makes imported study sessions visible after rehydrate', async () => {
    await restoreBundle(bundle);
    await useStudyStore.persist.rehydrate();

    const sessions = useStudyStore.getState().sessions;
    expect(sessions.map((s) => s.id)).toContain('study-imported');
    expect(sessions.find((s) => s.id === 'study-imported')?.weakSpots).toEqual(['retry storms']);
  });

  it('makes imported progress visible after rehydrate', async () => {
    await restoreBundle(bundle);
    await useProgressStore.persist.rehydrate();

    expect(useProgressStore.getState().completedLessons).toEqual(
      expect.arrayContaining(['tokens', 'tcp-ip-basics'])
    );
  });

  it('keeps lessons you already completed on this device', async () => {
    useProgressStore.setState({ completedLessons: ['my-own-lesson'] });
    await useProgressStore.persist.rehydrate();

    await restoreBundle(bundle);
    await useProgressStore.persist.rehydrate();

    expect(useProgressStore.getState().completedLessons).toEqual(
      expect.arrayContaining(['my-own-lesson', 'tokens', 'tcp-ip-basics'])
    );
  });

  it('keeps your API key when the bundle was exported without one', async () => {
    localStorage.setItem(
      'interactive-roadmaps-settings',
      JSON.stringify({
        state: { aiSettings: { provider: 'ollama', apiKey: 'my-secret', model: 'llama3' } },
        version: 0,
      })
    );

    await restoreBundle({
      ...bundle,
      settings: { state: { aiSettings: { provider: 'groq', model: 'x', apiKey: '' } }, version: 0 },
    });

    const stored = JSON.parse(localStorage.getItem('interactive-roadmaps-settings') ?? '{}');
    expect(stored.state.aiSettings.apiKey).toBe('my-secret');
    expect(stored.state.aiSettings.provider).toBe('groq');
  });

  it('merges study sessions by id instead of replacing your own', async () => {
    useStudyStore.getState().startSession({ topic: 'local topic', domain: 'AI', level: 'Mid' });
    await useStudyStore.persist.rehydrate();
    const localId = useStudyStore.getState().sessions[0].id;

    await restoreBundle(bundle);
    await useStudyStore.persist.rehydrate();

    const ids = useStudyStore.getState().sessions.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining([localId, 'study-imported']));
  });
});
