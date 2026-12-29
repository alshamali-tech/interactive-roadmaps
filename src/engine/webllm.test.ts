/**
 * P5 — WebLLM tests.
 *
 * Scope note: the model download/initialisation path cannot be exercised here — it needs
 * a real WebGPU browser and a multi-gigabyte fetch. These tests cover everything up to
 * that boundary: capability detection, model-id validation, the SSE wrapper the tutor
 * consumes, and error mapping. `loadEngine` is intentionally not asserted on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isWebLLMSupported,
  parseModelId,
  describeFailure,
  extractContent,
  resolveChatApi,
  toSSEResponse,
  WEBLLM_MODELS,
  WebLLMError,
} from './webllm';
import { isAIConnected } from './settings';
import { resolveModelTier, getModelTierConfig } from './modelCapability';

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isWebLLMSupported', () => {
  it('is false when the browser exposes no gpu', () => {
    vi.stubGlobal('navigator', {});
    expect(isWebLLMSupported()).toBe(false);
  });

  it('is true when navigator.gpu exists', () => {
    vi.stubGlobal('navigator', { gpu: {} });
    expect(isWebLLMSupported()).toBe(true);
  });
});

describe('parseModelId', () => {
  it('accepts the published ids and trims whitespace', () => {
    expect(parseModelId(`  ${WEBLLM_MODELS[0].id}  `)).toBe(WEBLLM_MODELS[0].id);
  });

  it('rejects unknown ids before any network request', () => {
    expect(() => parseModelId('GPT-9-Ultra')).toThrow(/Unknown browser model/);
    expect(() => parseModelId(undefined)).toThrow(WebLLMError);
    expect(() => parseModelId('')).toThrow(/\(empty\)/);
  });

  it('lists the choices so the message is actionable', () => {
    try {
      parseModelId('nope');
      throw new Error('should have thrown');
    } catch (error) {
      const message = (error as Error).message;
      for (const model of WEBLLM_MODELS) {
        expect(message).toContain(model.id);
      }
    }
  });

  it('documents every model with an approximate download size', () => {
    // The size is the main user cost of this provider, so it must not be omitted.
    for (const model of WEBLLM_MODELS) {
      expect(model.approxSize).toMatch(/GB/);
      expect(model.label.length).toBeGreaterThan(0);
    }
  });
});

describe('toSSEResponse', () => {
  it('produces a body the existing stream reader parses into the same text', async () => {
    const response = toSSEResponse('Hello from the browser model.');

    expect(response.headers.get('Content-Type')).toContain('text/event-stream');
    expect(response.status).toBe(200);

    const text = await response.text();
    const lines = text.split('\n').filter((line) => line.startsWith('data: '));

    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0].slice(6)) as {
      choices: Array<{ delta: { content: string }; finish_reason: string }>;
    };
    expect(first.choices[0].delta.content).toBe('Hello from the browser model.');
    expect(first.choices[0].finish_reason).toBe('stop');
    expect(lines[1]).toBe('data: [DONE]');
  });

  it('keeps newlines and code intact inside the payload', async () => {
    const payload = '```python\nprint("hi")\n```\n\nDone.';
    const text = await toSSEResponse(payload).text();
    const line = text.split('\n').find((l) => l.startsWith('data: ') && l !== 'data: [DONE]')!;
    const parsed = JSON.parse(line.slice(6)) as {
      choices: Array<{ delta: { content: string } }>;
    };
    // A raw newline would have broken the line-based parser, so round-tripping
    // proves the JSON encoding is what carries it.
    expect(parsed.choices[0].delta.content).toBe(payload);
  });

  it('handles an empty completion', async () => {
    const parsed = JSON.parse(
      (await toSSEResponse('').text()).split('\n')[0].slice(6)
    ) as { choices: Array<{ delta: { content: string } }> };
    expect(parsed.choices[0].delta.content).toBe('');
  });
});

describe('integration with the settings store', () => {
  const base = { apiKey: '', baseUrl: '', model: '', generationMode: 'focused' as const };

  it('reports webllm disconnected without a model id', () => {
    vi.stubGlobal('navigator', { gpu: {} });
    expect(isAIConnected({ ...base, provider: 'webllm' })).toBe(false);
    expect(
      isAIConnected({ ...base, provider: 'webllm', webllmModel: WEBLLM_MODELS[0].id })
    ).toBe(true);
  });

  it('reports webllm disconnected on a browser without WebGPU', () => {
    vi.stubGlobal('navigator', {});
    expect(
      isAIConnected({ ...base, provider: 'webllm', webllmModel: WEBLLM_MODELS[0].id })
    ).toBe(false);
  });

  it('detects a tier from the browser model id, not an empty model name', () => {
    vi.stubGlobal('navigator', { gpu: {} });
    const decision = resolveModelTier({
      provider: 'webllm',
      model: '',
      webllmModel: 'Llama-3.1-8B-Instruct-q4f16_1-MLC',
    });

    // 8B must land on weak, and the reason must not be "no model name configured".
    expect(decision.tier).toBe('weak');
    expect(decision.reason).toContain('8B');
  });

  it('clamps any upward override, because browser models are hardware-capped', () => {
    vi.stubGlobal('navigator', { gpu: {} });
    const decision = resolveModelTier({
      provider: 'webllm',
      model: '',
      webllmModel: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      modelTierOverride: 'medium',
    });

    // An override means "you are underestimating me", not "give me the heavy path".
    expect(decision.tier).toBe('weak');
    expect(decision.source).toBe('override');
    expect(decision.reason).toMatch(/lowered to weak/);
  });

  it('never offers the heavy widgets to the in-browser provider', () => {
    vi.stubGlobal('navigator', { gpu: {} });
    const config = getModelTierConfig(
      resolveModelTier({
        provider: 'webllm',
        model: '',
        webllmModel: 'Llama-3.1-8B-Instruct-q4f16_1-MLC',
        modelTierOverride: 'strong',
      }).tier
    );

    expect(config.allowedWidgets).toEqual(['sandbox', 'socratic-chat', 'trade-off']);
  });

  it('does not clamp a cloud provider override', () => {
    expect(
      resolveModelTier({ provider: 'openai', model: 'gpt-4o', modelTierOverride: 'strong' }).tier
    ).toBe('strong');
  });
});

/**
 * The engine's chat API lives at `chat.completions`, not a top-level `chatcompletions`.
 * Reading the wrong path made every request fail with
 * "Cannot read properties of undefined (reading 'create')" *after* a successful
 * multi-gigabyte download, which is the worst possible place to find out.
 */
describe('resolveChatApi', () => {
  const create = vi.fn();

  it('returns the nested chat.completions namespace', () => {
    const api = resolveChatApi({ chat: { completions: { create } } });
    expect(api.create).toBe(create);
  });

  it('names the missing API instead of throwing a bare TypeError', () => {
    // The shape the old code assumed, and what a version bump could produce.
    expect(() =>
      resolveChatApi({ chatcompletions: { create } } as never)
    ).toThrow(WebLLMError);
    expect(() => resolveChatApi({} as never)).toThrow(/chat\.completions\.create/);
    expect(() => resolveChatApi({ chat: {} } as never)).toThrow(/chat\.completions\.create/);
    expect(() =>
      resolveChatApi({ chat: { completions: {} } } as never)
    ).toThrow(/chat\.completions\.create/);
  });
});

/**
 * The mapping adds advice; it must not erase the reason. Every branch used to return a
 * canned sentence, so an ad-blocked CDN, a blocked huggingface host and a genuinely
 * offline machine were indistinguishable and unreportable.
 */
describe('describeFailure', () => {
  it('keeps the original message and sets it as the cause', () => {
    const raw = new Error('Failed to fetch');
    const wrapped = describeFailure(raw);

    expect(wrapped).toBeInstanceOf(WebLLMError);
    expect(wrapped.message).toContain('Failed to fetch');
    expect(wrapped.message).toMatch(/ad blocker|internet/);
    expect((wrapped as { cause?: unknown }).cause).toBe(raw);
  });

  it('separates an adapter failure from any message merely mentioning a GPU', () => {
    expect(describeFailure(new Error('RequestAdapter is not available')).message).toMatch(
      /hardware acceleration/
    );
    // "gpu" alone must not collapse into the adapter sentence.
    const other = describeFailure(new Error('tokenizer failed on the gpu path'));
    expect(other.message).not.toMatch(/hardware acceleration/);
    expect(other.message).toContain('tokenizer failed on the gpu path');
  });

  it('names out-of-memory as its own actionable case', () => {
    const message = describeFailure(new Error('CUDA out of memory')).message;
    expect(message).toMatch(/smaller one/i);
    expect(message).toMatch(/CUDA out of memory/);
  });

  it('still wraps a non-Error throw', () => {
    expect(describeFailure('boom').message).toContain('boom');
  });
});

/**
 * The "engine ran, GPU was busy, nothing came back" class of failure lived entirely in
 * this mapping: an empty string passed the old `typeof content === 'string'` check and
 * was handed to the UI as a successful, blank answer.
 */
describe('extractContent', () => {
  it('returns the assistant text', () => {
    expect(extractContent({ choices: [{ message: { content: 'An index speeds reads.' } }] })).toBe(
      'An index speeds reads.'
    );
  });

  it('rejects a blank completion with an explanation, not silence', () => {
    expect(() => extractContent({ choices: [{ message: { content: '' } }] })).toThrow(WebLLMError);
    expect(() => extractContent({ choices: [{ message: { content: '   \n ' } }] })).toThrow(
      /without producing any text/
    );
    expect(() => extractContent({ choices: [{ message: { content: '' } }] })).toThrow(
      /sliding window/
    );
  });

  it('rejects a missing message object', () => {
    expect(() => extractContent({ choices: [{}] })).toThrow(/no message content/);
    expect(() => extractContent({})).toThrow(/no message content/);
    expect(() => extractContent(undefined)).toThrow(/no message content/);
  });

  it('rejects a null content rather than coercing it', () => {
    expect(() => extractContent({ choices: [{ message: { content: null } }] })).toThrow(
      /no message content/
    );
  });
});
