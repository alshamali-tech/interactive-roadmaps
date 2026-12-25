/**
 * API keys must never leave the device in a backup — in either direction.
 *
 * The settings slice is persisted by zustand as `{ state: { aiSettings }, version }`.
 * `stripSecrets` only looked at the top level, so with a real persisted payload the
 * "safe" export still contained the key. The existing test seeded a bare
 * `{ aiSettings }` object, which is not the shape the app writes, so it passed.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildBundle, parseBundle } from './backup';

vi.mock('./localCourses', () => ({
  db: { courses: { toArray: vi.fn().mockResolvedValue([]), bulkPut: vi.fn() } },
}));

const SETTINGS_KEY = 'interactive-roadmaps-settings';

/** Exactly what zustand/persist writes. */
function persistSettings(apiKey: string): void {
  localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      state: {
        aiSettings: { provider: 'groq', apiKey, model: 'llama-3.1-8b-instant' },
        isAIConnected: true,
      },
      version: 0,
    })
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('backup never carries API keys', () => {
  it('strips the key from the real persisted envelope', async () => {
    persistSettings('gsk_super_secret');

    const bundle = await buildBundle();
    const serialized = JSON.stringify(bundle);

    expect(serialized).not.toContain('gsk_super_secret');
    expect(bundle.warnings.join(' ')).toMatch(/API keys are never exported/);
  });

  it('keeps the non-secret settings so the other device still knows the provider', async () => {
    persistSettings('gsk_super_secret');

    const bundle = await buildBundle();
    const state = (bundle.settings as { state?: { aiSettings?: Record<string, unknown> } })?.state;

    expect(state?.aiSettings).toMatchObject({
      provider: 'groq',
      model: 'llama-3.1-8b-instant',
    });
    expect(state?.aiSettings).not.toHaveProperty('apiKey');
  });

  it('strips keys from an imported file too, including older exports that had them', () => {
    const legacy = JSON.stringify({
      app: 'interactive-roadmaps',
      version: 1,
      courses: [],
      includedApiKeys: true,
      settings: {
        state: { aiSettings: { provider: 'openai', apiKey: 'sk_leaked', model: 'gpt-4o' } },
        version: 0,
      },
    });

    const parsed = parseBundle(legacy);
    expect(JSON.stringify(parsed)).not.toContain('sk_leaked');
  });

  it('strips a bare-shape settings payload as well', async () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ aiSettings: { provider: 'groq', apiKey: 'gsk_bare', model: 'x' } })
    );

    const bundle = await buildBundle();
    expect(JSON.stringify(bundle)).not.toContain('gsk_bare');
  });
});
