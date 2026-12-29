/**
 * Module 1: Foundations — AI Engineer Track
 *
 * The first module in the AI Engineer roadmap. Introduces core concepts
 * like tokens/context windows and networking fundamentals that every
 * AI engineer needs to understand.
 */

import type { Lesson } from '@/curriculum/schema';

export const module01Lessons: Lesson[] = [
  {
    id: 'tokens',
    title: 'Tokens & Context Windows',
    description:
      'Understand how LLMs process text and why context window limits matter for your prompts.',
    prerequisites: [],
    metadata: {
      difficulty: 'beginner',
      estimatedMinutes: 10,
      tags: ['llm', 'tokens', 'context'],
      version: '1.0.0',
    },
    content: {
      markdown: `# Understanding Tokens & Context Windows

Large Language Models don't read words. They read **tokens**. A token is roughly 4 characters, or about 3/4 of a word.

### Why does this matter?
Every model has a **Context Window** (e.g., 4,096 tokens). If your prompt + the AI's response exceeds this limit, the model will crash or truncate your text.

Let's test this! Type some text in the Sandbox below and watch how many tokens it generates.

{{widget:sandbox-tokens}}

### Challenge
Try pasting a large block of text (like a terms of service agreement) into the sandbox. Notice how quickly the token count climbs!`,
      widgets: [
        {
          id: 'sandbox-tokens',
          type: 'sandbox',
          props: {
            inputType: 'text',
            outputType: 'text',
            initialState: 'Type here to count tokens...',
            label: 'Token Counter',
            placeholder: 'Paste or type any text to see how many tokens it generates...',
            processFunction: `function process(input) {
  // Simple token approximation: ~4 chars per token (GPT-style)
  const chars = input.length;
  const words = input.trim() ? input.trim().split(/\\s+/).length : 0;
  const approxTokens = Math.ceil(chars / 4);
  const sentences = input.split(/[.!?]+/).filter(s => s.trim()).length;

  return \`
Character count:  \${chars}
Word count:       \${words}
Sentence count:   \${sentences}
──────────────────────────
Approx tokens:    ~\${approxTokens}
(GPT-style: ~4 chars per token)

Context window usage (4K model):
\${'█'.repeat(Math.min(Math.round((approxTokens / 4096) * 30), 30))}\${'░'.repeat(Math.max(30 - Math.round((approxTokens / 4096) * 30), 0))} \${((approxTokens / 4096) * 100).toFixed(1)}%
\`;
}`,
          },
        },
      ],
    },
  },
  {
    id: 'tcp-ip-basics',
    title: 'Network Basics: The TCP/IP Handshake',
    description:
      'Learn the 3-way handshake that underpins every network request — and why it matters for AI latency.',
    prerequisites: ['tokens'],
    metadata: {
      difficulty: 'intermediate',
      estimatedMinutes: 8,
      tags: ['networking', 'backend', 'tcp'],
      version: '1.0.0',
    },
    content: {
      markdown: `# The TCP/IP 3-Way Handshake

Before data can be sent over a network, the client and server must establish a connection. This is called the 3-way handshake (SYN, SYN-ACK, ACK).

Follow the packets below. Each arrow is a round trip across the ocean — click a node to see what the operating system is doing at that moment.

{{widget:tcp-handshake}}

As an AI Engineer, you need to understand this because network latency during this handshake can severely impact the **Time-to-First-Token (TTFT)** in your RAG pipelines. Every external API call to an LLM provider (OpenAI, Anthropic, etc.) goes through this handshake before any data flows.

### Key Takeaway
When you see high TTFT numbers in your AI application, the TCP handshake is often the hidden culprit — especially for users far from the provider's data centers.`,
      widgets: [
        {
          id: 'tcp-handshake',
          type: 'context-diagram',
          props: {
            diagram: {
              type: 'flow',
              title: 'TCP + TLS: what you pay before the first byte',
              nodes: [
                {
                  id: 'app',
                  label: 'Client app',
                  type: 'input',
                  icon: 'globe',
                  description:
                    'Your code calls fetch(). Nothing has crossed the wire yet — a cold DNS lookup can add another round trip before SYN is even sent.',
                },
                {
                  id: 'syn',
                  label: 'SYN',
                  type: 'process',
                  icon: 'arrow-up-from-line',
                  description:
                    'The client picks a random sequence number x and sends SYN, then waits in SYN_SENT. This is round trip one.',
                },
                {
                  id: 'synack',
                  label: 'SYN-ACK',
                  type: 'process',
                  icon: 'server',
                  description:
                    'The server allocates connection state, acknowledges x+1 and offers its own sequence number y. Still no application data.',
                },
                {
                  id: 'ack',
                  label: 'ACK',
                  type: 'process',
                  icon: 'arrow-down-to-line',
                  description:
                    'The client acknowledges y+1 and both sides reach ESTABLISHED. One round trip spent, and the prompt has not started moving.',
                },
                {
                  id: 'tls',
                  label: 'TLS handshake',
                  type: 'decision',
                  icon: 'lock',
                  description:
                    'HTTPS layers its own handshake on top. Whether a previous session can be resumed decides how much extra you pay.',
                },
                {
                  id: 'resumed',
                  label: 'Session resumed',
                  type: 'process',
                  icon: 'zap',
                  description:
                    'A cached TLS session resumes in one round trip. Reuse the connection (keep-alive) and you skip TCP and TLS both — the reason connection pooling shows up in every latency postmortem.',
                },
                {
                  id: 'full',
                  label: 'Full handshake',
                  type: 'process',
                  icon: 'shield',
                  description:
                    'A cold connection negotiates from scratch: two extra round trips on TLS 1.3, three on TLS 1.2.',
                },
                {
                  id: 'ttft',
                  label: 'First token',
                  type: 'output',
                  icon: 'send',
                  description:
                    'Only now does the prompt stream back. Every round trip above is TTFT with no model work in it — which is why a nearby region and a warm connection beat a faster GPU.',
                },
              ],
              edges: [
                { from: 'app', to: 'syn', label: 'connect()' },
                { from: 'syn', to: 'synack', label: '1 RTT' },
                { from: 'synack', to: 'ack' },
                { from: 'ack', to: 'tls', label: 'HTTPS' },
                { from: 'tls', to: 'resumed', label: 'cached' },
                { from: 'tls', to: 'full', label: 'new' },
                { from: 'resumed', to: 'ttft' },
                { from: 'full', to: 'ttft', label: '+2 RTT' },
              ],
            },
          },
        },
      ],
    },
  },
];