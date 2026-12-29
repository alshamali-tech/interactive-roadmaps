import { SYSTEM_PROMPT, buildLessonContext } from './prompts';
import { buildContextWindow } from './contextManager';
import { generateWithWebLLM, toSSEResponse, WEBLLM_INPUT_TOKEN_BUDGET } from './webllm';
import { throwIfAborted } from './retry';
import type { AISettings } from './settings';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LessonContext {
  title: string;
  description?: string;
  content?: string;
  module?: string;
  tags?: string[];
  id?: string;
  /**
   * The H2 section title the user is currently viewing (tracked via
   * IntersectionObserver on the lesson page). Makes AI responses
   * much more relevant to what the user is reading right now.
   */
  currentSection?: string;
}

// ───────────────────────────────────────────────────────────────
// Internal helpers
// ───────────────────────────────────────────────────────────────

/**
 * A user-supplied Ollama endpoint, checked before it is ever fetched.
 *
 * The base URL is free-form settings — and settings can arrive from an imported
 * backup file — so it is treated as untrusted input rather than as something the
 * user obviously means well by. Two concrete problems this closes:
 * - a non-http(s) scheme (`file://`, `javascript://`) reaching `fetch`;
 * - a bearer key travelling in cleartext to a machine on someone's LAN.
 * Loopback http stays allowed: that is the normal local Ollama setup, and the
 * existing tests depend on it.
 */
function resolveLocalEndpoint(baseUrl: string, apiKey: string): { url: string; host: string; secure: boolean } {
  const trimmed = (baseUrl ?? '').trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Invalid base URL "${baseUrl}". Expected an http(s) address such as http://localhost:11434/v1`
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Base URL must use http:// or https://, received "${parsed.protocol}//".`
    );
  }
  const host = parsed.hostname.toLowerCase();
  const secure =
    parsed.protocol === 'https:' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('127.');
  if (apiKey && !secure) {
    throw new Error(
      'Refusing to send your API key to a non-local address over unencrypted http. ' +
        'Use an https endpoint, or run the model locally.'
    );
  }
  return { url: `${trimmed}/chat/completions`, host, secure };
}

function getEndpointAndHeaders(
  settings: AISettings
): { url: string; headers: Record<string, string> } {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  switch (settings.provider) {
    case 'openai':
      return {
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { ...headers, Authorization: `Bearer ${settings.apiKey}` },
      };
    case 'groq':
      return {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        headers: { ...headers, Authorization: `Bearer ${settings.apiKey}` },
      };
    case 'ollama': {
      const { url } = resolveLocalEndpoint(settings.baseUrl, settings.apiKey);
      if (settings.apiKey) {
        headers['Authorization'] = `Bearer ${settings.apiKey}`;
      }
      return { url, headers };
    }
    case 'none':
    default:
      throw new Error(
        'No AI provider configured. Please go to Settings to connect an AI provider.'
      );
  }
}

function wrapNetworkError(error: unknown, provider: string): unknown {  if (
    error instanceof TypeError &&
    error.message.includes('Failed to fetch')
  ) {
    return new Error(
      `Network error connecting to ${provider}. ` +
        `If using Ollama, make sure it's running with CORS enabled: ` +
        `$env:OLLAMA_ORIGINS="*"; ollama serve`
    );
  }
  return error;
}

// ───────────────────────────────────────────────────────────────
// Streaming chat completion (for lesson chat UI)
// ───────────────────────────────────────────────────────────────

export async function streamChatCompletion(
  messages: ChatMessage[],
  settings: AISettings,
  signal?: AbortSignal,
  lessonContext?: LessonContext
): Promise<Response> {
  let fullSystemPrompt = SYSTEM_PROMPT;
  if (lessonContext) {
    fullSystemPrompt = `${SYSTEM_PROMPT}\n\n${buildLessonContext(lessonContext)}`;
  }

  const systemMessage: ChatMessage = {
    role: 'system',
    content: fullSystemPrompt,
  };

  // WebLLM's bundled builds attend over only the last ~2048 tokens, so the generic
  // 8000-token window is trimmed to fit the model that actually has to read it.
  const payloadMessages = buildContextWindow(
    systemMessage,
    messages,
    settings.provider === 'webllm' ? WEBLLM_INPUT_TOKEN_BUDGET : undefined
  );

  // P5: a local engine has no SSE endpoint, so the completed answer is wrapped in
  // one so the existing stream reader consumes it unchanged. The tutor receives
  // the reply in a single chunk rather than token-by-token.
  if (settings.provider === 'webllm') {
    throwIfAborted(signal);
    const text = await generateWithWebLLM(payloadMessages, {
      model: settings.webllmModel ?? '',
      temperature: 0.7,
    });
    throwIfAborted(signal);
    return toSSEResponse(text);
  }

  const { url, headers } = getEndpointAndHeaders(settings);

  const body = JSON.stringify({
    model: settings.model,
    messages: payloadMessages,
    stream: true,
    temperature: 0.7,
  });

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI Provider Error (${response.status}): ${errorText}`);
    }

    return response;
  } catch (error) {
    throw wrapNetworkError(error, settings.provider);
  }
}

// ───────────────────────────────────────────────────────────────
// Non-streaming chat completion (for lesson chat UI — full response)
// ───────────────────────────────────────────────────────────────

export async function generateChatCompletion(
  messages: ChatMessage[],
  settings: AISettings,
  lessonContext?: LessonContext
): Promise<string> {
  let fullSystemPrompt = SYSTEM_PROMPT;
  if (lessonContext) {
    fullSystemPrompt = `${SYSTEM_PROMPT}\n\n${buildLessonContext(lessonContext)}`;
  }

  const systemMessage: ChatMessage = {
    role: 'system',
    content: fullSystemPrompt,
  };

  const payloadMessages = buildContextWindow(
    systemMessage,
    messages,
    settings.provider === 'webllm' ? WEBLLM_INPUT_TOKEN_BUDGET : undefined
  );

  if (settings.provider === 'webllm') {
    return generateWithWebLLM(payloadMessages, {
      model: settings.webllmModel ?? '',
      temperature: 0.7,
    });
  }

  const { url, headers } = getEndpointAndHeaders(settings);

  const body = JSON.stringify({
    model: settings.model,
    messages: payloadMessages,
    stream: false,
    temperature: 0.7,
  });

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI Provider Error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
  } catch (error) {
    throw wrapNetworkError(error, settings.provider);
  }
}

// ───────────────────────────────────────────────────────────────
// Raw completion (for course generation)
// Sends a custom system prompt + user prompt WITHOUT injecting
// the anti-cheat SYSTEM_PROMPT. Used by the course generator
// where we need full control over the system prompt.
// ───────────────────────────────────────────────────────────────

export async function generateRawCompletion(
  systemPrompt: string,
  userPrompt: string,
  settings: AISettings,
  options: { temperature?: number; signal?: AbortSignal; maxTokens?: number } = {}
): Promise<string> {
  const { temperature = 0.3, signal, maxTokens } = options;

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  // Course generation (including the staged pipeline) goes through here, so
  // WebLLM works for generation without any key, URL or local server.
  if (settings.provider === 'webllm') {
    throwIfAborted(signal);
    const text = await generateWithWebLLM(messages, {
      model: settings.webllmModel ?? '',
      temperature,
      maxTokens,
    });
    throwIfAborted(signal);
    return text;
  }

  const { url, headers } = getEndpointAndHeaders(settings);

  const body: Record<string, unknown> = {
    model: settings.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    stream: false,
    temperature,
  };

  if (maxTokens) body.max_tokens = maxTokens;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI Provider Error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('AI response did not contain text content.');
    }
    return content;
  } catch (error) {
    throw wrapNetworkError(error, settings.provider);
  }
}
