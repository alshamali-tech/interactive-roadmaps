/**
 * Head-management hook tests, focused on the JSON-LD script node: that exactly one
 * is managed, that it tracks the content, and that a page re-rendering with an
 * equal-but-new object literal does not keep rewriting it.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, within } from '@testing-library/react';
import { usePageMeta } from './usePageMeta';

function MetaProbe({ title, withJsonLd = true }: { title: string; withJsonLd?: boolean }) {
  usePageMeta({
    title,
    description: `${title} description`,
    // Built inline on purpose — that is how the pages call this hook, and object
    // identity is what used to make the effect re-run on every render.
    jsonLd: withJsonLd ? { '@context': 'https://schema.org', '@type': 'Course', name: title } : undefined,
  });
  return <p>{title}</p>;
}

function ldNode(): HTMLScriptElement | null {
  return document.getElementById('page-json-ld') as HTMLScriptElement | null;
}

afterEach(() => {
  ldNode()?.remove();
  // The announcer is appended to document.body by the hook, not to RTL's container,
  // so cleanup() leaves it behind for the next test.
  document.getElementById('route-announcer')?.remove();
});

describe('usePageMeta', () => {
  it('writes one JSON-LD script with the serialized schema', () => {
    const { container } = render(<MetaProbe title="Indexes in Postgres" />);
    // Scoped: the hook also mirrors the title into the #route-announcer live region,
    // so an unscoped query matches both.
    expect(within(container).getByText('Indexes in Postgres')).toBeInTheDocument();
    expect(document.getElementById('route-announcer')?.textContent).toBe('Indexes in Postgres');
    const nodes = document.querySelectorAll('#page-json-ld');
    expect(nodes).toHaveLength(1);
    expect(JSON.parse(ldNode()!.textContent ?? '{}')).toMatchObject({
      '@type': 'Course',
      name: 'Indexes in Postgres',
    });
  });

  it('leaves the script alone when a re-render passes an equal object literal', () => {
    const { rerender } = render(<MetaProbe title="Indexes in Postgres" />);
    ldNode()!.textContent = 'SENTINEL';

    rerender(<MetaProbe title="Indexes in Postgres" />);
    expect(ldNode()!.textContent).toBe('SENTINEL');
  });

  it('updates the script when the schema content actually changes', () => {
    const { rerender } = render(<MetaProbe title="Indexes in Postgres" />);
    rerender(<MetaProbe title="Vacuums in Postgres" />);
    expect(JSON.parse(ldNode()!.textContent ?? '{}')).toMatchObject({
      name: 'Vacuums in Postgres',
    });
  });

  it('removes the script when a render stops supplying structured data', () => {
    const { rerender } = render(<MetaProbe title="Indexes in Postgres" />);
    rerender(<MetaProbe title="Indexes in Postgres" withJsonLd={false} />);
    expect(ldNode()).toBeNull();
  });
});
