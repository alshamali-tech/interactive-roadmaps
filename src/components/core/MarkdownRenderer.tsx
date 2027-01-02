import { useState, useCallback, useMemo, useRef, Suspense } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import type { Components } from 'react-markdown';
import { Copy, Check, Sparkles } from 'lucide-react';
import type { WidgetConfig } from '@/curriculum/schema';
import { widgetRegistry } from '@/engine/registry';
import { ErrorBoundary } from '@/components/core/ErrorBoundary';
import type { Diagram } from '@/engine/generatorSchema';

interface MarkdownRendererProps {
  markdown: string;
  widgets: WidgetConfig[];
  showAITutor?: boolean;
  onAskAI?: (sectionTitle: string) => void;
  /** Callback when "Explain This Diagram" is clicked on a ContextDiagram widget */
  onExplainThisDiagram?: (diagram: Diagram) => void;
  /**
   * Owning lesson id (authored curriculum). When present, the executable widgets
   * (sandbox / mutator / trade-off) record widget-activity signals scoped to it,
   * which the capstone/project rubric reads. Generated courses omit it (no rubric).
   */
  lessonId?: string;
  className?: string;
}

interface CodeBlockProps extends React.HTMLAttributes<HTMLPreElement> {
  handleCopyCode: (code: string) => Promise<void>;
  node?: unknown; // react-markdown passes this Hast node - we filter it out
}

/**
 * No rehype-raw here, deliberately.
 *
 * Lesson markdown is model-produced from untrusted input (a pasted article or a
 * fetched URL), so raw HTML in it is an injection channel: an article can
 * prompt the model into emitting `<img onerror=…>`, which would then run in this
 * origin and read the API keys held in localStorage. Widget placement therefore
 * goes through `{{widget:id}}` markers, parsed below into React segments rather
 * than through the HTML pipeline.
 */

function WidgetLoadingPlaceholder({ type }: { type: string }) {
  return (
    <div
      className="my-1 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground animate-pulse"
      role="status"
    >
      <Sparkles className="size-4 mx-auto mb-1" />
      Loading {type} widget…
    </div>
  );
}

function CodeBlock({ children, handleCopyCode, className, node: _node, ...props }: CodeBlockProps) {
  const [isCopied, setIsCopied] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);

  const handleCopy = async () => {
    const codeText = preRef.current?.textContent?.trim() || '';
    if (codeText) {
      await handleCopyCode(codeText);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 1500);
    }
  };

  return (
    <div className="relative group mb-4">
      <pre
        ref={preRef}
        tabIndex={0}
        className={`bg-[#1e1e2e] rounded-lg p-4 overflow-x-auto text-sm pr-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className || ''}`}
        {...props}
      >
        {children}
      </pre>
      <button
        onClick={handleCopy}
        className="absolute top-2 right-2 p-2 rounded bg-[#313244] hover:bg-[#45475a] text-[#cdd6f4] transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
        aria-label={isCopied ? 'Copied' : 'Copy code'}
        title="Copy code"
      >
        {isCopied ? (
          <Check className="size-3.5 text-green-400" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </button>
      <span className="sr-only" role="status">
        {isCopied ? 'Code copied to clipboard' : ''}
      </span>
    </div>
  );
}

type Segment =
  | { type: 'markdown'; content: string }
  | { type: 'widget'; widget: WidgetConfig }
  | { type: 'widget-missing'; widgetId: string }
  | { type: 'ai-prompt'; sectionTitle: string };

export function MarkdownRenderer({
  markdown,
  widgets,
  showAITutor,
  onAskAI,
  onExplainThisDiagram,
  lessonId,
  className = '',
}: MarkdownRendererProps) {
  const handleCopyCode = useCallback(async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // fallback silently
    }
  }, []);

  // Custom components for react-markdown
  const components: Components = useMemo(() => ({
    h1: ({ children, node: _node, ...props }) => (
      <h1
        {...props}
        data-section-title={typeof children === 'string' ? children : undefined}
        className="text-2xl font-bold text-foreground mb-3 mt-2"
      >
        {children}
      </h1>
    ),
    h2: ({ children, node: _node, ...props }) => {
      const title = typeof children === 'string' ? children : undefined;
      return (
        <h2
          {...props}
          data-section-title={title}
          className="text-xl font-semibold text-foreground mb-2 mt-6"
        >
          {children}
        </h2>
      );
    },
    h3: ({ children, node: _node, ...props }) => (
      <h3
        {...props}
        data-section-title={typeof children === 'string' ? children : undefined}
        className="text-lg font-semibold text-foreground mb-2 mt-4"
      >
        {children}
      </h3>
    ),
    pre: (props) => <CodeBlock {...props} handleCopyCode={handleCopyCode} />,
    // GFM tables can be wider than a phone. Wrap them in their own horizontal
    // scroller so the PAGE never overflow-x scrolls (the widget-audit / mobile
    // integration check asserts no page-level horizontal overflow).
    table: ({ node: _node, ...props }) => (
      <div
        role="region"
        aria-label="Data table"
        tabIndex={0}
        className="my-4 overflow-x-auto rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <table {...props} className="w-full text-sm" />
      </div>
    ),
    img: ({ node: _node, ...props }) => (
      <img {...props} className="max-w-full h-auto rounded-lg" loading="lazy" />
    ),
    a: ({ node: _node, children, ...props }) => (
      // Links come from model-produced text: open externally and never let the
      // target reach back to this origin (which holds the API keys).
      <a {...props} target="_blank" rel="noopener noreferrer">
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    ),
    code: ({ className, children, node: _node, ...props }) => {
      const isInline = !className;
      if (isInline) {
        return (
          <code
            className="bg-muted/60 text-foreground/90 rounded px-1.5 py-0.5 text-[0.85em] font-mono"
            {...props}
          >
            {children}
          </code>
        );
      }
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    },
  }), [handleCopyCode]);

  // Split markdown into segments (text, widgets, AI prompts)
  const segments = useMemo(() => {
    const result: Segment[] = [];
    // Widget placement arrives in two dialects: `{{widget:id}}` from authored
    // curriculum and `<widget id="…" />` injected by lessonParser. Folding the
    // HTML form into the brace form and forcing it onto its own line is what
    // lets this file render no raw HTML at all (see rehypePlugins below).
    const normalized = markdown.replace(
      /<widget\b[^>]*?\bid=(?:"([^"]+)"|'([^']+)')[^>]*\/?>(?:\s*<\/widget>)?/gi,
      (_match, double: string | undefined, single: string | undefined) =>
        `\n\n{{widget:${double ?? single ?? ''}}}\n\n`
    );

    const lines = normalized.split('\n');
    let currentMarkdown: string[] = [];
    let sectionCount = 0;
    let inCodeBlock = false;

    const flushMarkdown = () => {
      if (currentMarkdown.length > 0) {
        result.push({ type: 'markdown', content: currentMarkdown.join('\n') });
        currentMarkdown = [];
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Track code blocks to avoid processing widgets inside them
      if (line.startsWith('```')) {
        inCodeBlock = !inCodeBlock;
        currentMarkdown.push(line);
        continue;
      }

      if (inCodeBlock) {
        currentMarkdown.push(line);
        continue;
      }

      // Handle widget syntax
      const widgetMatch = line.match(/^\{\{widget:([^}]+)\}\}$/);
      if (widgetMatch) {
        flushMarkdown();
        const widgetId = widgetMatch[1];
        const widget = widgets.find((w) => w.id === widgetId);
        // Report a dangling marker instead of dropping it in silence: with the
        // widget element gone, an unresolved id would otherwise print literally.
        if (widget) {
          result.push({ type: 'widget', widget });
        } else if (widgetId) {
          result.push({ type: 'widget-missing', widgetId });
        }
        continue;
      }

      // Track sections and inject AI prompts
      if (line.startsWith('## ')) {
        currentMarkdown.push(line);
        sectionCount++;

        // Inject AI prompt after every 2nd section
        if (showAITutor && sectionCount > 0 && sectionCount % 2 === 0) {
          const title = line.replace(/^## /, '');
          flushMarkdown();
          result.push({ type: 'ai-prompt', sectionTitle: title });
        }
        continue;
      }

      currentMarkdown.push(line);
    }

    flushMarkdown();
    return result;
  }, [markdown, widgets, showAITutor]);

  return (
    <div className={`prose prose-slate dark:prose-invert max-w-none ${className}`}>
      {segments.map((segment, index) => {
        if (segment.type === 'markdown') {
          return (
            <ReactMarkdown
              key={index}
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={components}
            >
              {segment.content}
            </ReactMarkdown>
          );
        }

        if (segment.type === 'widget-missing') {
          return (
            <div
              key={index}
              className="my-5 rounded-lg border border-dashed border-destructive/40 bg-destructive/5 p-4 text-center text-sm text-muted-foreground"
              role="note"
            >
              A widget (<code className="text-xs bg-muted px-1.5 py-0.5 rounded">{segment.widgetId}</code>)
              was referenced here but is missing from this lesson.
            </div>
          );
        }

        if (segment.type === 'widget') {
          const RegisteredComponent = widgetRegistry.resolve(segment.widget);
          if (RegisteredComponent) {
            // Pass onExplainThisDiagram to context-diagram widgets, and give each
            // sandbox its widget id so localStorage persistence is scoped per widget
            // (without it storageKey is null and the feature is silently disabled).
            const extraProps: Record<string, unknown> =
              segment.widget.type === 'context-diagram' && onExplainThisDiagram
                ? { onExplainThisDiagram }
                : {};
            if (segment.widget.type === 'sandbox') {
              extraProps.widgetId = segment.widget.id;
            }
            // Scope widget-activity signals to the owning lesson for the three
            // executable widget types. Without a lessonId (generated courses) the
            // widgets simply do not record — the rubric only exists on authored ones.
            if (
              lessonId &&
              (segment.widget.type === 'sandbox' ||
                segment.widget.type === 'mutator' ||
                segment.widget.type === 'trade-off')
            ) {
              extraProps.lessonId = lessonId;
              extraProps.widgetId = segment.widget.id;
            }
            return (
              // Key by widget id, NOT segment index. Lesson and CustomCourse do not
              // remount on navigation, so an index key lets React reuse the previous
              // lesson's widget instance at the same position — leaking its stale
              // state (e.g. the last sandbox's input) into the new lesson.
              <div key={segment.widget.id} className="my-5">
                {/* A single broken widget must not take the lesson — and with it
                    the learner's whole page — down. */}
                <ErrorBoundary
                  resetKey={segment.widget.id}
                  subject={`the ${segment.widget.type} widget`}
                  title="This interactive widget crashed"
                >
                  {/* Mutator and ContextDiagram are lazy in registry.ts, so the
                      boundary has to live here rather than higher up — a lesson
                      with no widgets should never wait on Monaco. */}
                  <Suspense fallback={<WidgetLoadingPlaceholder type={segment.widget.type} />}>
                    <RegisteredComponent {...segment.widget.props} {...extraProps} />
                  </Suspense>
                </ErrorBoundary>
              </div>
            );
          }
          return (
            <div
              key={index}
              className="my-5 rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground"
            >
              <Sparkles className="size-4 mx-auto mb-1" />
              Unknown widget type:{' '}
              <code className="text-xs bg-muted px-1.5 py-0.5 rounded">
                {segment.widget.type}
              </code>
            </div>
          );
        }

        if (segment.type === 'ai-prompt') {
          return (
            <div
              key={index}
              className="my-4 flex items-center gap-2 text-xs text-muted-foreground bg-muted/30 border border-border/50 rounded-lg px-3 py-2"
            >
              <Sparkles className="size-3.5 text-primary shrink-0" />
              <span className="flex-1">
                Have questions about this section? Use the AI Tutor to get help.
              </span>
              <button
                onClick={() => onAskAI?.(segment.sectionTitle)}
                className="text-primary hover:text-primary/80 font-medium whitespace-nowrap"
              >
                Ask AI
              </button>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
