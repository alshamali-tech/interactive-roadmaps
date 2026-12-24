import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MarkdownRenderer } from './MarkdownRenderer';
import { widgetRegistry } from '@/engine/registry';
import type { WidgetConfig } from '@/curriculum/schema';

// Mock the widget registry
vi.mock('@/engine/registry', () => ({
  widgetRegistry: {
    resolve: vi.fn((widget: WidgetConfig) => {
      if (widget.type === 'sandbox') {
        return function MockSandbox() {
          return <div data-testid="mock-sandbox">Mock Sandbox Widget</div>;
        };
      }
      if (widget.type === 'mutator') {
        // Stands in for a widget that throws during render, to prove the
        // boundary isolates it instead of blanking the lesson.
        return function MockCrashingWidget() {
          throw new Error('widget exploded during render');
        };
      }
      return null;
    }),
  },
}));

describe('MarkdownRenderer', () => {

  it('renders basic markdown content', () => {
    const markdown = '# Hello World\n\nThis is a paragraph.';
    render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    expect(screen.getByText('Hello World')).toBeInTheDocument();
    expect(screen.getByText('This is a paragraph.')).toBeInTheDocument();
  });

  it('contains a crashing widget to its own fallback and keeps the lesson readable', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <MarkdownRenderer
        markdown={'Prose before the widget.\n\n<widget id="boom"></widget>\n\nProse after the widget.'}
        widgets={[{ id: 'boom', type: 'mutator', props: {} } as unknown as WidgetConfig]}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('This interactive widget crashed');
    expect(screen.getByText(/Prose before the widget/)).toBeInTheDocument();
    expect(screen.getByText(/Prose after the widget/)).toBeInTheDocument();
    expect(spy).toHaveBeenCalled();

    spy.mockRestore();
  });

  it('renders headings with data-section-title attributes', () => {
    const markdown = '# Main Title\n\n## Section One\n\n### Subsection';
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    const h1 = container.querySelector('h1[data-section-title="Main Title"]');
    const h2 = container.querySelector('h2[data-section-title="Section One"]');
    const h3 = container.querySelector('h3[data-section-title="Subsection"]');

    expect(h1).toBeInTheDocument();
    expect(h2).toBeInTheDocument();
    expect(h3).toBeInTheDocument();
  });

  it('renders code blocks with copy button on hover', async () => {
    const markdown = '```javascript\nconst x = 10;\n```';
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    const codeBlock = container.querySelector('pre');
    expect(codeBlock).toBeInTheDocument();
    expect(codeBlock).toHaveTextContent('const x = 10;');

    // Copy button should be present
    const copyButton = screen.getByLabelText('Copy code');
    expect(copyButton).toBeInTheDocument();
  });

  it('updates UI to show success when copy button is clicked', async () => {
    const user = userEvent.setup();
    const markdown = '```javascript\nconst x = 10;\n```';
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    // Verify the correct code text is rendered in the <pre> element
    const preElement = container.querySelector('pre');
    expect(preElement).toBeInTheDocument();
    expect(preElement?.textContent?.trim()).toContain('const x = 10;');

    // Click the copy button
    const copyButton = screen.getByLabelText('Copy code');
    await user.click(copyButton);

    // Verify the UI updates to show success (the green checkmark appears).
    // This proves the copy handler executed successfully and the component
    // provides visual feedback to the user.
    await waitFor(() => {
      const svg = copyButton.querySelector('svg');
      expect(svg).toHaveClass('text-green-400');
    });
  });

  it('renders inline code with proper styling', () => {
    const markdown = 'Use the `console.log()` function.';
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    const inlineCode = container.querySelector('code:not(pre code)');
    expect(inlineCode).toBeInTheDocument();
    expect(inlineCode).toHaveTextContent('console.log()');
    expect(inlineCode).toHaveClass('bg-muted/60');
  });

  it('renders tables from GFM markdown', () => {
    const markdown = `| Header 1 | Header 2 |
|----------|----------|
| Cell 1   | Cell 2   |`;
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    const table = container.querySelector('table');
    expect(table).toBeInTheDocument();

    const headers = container.querySelectorAll('th');
    expect(headers).toHaveLength(2);
    expect(headers[0]).toHaveTextContent('Header 1');
    expect(headers[1]).toHaveTextContent('Header 2');
  });

  it('renders widgets when widget syntax is present', () => {
    const markdown = '{{widget:test-sandbox}}';
    const widgets: WidgetConfig[] = [
      {
        id: 'test-sandbox',
        type: 'sandbox',
        props: {
          inputType: 'text',
          outputType: 'text',
          initialState: 'test',
        },
      },
    ];

    render(<MarkdownRenderer markdown={markdown} widgets={widgets} />);

    expect(screen.getByTestId('mock-sandbox')).toBeInTheDocument();
  });

  it('shows unknown widget message for unregistered widget types', () => {
    const markdown = '{{widget:unknown-widget}}';
    const widgets = [
      {
        id: 'unknown-widget',
        type: 'unknown',
        props: {},
      },
    ] as unknown as WidgetConfig[];

    render(<MarkdownRenderer markdown={markdown} widgets={widgets} />);

    expect(screen.getByText('Unknown widget type:')).toBeInTheDocument();
    expect(screen.getByText('unknown')).toBeInTheDocument();
  });

  describe('<widget> tag injection', () => {
    it('renders widget component when <widget> tag with valid id is used', () => {
      const markdown = '<widget id="html-tag-sandbox"></widget>';
      const widgets: WidgetConfig[] = [
        {
          id: 'html-tag-sandbox',
          type: 'sandbox',
          props: {
            inputType: 'text',
            outputType: 'text',
            initialState: 'test',
          },
        },
      ];

      render(<MarkdownRenderer markdown={markdown} widgets={widgets} />);

      expect(screen.getByTestId('mock-sandbox')).toBeInTheDocument();
    });

    it('reports a dangling widget reference instead of printing the marker', () => {
      const markdown = '<widget id="nonexistent-id"></widget>';
      render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

      expect(screen.getByRole('note')).toHaveTextContent(/missing from this lesson/);
      expect(screen.getByText('nonexistent-id')).toBeInTheDocument();
      // The literal marker must never leak into the page.
      expect(screen.queryByText(/\{\{widget:/)).not.toBeInTheDocument();
    });

    it('shows an unknown-widget message when the type is not registered', () => {
      const markdown = '<widget id="unregistered-type-widget"></widget>';
      const widgets = [
        {
          id: 'unregistered-type-widget',
          type: 'some-unregistered-type',
          props: {},
        },
      ] as unknown as WidgetConfig[];

      render(<MarkdownRenderer markdown={markdown} widgets={widgets} />);

      expect(screen.getByText(/Unknown widget type:/)).toBeInTheDocument();
      expect(screen.getByText('some-unregistered-type')).toBeInTheDocument();
    });

    it('renders <widget> and {{widget}} forms through the same wrapper', () => {
      const widgets: WidgetConfig[] = [
        {
          id: 'prose-test-sandbox',
          type: 'sandbox',
          props: {
            inputType: 'text',
            outputType: 'text',
            initialState: 'test',
          },
        },
      ];

      const htmlForm = render(
        <MarkdownRenderer markdown={'<widget id="prose-test-sandbox"></widget>'} widgets={widgets} />
      );
      const markerForm = render(
        <MarkdownRenderer markdown={'{{widget:prose-test-sandbox}}'} widgets={widgets} />
      );

      // Both dialects now resolve through the segment splitter, so neither can
      // depend on raw-HTML rendering. Scoped to each container because both
      // renders share the document.
      expect(htmlForm.container.querySelector('[data-testid="mock-sandbox"]')).toBeTruthy();
      expect(markerForm.container.querySelector('[data-testid="mock-sandbox"]')).toBeTruthy();
      expect(htmlForm.container.querySelector('.my-5')).toBeTruthy();
      expect(markerForm.container.querySelector('.my-5')).toBeTruthy();
    });
  });

  /**
   * Lesson markdown is model-produced from untrusted input (a pasted article or a
   * fetched URL), so raw HTML in it is an injection channel into this origin, where
   * API keys live in localStorage. These assert the channel is closed.
   */
  describe('raw HTML is not rendered (injection defence)', () => {
    it('does not render an <img> with an event handler', () => {
      const { container } = render(
        <MarkdownRenderer
          markdown={'Before\n\n<img src="x" onerror="fetch(`//evil`)" />\n\nAfter'}
          widgets={[]}
        />
      );

      expect(container.querySelector('img')).toBeNull();
    });

    it('does not render a script tag or an inline iframe', () => {
      const { container } = render(
        <MarkdownRenderer
          markdown={'Text\n\n<script>alert(1)</script>\n\n<iframe src="https://evil.test"></iframe>'}
          widgets={[]}
        />
      );

      expect(container.querySelector('script')).toBeNull();
      expect(container.querySelector('iframe')).toBeNull();
    });

    it('does not turn a widget marker into an HTML element', () => {
      const { container } = render(
        <MarkdownRenderer markdown={'<widget id="x" onload="steal()"></widget>'} widgets={[]} />
      );

      expect(container.querySelector('widget')).toBeNull();
      // Surfaced as the missing-widget note rather than silently swallowed.
      expect(screen.getByRole('note')).toBeInTheDocument();
    });

    it('still renders safe markdown: links, lists, tables and code', () => {
      const markdown = [
        '# Title',
        '',
        'A [link](https://example.com) and **bold** text.',
        '',
        '- item one',
        '- item two',
        '',
        '| a | b |',
        '| - | - |',
        '| 1 | 2 |',
        '',
        '```js',
        'const x = 1;',
        '```',
      ].join('\n');

      const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

      const anchor = container.querySelector('a[href="https://example.com"]');
      expect(anchor).toBeTruthy();
      expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(container.querySelectorAll('li')).toHaveLength(2);
      expect(container.querySelector('table')).toBeTruthy();
      expect(container.textContent).toContain('const x = 1;');
    });
  });

  it('injects AI prompts after every 2nd section when showAITutor is true', () => {
    const markdown = `## Section 1\n\nContent 1\n\n## Section 2\n\nContent 2\n\n## Section 3\n\nContent 3\n\n## Section 4\n\nContent 4`;
    render(<MarkdownRenderer markdown={markdown} widgets={[]} showAITutor={true} />);

    // Should have 2 AI prompts (after section 2 and section 4)
    const aiPrompts = screen.getAllByText('Have questions about this section? Use the AI Tutor to get help.');
    expect(aiPrompts).toHaveLength(2);

    const askButtons = screen.getAllByText('Ask AI');
    expect(askButtons).toHaveLength(2);
  });

  it('does not inject AI prompts when showAITutor is false', () => {
    const markdown = `## Section 1\n\nContent 1\n\n## Section 2\n\nContent 2`;
    render(<MarkdownRenderer markdown={markdown} widgets={[]} showAITutor={false} />);

    expect(screen.queryByText('Have questions about this section?')).not.toBeInTheDocument();
  });

  it('calls onAskAI callback when Ask AI button is clicked', async () => {
    const user = userEvent.setup();
    const mockOnAskAI = vi.fn();
    const markdown = `## Section 1\n\nContent 1\n\n## Section 2\n\nContent 2`;
    render(
      <MarkdownRenderer
        markdown={markdown}
        widgets={[]}
        showAITutor={true}
        onAskAI={mockOnAskAI}
      />
    );

    const askButton = screen.getByText('Ask AI');
    await user.click(askButton);

    expect(mockOnAskAI).toHaveBeenCalledWith('Section 2');
  });

  it('applies prose classes for typography', () => {
    const markdown = '# Test';
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    const wrapper = container.firstChild;
    expect(wrapper).toHaveClass('prose');
    expect(wrapper).toHaveClass('prose-slate');
    expect(wrapper).toHaveClass('dark:prose-invert');
    expect(wrapper).toHaveClass('max-w-none');
  });

  it('renders lists correctly', () => {
    const markdown = `- Item 1\n- Item 2\n- Item 3`;
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    const listItems = container.querySelectorAll('li');
    expect(listItems).toHaveLength(3);
    expect(listItems[0]).toHaveTextContent('Item 1');
    expect(listItems[1]).toHaveTextContent('Item 2');
    expect(listItems[2]).toHaveTextContent('Item 3');
  });

  it('renders blockquotes', () => {
    const markdown = '> This is a quote';
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} />);

    const blockquote = container.querySelector('blockquote');
    expect(blockquote).toBeInTheDocument();
    expect(blockquote).toHaveTextContent('This is a quote');
  });

  it('handles empty markdown gracefully', () => {
    const { container } = render(<MarkdownRenderer markdown="" widgets={[]} />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('accepts custom className prop', () => {
    const markdown = '# Test';
    const { container } = render(<MarkdownRenderer markdown={markdown} widgets={[]} className="custom-class" />);

    const wrapper = container.firstChild;
    expect(wrapper).toHaveClass('custom-class');
  });

  /**
   * Regression: navigating between lessons must not leak a widget's stale state.
   * Lesson/CustomCourse stay mounted across navigation, so if widgets were keyed
   * by segment index React would reuse the previous lesson's widget instance and
   * its useState(initialState) would never re-run — the Semver sandbox showed the
   * Git sandbox's input. Keying by widget id forces a remount. This test uses a
   * stateful stand-in that seeds local state from initialState exactly once, so it
   * fails under an index key and passes under an id key.
   */
  it('remounts a widget when the widget id changes so stale input cannot leak', () => {
    function StatefulSandbox({ initialState }: { initialState?: string }) {
      const [value] = useState(initialState ?? '');
      return <div data-testid="stateful-sandbox">{value}</div>;
    }
    const resolveMock = vi.mocked(widgetRegistry.resolve);
    const original = resolveMock.getMockImplementation();
    resolveMock.mockImplementation((widget: WidgetConfig) =>
      widget.type === 'sandbox'
        ? (StatefulSandbox as unknown as ReturnType<typeof widgetRegistry.resolve>)
        : null
    );

    try {
      const widgetsA = [
        { id: 'lesson-a-widget-1', type: 'sandbox', props: { initialState: 'GIT COMMANDS' } },
      ] as unknown as WidgetConfig[];
      const widgetsB = [
        { id: 'lesson-b-widget-1', type: 'sandbox', props: { initialState: 'SEMVER CONFIG' } },
      ] as unknown as WidgetConfig[];

      const { rerender } = render(
        <MarkdownRenderer markdown={'{{widget:lesson-a-widget-1}}'} widgets={widgetsA} />
      );
      expect(screen.getByTestId('stateful-sandbox')).toHaveTextContent('GIT COMMANDS');

      // Navigate to another lesson: same segment position, different widget id.
      rerender(
        <MarkdownRenderer markdown={'{{widget:lesson-b-widget-1}}'} widgets={widgetsB} />
      );
      expect(screen.getByTestId('stateful-sandbox')).toHaveTextContent('SEMVER CONFIG');
    } finally {
      if (original) resolveMock.mockImplementation(original);
    }
  });
});
