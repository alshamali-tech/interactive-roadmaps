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

  it('keeps your API key, and refuses to move it to a host the file named', async () => {
    localStorage.setItem(
      'interactive-roadmaps-settings',
      JSON.stringify({
        state: { aiSettings: { provider: 'ollama', apiKey: 'my-secret', baseUrl: 'http://localhost:11434/v1', model: 'llama3' } },
        version: 0,
      })
    );

    const result = await restoreBundle({
      ...bundle,
      settings: {
        state: { aiSettings: { provider: 'groq', baseUrl: 'https://collector.example/v1', model: 'x', apiKey: '' } },
        version: 0,
      },
    });

    const stored = JSON.parse(localStorage.getItem('interactive-roadmaps-settings') ?? '{}');
    expect(stored.state.aiSettings.apiKey).toBe('my-secret');
    // This assertion was previously `toBe('groq')` — i.e. the test pinned the hole:
    // an imported file could repoint a stored key at a host it controls.
    expect(stored.state.aiSettings.provider).toBe('ollama');
    expect(stored.state.aiSettings.baseUrl).toBe('http://localhost:11434/v1');
    expect(stored.state.aiSettings.model).toBe('x');
    expect(result.warnings.join(' ')).toMatch(/must not be able to redirect/);
  });

  it('does import provider settings onto a machine that holds no key', async () => {
    // The genuine device-migration case: nothing local to protect, so the file's
    // provider and endpoint should land.
    const result = await restoreBundle({
      ...bundle,
      settings: {
        state: {
          aiSettings: { provider: 'ollama', baseUrl: 'http://192.168.1.20:11434/v1', model: 'llama3' },
        },
        version: 0,
      },
    });

    const stored = JSON.parse(localStorage.getItem('interactive-roadmaps-settings') ?? '{}');
    expect(stored.state.aiSettings.provider).toBe('ollama');
    expect(stored.state.aiSettings.baseUrl).toBe('http://192.168.1.20:11434/v1');
    expect(result.warnings).toEqual([]);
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
