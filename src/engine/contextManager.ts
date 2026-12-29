import type { ChatMessage } from './aiService';

/**
 * Rough token estimate: 1 token ≈ 4 characters (English).
 *
 * This is NOT a precise tokenizer (tiktoken, cl100k_base, etc.) —
 * it's a cheap budget guard to prevent exceeding the context window
 * of small local models like llama3.2 (4K-8K tokens).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/**
 * Builds a message array that fits within a token budget.
 *
 * Strategy (sliding window with marker):
 * - Always include the system prompt first (most important, contains lesson context)
 * - Fill from the NEWEST messages backwards (most relevant to current question)
 * - If older messages are dropped, prepend a marker message so the AI knows
 *   there was earlier context that was trimmed
 *
 * @param systemMessage  The system prompt (with lesson context)
 * @param messages       The user/assistant conversation messages
 * @param maxTokens      Total token budget (default 8000 — safe for llama3.2)
 */
export function buildContextWindow(
  systemMessage: ChatMessage,
  messages: ChatMessage[],
  maxTokens: number = 8000
): ChatMessage[] {
  // A caller such as SocraticChat already leads with its own system message: the
  // persona built for the current mode, lesson and memory block. The service layer
  // passes a generic default alongside it. Discarding the caller's prompt (which a
  // previous revision did while deduplicating system roles) silently strips the
  // anti-cheat rules, the lesson context and the study memory for EVERY provider, so
  // the two are merged into one prompt instead.
  const callerSystem = messages[0]?.role === 'system' ? messages[0] : null;
  const history = callerSystem ? messages.slice(1) : messages;

  const mergedContent =
    callerSystem && callerSystem.content.trim() && callerSystem.content !== systemMessage.content
      ? `${systemMessage.content}\n\n${callerSystem.content}`
      : systemMessage.content;

  const systemTokens = estimateTokens(mergedContent);
  let budget = Math.max(0, maxTokens - systemTokens);

  const kept: ChatMessage[] = [];

  // Walk from newest to oldest, keeping messages that fit.
  // Reserve ~20 tokens per message for role/overhead.
  const PER_MSG_OVERHEAD = 20;
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    const msgTokens = estimateTokens(msg.content) + PER_MSG_OVERHEAD;
    // The newest turn is the question being asked. It is kept even when it busts the
    // budget: without it the request is a system prompt with nothing to answer, and a
    // model asked that returns an empty completion. Trimming may make the answer worse;
    // dropping the question makes it meaningless.
    if (msgTokens > budget && i !== history.length - 1) break;
    kept.unshift(msg);
    budget = Math.max(0, budget - msgTokens);
  }

  const droppedCount = history.length - kept.length;

  // The trim note is folded into the single system message rather than unshifted as a
  // second one. WebLLM validates that the system prompt is the FIRST message and
  // rejects the request outright ("System prompt should always be the first message
  // in `messages`") when another system role appears at index 1 — so a long chat with
  // a browser model failed exactly when it got long enough to trim. Cloud providers
  // tolerate it, which is why this only ever showed up on WebLLM.
  const system: ChatMessage =
    droppedCount > 0
      ? {
          role: 'system',
          content:
            `${mergedContent}\n\n[Conversation trimmed: ${droppedCount} older message${
              droppedCount > 1 ? 's were' : ' was'
            } removed to fit the context window. Continue based on what remains below, and ask the user to restate important context if needed.]`,
        }
      : { ...systemMessage, content: mergedContent };

  // Any *interior* system message would break the same invariant, so it is dropped.
  const conversation = kept.filter((msg) => msg.role !== 'system');

  return [system, ...conversation];
}
