/**
 * Live-preview widget behaviour.
 *
 * jsdom renders the iframe element but does not execute its srcdoc, so these tests
 * pin the contract the component owns: the containment attributes, and that
 * editing never re-executes code (Run is explicit).
 */
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HtmlPreview } from './HtmlPreview';

const base = {
  title: 'Demo',
  html: '<h1 id="t">Hello</h1>',
  css: 'h1 { color: red; }',
  js: 'document.getElementById("t").textContent = "Ran";',
};

function frame(): HTMLIFrameElement {
  return screen.getByTitle('Preview: Demo') as HTMLIFrameElement;
}

describe('HtmlPreview', () => {
  it('renders the authored source immediately, in a frame that cannot reach this origin', () => {
    render(<HtmlPreview {...base} />);
    const f = frame();
    expect(f.getAttribute('sandbox')).toBe('allow-scripts');
    expect(f.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(f.getAttribute('srcdoc')).toContain('<h1 id="t">Hello</h1>');
    expect(f.getAttribute('srcdoc')).toContain("default-src 'none'");
    expect(f.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('does NOT re-execute while the learner types — only Run applies the edit', () => {
    render(<HtmlPreview {...base} />);
    const before = frame().getAttribute('srcdoc');
    fireEvent.change(screen.getByLabelText('HTML source'), {
      target: { value: '<h1 id="t">Edited</h1>' },
    });
    expect(frame().getAttribute('srcdoc')).toBe(before);

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(frame().getAttribute('srcdoc')).toContain('Edited');
  });

  it('switches panes without losing the other drafts', () => {
    render(<HtmlPreview {...base} />);
    fireEvent.click(screen.getByRole('tab', { name: /CSS/ }));
    const cssPane = screen.getByLabelText('CSS source') as HTMLTextAreaElement;
    expect(cssPane.value).toBe('h1 { color: red; }');
    fireEvent.change(cssPane, { target: { value: 'h1 { color: blue; }' } });

    fireEvent.click(screen.getByRole('tab', { name: /JS/ }));
    expect((screen.getByLabelText('JS source') as HTMLTextAreaElement).value).toContain('Ran');

    fireEvent.click(screen.getByRole('tab', { name: /HTML/ }));
    expect((screen.getByLabelText('HTML source') as HTMLTextAreaElement).value).toContain('Hello');

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(frame().getAttribute('srcdoc')).toContain('color: blue');
  });

  it('Reset restores the authored source and is disabled while untouched', () => {
    render(<HtmlPreview {...base} />);
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('HTML source'), { target: { value: '<p>changed</p>' } });
    const reset = screen.getByRole('button', { name: 'Reset' });
    expect(reset).toBeEnabled();
    fireEvent.click(reset);
    expect((screen.getByLabelText('HTML source') as HTMLTextAreaElement).value).toBe(base.html);
    expect(frame().getAttribute('srcdoc')).toContain('<h1 id="t">Hello</h1>');
  });

  it('Stop unmounts the frame (the escape hatch for an endless loop) and Run brings it back', () => {
    render(<HtmlPreview {...base} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.queryByTitle('Preview: Demo')).not.toBeInTheDocument();
    expect(screen.getByText(/Preview stopped/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(frame()).toBeInTheDocument();
  });

  it('works with only HTML authored (CSS/JS panes start empty)', () => {
    render(<HtmlPreview html="<p>only html</p>" />);
    expect(screen.getByTitle('HTML preview result').getAttribute('srcdoc')).toContain('only html');
    fireEvent.click(screen.getByRole('tab', { name: /CSS/ }));
    expect((screen.getByLabelText('CSS source') as HTMLTextAreaElement).value).toBe('');
  });

  it('states the isolation in the UI so the learner is not guessing', () => {
    render(<HtmlPreview {...base} brief="Change the heading and press Run." />);
    expect(screen.getByText('Change the heading and press Run.')).toBeInTheDocument();
    expect(screen.getByText(/cannot read this page/i)).toBeInTheDocument();
    expect(screen.getByText('sandboxed')).toBeInTheDocument();
  });
});