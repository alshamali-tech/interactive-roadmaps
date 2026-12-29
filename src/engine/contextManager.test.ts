import { describe, it, expect } from 'vitest';
import { estimateTokens, buildContextWindow } from './contextManager';
import type { ChatMessage } from './aiService';

describe('estimateTokens', () => {
  it('returns 0 for empty string', () => {
    expect(estimateTokens('')).toBe(0);
  });

  it('roughly approximates 1 token per 4 characters', () => {
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(estimateTokens('x'.repeat(100))).toBe(25);
  });
});

describe('buildContextWindow', () => {
  const system: ChatMessage = { role: 'system', content: 'SYSTEM' };

  it('always keeps system message first', () => {
    const msgs: ChatMessage[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ];
    const result = buildContextWindow(system, msgs, 8000);
    // Content equality, not identity: the system message is rebuilt when a caller
    // prompt is merged or a trim note is folded in.
    expect(result[0].role).toBe('system');
    expect(result[0].content).toBe('SYSTEM');
    expect(result.length).toBe(3);
  });

  it('keeps all messages when under budget', () => {
    const msgs: ChatMessage[] = [
      { role: 'user', content: 'question' },
      { role: 'assistant', content: 'answer' },
    ];
    const result = buildContextWindow(system, msgs, 8000);
    expect(result.length).toBe(3);
    expect(result[1].content).toBe('question');
    expect(result[2].content).toBe('answer');
  });

  it('prefers newest messages when over budget', () => {
    // Each message ~1000 chars = ~250 tokens
    // System = 6 chars = 2 tokens. Budget = 550 tokens.
    // Should fit 2 messages (500 tokens + overhead), dropping the oldest.
    const big = (s: string) => ({ role: 'user' as const, content: s.repeat(1000) });
    const msgs: ChatMessage[] = [
      { role: 'user', content: 'oldest' },
      big('A'),
      big('B'),
    ];

    const result = buildContextWindow(system, msgs, 550);
    // System first — a new object when a trim note is folded in, so assert the role
    // and content rather than identity.
    expect(result[0].role).toBe('system');
    expect(result[0].content).toContain('SYSTEM');
    // The 'oldest' message should have been dropped in favor of A, B
    const contents = result.map((m) => m.content);
    expect(contents).not.toContain('oldest');
    expect(contents.some((c) => c.includes('A'))).toBe(true);
    expect(contents.some((c) => c.includes('B'))).toBe(true);
  });

  it('prepends a marker when messages are dropped', () => {
    // Budget = 700. System = 2 tokens. Remaining = 698.
    // We need the "keep" message to be ~695 tokens, leaving < 20 for the next message's overhead.
    // 675 repeats of a 4-char string = 2700 chars = 675 tokens + 20 overhead = 695 tokens.
    // Remaining budget = 3. Next message overhead = 20. 20 > 3, so it breaks!
    const big = (s: string) => ({ role: 'user' as const, content: s.repeat(675) });
    const msgs: ChatMessage[] = [
      { role: 'user', content: 'will be dropped' },
      big('keep'),
    ];
    const result = buildContextWindow(system, msgs, 700);

    // Exactly ONE system message, at index 0, carrying the trim note. A second system
    // role at index 1 is what WebLLM rejects with "System prompt should always be the
    // first message in `messages`".
    const systemMessages = result.filter((m) => m.role === 'system');
    expect(systemMessages).toHaveLength(1);
    expect(result[0].role).toBe('system');
    expect(result[0].content).toContain('SYSTEM');
    expect(result[0].content).toMatch(/Conversation trimmed: 1 older message was/);
    expect(result.slice(1).every((m) => m.role !== 'system')).toBe(true);
  });

  it('uses plural form when multiple messages dropped', () => {
    // Same logic: "keep" message takes almost all budget, forcing 2 drops.
    const big = (s: string) => ({ role: 'user' as const, content: s.repeat(675) });
    const msgs: ChatMessage[] = [
      { role: 'user', content: 'drop1' },
      { role: 'user', content: 'drop2' },
      big('keep'),
    ];
    const result = buildContextWindow(system, msgs, 700);
    const marker = result.find((m) => m.content.includes('Conversation trimmed'));
    expect(marker).toBeDefined();
    expect(marker!.content).toMatch(/2 older messages were/);
  });

  it('handles empty conversation', () => {
    const result = buildContextWindow(system, [], 8000);
    expect(result).toEqual([system]);
  });

  it('never drops the newest message, even when the system prompt fills the window', () => {
    // The WebLLM blank-answer path: a long merged system prompt left a budget of 0, the
    // walk broke on the first (newest) message, and the request went out as a persona
    // with no question in it. The model then produced nothing at all.
    const result = buildContextWindow(
      { role: 'system', content: 'S'.repeat(12000) },
      [
        { role: 'user', content: 'older context that will not fit' },
        { role: 'user', content: 'why is my query slow' },
      ],
      1400
    );

    expect(result[result.length - 1].content).toBe('why is my query slow');
    expect(result.some((m) => m.content.includes('older context'))).toBe(false);
    expect(result.filter((m) => m.role === 'system')).toHaveLength(1);
  });

  it('keeps a caller-supplied leading system prompt instead of discarding it', () => {
    // SocraticChat sends the persona (anti-cheat rules, lesson context, study memory)
    // as messages[0]. The service layer passes a generic default alongside it. Dropping
    // the caller's copy — which an earlier revision did — left every provider running on
    // the generic prompt only, so the tutor stopped behaving like a tutor.
    const persona: ChatMessage = {
      role: 'system',
      content: 'NEVER GIVE DIRECT ANSWERS. Lesson: Postgres indexes.',
    };

    const result = buildContextWindow(
      system,
      [persona, { role: 'user', content: 'why is my query slow' }],
      8000
    );

    expect(result.filter((m) => m.role === 'system')).toHaveLength(1);
    expect(result[0].content).toContain('SYSTEM');
    expect(result[0].content).toContain('NEVER GIVE DIRECT ANSWERS');
    expect(result[1].content).toBe('why is my query slow');
  });

  it('still merges the caller prompt when the conversation has to be trimmed', () => {
    const persona: ChatMessage = { role: 'system', content: 'PERSONA' };
    const result = buildContextWindow(
      system,
      [
        persona,
        { role: 'user', content: 'a'.repeat(4000) },
        { role: 'assistant', content: 'b'.repeat(4000) },
        { role: 'user', content: 'latest' },
      ],
      700
    );

    const systemMessages = result.filter((m) => m.role === 'system');
    expect(systemMessages).toHaveLength(1);
    expect(systemMessages[0].content).toContain('PERSONA');
    expect(systemMessages[0].content).toMatch(/Conversation trimmed/);
  });

  it('does not duplicate an identical caller prompt', () => {
    const result = buildContextWindow(system, [system, { role: 'user', content: 'hi' }], 8000);
    expect(result[0].content).toBe('SYSTEM');
    expect(result).toHaveLength(2);
  });

  it('drops an interior system message while keeping the leading one', () => {
    // Only index 0 is treated as the caller's prompt. A system role buried mid-history
    // would be a second system message after the merged one, which WebLLM rejects.
    const result = buildContextWindow(
      system,
      [
        { role: 'system', content: 'PERSONA' },
        { role: 'user', content: 'hello' },
        { role: 'system', content: 'sneaked in mid-conversation' },
        { role: 'assistant', content: 'hi there' },
      ],
      8000
    );

    expect(result.filter((m) => m.role === 'system')).toHaveLength(1);
    expect(result[0].content).toContain('PERSONA');
    expect(result.map((m) => m.content)).not.toContain('sneaked in mid-conversation');
    expect(result.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
  });
});
