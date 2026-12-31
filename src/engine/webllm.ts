/**
 * P5 — WebLLM: a model that runs entirely in the browser (WebGPU).
 *
 * SECURITY (supply-chain): the runtime is now a pinned npm dependency bundled by
 * Vite, NOT a runtime CDN import. The old `import('https://cdn.jsdelivr.net/...')`
 * executed third-party code in this origin — the same origin that holds API keys
 * in localStorage — so a CDN compromise was a key-theft vector. Bundling removes
 * that fetch entirely; the code that runs is the code that was audited at install
 * time and hashed into the lockfile. It is still lazy-loaded (dynamic import) and
 * only when the user picks the provider AND the browser reports WebGPU, so nobody
 * else pays a byte of it.
 *
 * Two things to know before using this:
 * - The model WEIGHTS (0.9-4.9 GB) still download from huggingface.co into the
 *   browser cache on first use. That is data, not executable runtime code, and is
 *   inherent to running a model locally; it cannot be bundled.
 * - The actual download path cannot be exercised from unit tests or CI: it needs a
 *   real WebGPU browser. Everything below the boundary (`parseModelId`,
 *   `toSSEResponse`, support detection, error mapping) is tested; `loadModel` is not.
 */
import type { ChatMessage } from './aiService';

export interface WebLLMModelOption {
  id: string;
  label: string;
  /** Approximate download size, shown because it is the main user cost. */
  approxSize: string;
}

export const WEBLLM_MODELS: WebLLMModelOption[] = [
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B', approxSize: '~0.9 GB' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 1.5B', approxSize: '~1.1 GB' },
  { id: 'Llama-3.1-8B-Instruct-q4f16_1-MLC', label: 'Llama 3.1 8B', approxSize: '~4.9 GB' },
];

/**
 * A model entry from the INSTALLED runtime's own catalogue (prebuiltAppConfig).
 * This is the dynamic source of truth: it lists exactly the models the pinned
 * @mlc-ai/web-llm version can actually load, so a stale hand-written id can never
 * be offered. Only quantized (q4f16_1 / q4f32_1) LLM builds are surfaced — they are
 * the ones that fit consumer GPUs/phones; fp16/fp32 builds are 2-4x the VRAM.
 */
export interface LocalModelInfo {
  id: string;
  label: string;
  /** VRAM the runtime says the model needs (MB), when declared. */
  vramMB?: number;
  /** The runtime flags this as runnable on limited devices (e.g. a phone). */
  lowResource: boolean;
  /** Quantization tag parsed from the id (q4f16_1 / q4f32_1). */
  quant: string;
  /** Needs the shader-f16 WebGPU feature (f16 builds); f32 builds run without it. */
  needsF16: boolean;
}

/** Quantized MLC chat-build id, e.g. Llama-3.2-1B-Instruct-q4f16_1-MLC. */
const QUANTIZED_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*-q4f(16|32)_[01]-MLC$/;

let catalogPromise: Promise<LocalModelInfo[]> | null = null;

/**
 * Read the installed runtime's model catalogue, filtered to quantized LLM builds
 * and sorted smallest-VRAM first. Lazy-imports the (large) runtime only when the
 * learner actually opens the In-Browser tab, and caches the result. The runtime is
 * a bundled npm dependency, so this reads local data — no network catalogue fetch.
 */
export function fetchLocalModelCatalog(): Promise<LocalModelInfo[]> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const mod = (await import('@mlc-ai/web-llm')) as unknown as {
        prebuiltAppConfig?: {
          model_list?: Array<{
            model_id: string;
            vram_required_MB?: number;
            low_resource_required?: boolean;
            required_features?: string[];
            model_type?: number;
          }>;
        };
      };
      const list = mod.prebuiltAppConfig?.model_list ?? [];
      const out: LocalModelInfo[] = [];
      for (const m of list) {
        if (!QUANTIZED_ID.test(m.model_id)) continue;
        if (m.model_type !== undefined && m.model_type !== 0) continue; // LLM only
        const quant = /-q4f(16|32)_[01]-MLC$/.exec(m.model_id)![0].slice(1, -4);
        const label = m.model_id
          .replace(/-MLC$/, '')
          .replace(/-q4f(16|32)_[01]$/, '')
          .replace(/-/g, ' ');
        out.push({
          id: m.model_id,
          label,
          vramMB: m.vram_required_MB,
          lowResource: m.low_resource_required === true,
          quant,
          needsF16: (m.required_features ?? []).includes('shader-f16'),
        });
      }
      out.sort((a, b) => (a.vramMB ?? Infinity) - (b.vramMB ?? Infinity) || (a.id < b.id ? -1 : 1));
      return out;
    })().catch((error) => {
      catalogPromise = null; // allow a retry
      throw error;
    });
  }
  return catalogPromise;
}

/** Engines stay alive for the page session; creating one re-downloads/re-warms weights. */
let enginePromise: Promise<WebLLMEngine> | null = null;
let engineModelId: string | null = null;
/** True only once CreateMLCEngine has resolved, not while weights are downloading. */
let engineReady = false;

/**
 * The slice of `MLCEngineInterface` this app uses.
 *
 * The namespace is `chat.completions`, NOT a top-level `chatcompletions`. Reading the
 * latter gave `undefined.create` on every request — the model downloaded fine and then
 * every answer failed with "Cannot read properties of undefined (reading 'create')".
 * Verified against lib/types.d.ts of the pinned version.
 */
interface WebLLMEngine {
  chat?: {
    completions?: {
      create(request: {
        model: string;
        messages: Array<{ role: string; content: string }>;
        temperature?: number;
        max_tokens?: number;
        stream?: boolean;
      }): Promise<{ choices?: Array<{ message?: { content?: string } }> }>;
    };
  };
  unload?: () => Promise<void>;
}

/**
 * Resolves the chat API off an engine, with a message that names the real problem.
 *
 * This is the boundary with a third-party runtime loaded from a CDN at a pinned
 * version; if a future bump moves the surface again, the learner should see which
 * call is missing rather than a bare TypeError.
 */
export function resolveChatApi(engine: WebLLMEngine): NonNullable<
  NonNullable<WebLLMEngine['chat']>['completions']
> {
  const api = engine?.chat?.completions;
  if (!api || typeof api.create !== 'function') {
    throw new WebLLMError(
      'The browser model loaded but exposes no chat.completions.create API. ' +
        'The WebLLM runtime version may have changed — try Release memory and Download & test again.'
    );
  }
  return api;
}

export class WebLLMError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = 'WebLLMError';
    if (options && 'cause' in options) {
      // ES2022 target supports Error.cause natively; assigned defensively because the
      // lib target may not type it, and losing the original error is the whole problem
      // this class exists to avoid.
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

/** WebGPU is the hard requirement; without it the option should not even be offered. */
export function isWebLLMSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

/**
 * Validates a browser-model id before touching the network.
 *
 * Accepts the curated fallback ids OR any quantized MLC chat-build id (the shape
 * the installed runtime's catalogue uses), so a model picked from the dynamic
 * catalogue validates without having to be hand-listed here. Anything else — a
 * cloud model name, a typo, an fp16 build — is rejected with an actionable message.
 */
export function parseModelId(candidate: string | undefined): string {
  const id = (candidate ?? '').trim();
  if (WEBLLM_MODELS.some((model) => model.id === id) || QUANTIZED_ID.test(id)) {
    return id;
  }
  throw new WebLLMError(
    `Unknown browser model "${id || '(empty)'}". Pick a quantized model from the In-Browser ` +
      `list (e.g. ${WEBLLM_MODELS.map((model) => model.id).join(', ')}).`
  );
}

/**
 * Turns a raw WebLLM/CDN/WebGPU failure into a sentence a learner can act on.
 *
 * The interpretation is added, never substituted: the original message is kept and set
 * as `cause`. Dropping it (which this used to do) made the two mapped branches the only
 * thing anyone ever saw, so a CORS block, an offline huggingface request and a genuine
 * missing internet connection all looked identical and could not be reported accurately.
 * The `/gpu/i` test was also too wide — any message merely mentioning a GPU collapsed
 * into "reported WebGPU but could not initialise".
 */
export function describeFailure(error: unknown): WebLLMError {
  const message = error instanceof Error ? error.message : String(error);
  const detail = `(${message})`;

  let advice: string;
  if (/failed to fetch|networkerror|load dynamically|dynamically import/i.test(message)) {
    advice =
      'Could not download the model weights. The runtime is bundled with the app, but first use still fetches weights from huggingface.co, so it needs internet — an ad blocker, strict tracker blocking or a blocked huggingface.co request produces the same failure.';
  } else if (/no webgpu|gpu is not available|requestadapter|not supported/i.test(message)) {
    advice =
      'This browser reported WebGPU but the adapter could not be created — enable hardware acceleration and reload.';
  } else if (/out of memory|oom|failed to allocate|insufficient/i.test(message)) {
    advice =
      'The GPU ran out of memory for this model. Pick a smaller one (Llama 3.2 1B) and close other GPU-heavy tabs.';
  } else {
    advice = 'WebLLM failed.';
  }

  return new WebLLMError(`WebLLM error: ${advice} ${detail}`, { cause: error });
}

async function loadEngine(modelId: string, onProgress?: (text: string) => void): Promise<WebLLMEngine> {
  if (enginePromise && engineModelId === modelId) return enginePromise;

  // A different model means a new engine; drop the old one so GPU memory is released.
  if (enginePromise && engineModelId !== modelId) {
    await unloadModel().catch(() => undefined);
  }

  engineModelId = modelId;
  enginePromise = (async () => {
    let module: { CreateMLCEngine: (id: string, options?: unknown) => Promise<WebLLMEngine> };
    try {
      // Bundled npm dependency (lazy chunk), not a runtime CDN fetch. The cast keeps
      // our narrow structural boundary instead of coupling to the package's full type
      // surface; resolveChatApi still guards the actual chat.completions.create path.
      module = (await import('@mlc-ai/web-llm')) as unknown as {
        CreateMLCEngine: (id: string, options?: unknown) => Promise<WebLLMEngine>;
      };
    } catch (error) {
      throw describeFailure(error);
    }

    try {
      const engine = await module.CreateMLCEngine(modelId, {
        initProgressCallback: (event: { text?: string; progress?: number }) => {
          const percent = Math.round((Number(event?.progress) || 0) * 100);
          onProgress?.(`${event?.text ?? 'Loading model'} (${percent}%)`);
        },
      });
      // Only now is there an engine to release. Reporting "loaded" while the promise
      // is still pending offered a Release button mid-download that orphaned it.
      engineReady = true;
      return engine;
    } catch (error) {
      // Failed to create: do not cache a rejected promise.
      enginePromise = null;
      engineModelId = null;
      engineReady = false;
      throw describeFailure(error);
    }
  })();

  return enginePromise;
}

/**
 * Loads (and so downloads) a model without running a completion.
 *
 * The first use of a browser model pulls 0.9-4.9 GB. Doing that inside a chat call
 * gave the learner a silent hang that looked exactly like a broken provider, because
 * nothing plumbed `onProgress` out of the AI service. Settings can call this instead,
 * show the real progress, and leave the engine warm for the session.
 */
export async function preloadModel(
  modelId: string,
  onProgress?: (text: string) => void
): Promise<void> {
  await loadEngine(parseModelId(modelId), onProgress);
}

/** True when an engine for this model is already loaded in this page session. */
export function isModelLoaded(modelId: string): boolean {
  return engineReady && engineModelId === modelId;
}

export async function unloadModel(): Promise<void> {
  const engine = enginePromise;
  enginePromise = null;
  engineModelId = null;
  engineReady = false;
  if (!engine) return;
  // A rejected load promise has nothing to unload, and must not turn Release into an error.
  const settled = await engine.catch(() => null);
  await settled?.unload?.();
}

/**
 * Pulls the answer out of a completion response, refusing to pass an empty one along.
 *
 * Kept separate from the request so the failure modes are unit-testable without WebGPU:
 * the whole class of "engine ran, bubble stayed blank" bugs lives in this mapping.
 */
export function extractContent(response: unknown): string {
  const content = (
    response as { choices?: Array<{ message?: { content?: unknown } }> } | undefined
  )?.choices?.[0]?.message?.content;

  if (typeof content !== 'string') {
    throw new WebLLMError('WebLLM returned no message content.');
  }
  // An empty string is a *successful* call that produced nothing, and it used to be
  // returned as-is: the tutor rendered a blank bubble with no error, so the failure was
  // invisible. The usual reason on these builds is the narrow sliding window.
  if (!content.trim()) {
    throw new WebLLMError(
      'The browser model finished without producing any text. Its attention window ' +
        'is narrow (a 2048-token sliding window on the bundled Llama builds), so a long ' +
        'lesson context can push the question out of what the model can see. Ask something ' +
        'shorter, or switch to Ollama or a cloud provider for long material.'
    );
  }
  return content;
}

/** Runs a chat completion to completion. WebLLM's API mirrors OpenAI's shape. */
export async function generateWithWebLLM(
  messages: ChatMessage[],
  options: {
    model: string;
    temperature?: number;
    maxTokens?: number;
    onProgress?: (text: string) => void;
  }
): Promise<string> {
  const modelId = parseModelId(options.model);
  const engine = await loadEngine(modelId, options.onProgress);

  try {
    const response = await resolveChatApi(engine).create({
      model: modelId,
      messages: messages.map((message) => ({ role: message.role, content: message.content })),
      temperature: options.temperature ?? 0.3,
      // Asking for 2048 output tokens from a model whose attention covers 2048 in total
      // leaves nothing for the reply. A capped answer that arrives beats a complete one
      // that never does; tutor chunks are written to stay well under this.
      max_tokens: Math.min(options.maxTokens ?? 1024, 1024),
      stream: false,
    });

    return extractContent(response);
  } catch (error) {
    if (error instanceof WebLLMError) throw error;
    throw describeFailure(error);
  }
}

/**
 * Input budget for the browser models, in tokens.
 *
 * The bundled builds (`Llama-3.2-1B-Instruct-q4f16_1-MLC` and siblings) declare
 * `sliding_window: 2048`: attention only covers the most recent 2048 tokens. The generic
 * context window used for cloud providers is 8000, so a lesson's system prompt plus
 * history could fill the frame and push the learner's actual question past the end of
 * what the model attends to — the request then succeeds and answers with nothing.
 * Keeping input well under the sliding window leaves the question visible and room for
 * the reply.
 */
export const WEBLLM_INPUT_TOKEN_BUDGET = 1400;

/**
 * Wraps a finished completion as an OpenAI-style SSE body so the existing streaming
 * consumer works unchanged.
 *
 * Trade-off worth stating: the tutor receives the answer in one chunk, so it appears at
 * once instead of typing out token by token. WebLLM can stream, but plumbing its async
 * iterator through this Response shape adds a second code path for no learner benefit.
 */
export function toSSEResponse(text: string): Response {
  const payload = `data: ${JSON.stringify({
    choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }],
  })}\n\ndata: [DONE]\n\n`;

  return new Response(payload, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}
