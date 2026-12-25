/**
 * Navigation reachability tests.
 *
 * Prof. Stack shipped with an engine, a store and a panel, and still could not be
 * found: its only entry was a bar inside a floating chat on one route. These assert
 * the shell actually links to every section, from both the header and the drawer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { NAV_ITEMS } from './navItems';
import { useSidebarStore } from './sidebarStore';
import { useSettingsStore } from '@/engine/settings';

vi.mock('@/engine/settings', () => ({
  useSettingsStore: vi.fn(),
}));

/**
 * The header mounts SettingsModal unconditionally (it renders null while closed), so
 * the mock must carry the whole shape the dialog reads, not just isAIConnected.
 */
function mockConnected(isConnected: boolean): void {
  const state = {
    isAIConnected: isConnected,
    aiSettings: {
      provider: isConnected ? 'ollama' : 'none',
      apiKey: '',
      baseUrl: 'http://localhost:11434/v1',
      model: isConnected ? 'llama3.2' : '',
      generationMode: 'focused',
      modelTierOverride: 'auto',
      useStagedGeneration: false,
    },
    updateSettings: vi.fn(),
  };
  vi.mocked(useSettingsStore).mockImplementation(
    ((selector: (s: typeof state) => unknown) => (selector ? selector(state) : state)) as never
  );
}

beforeEach(() => {
  localStorage.clear();
  mockConnected(true);
});

afterEach(() => {
  // A leaked open=true makes desktop-layout assertions elsewhere depend on file order.
  useSidebarStore.setState({ open: false, desktopCollapsed: false, expandedModules: {} });
});

describe('section navigation', () => {
  it('links every section from the header', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Header />
      </MemoryRouter>
    );

    const nav = screen.getByRole('navigation', { name: 'Sections' });
    for (const { to, label } of NAV_ITEMS) {
      expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('href', to);
    }
  });

  it('links the same sections from the drawer, which is all a phone gets', () => {
    // The setup file's matchMedia mock reports a phone. Opening the drawer *after*
    // mount mirrors the header menu button: mounting with it already open trips the
    // "close on navigate" effect and leaves an aria-hidden subtree.
    useSidebarStore.setState({ open: false });
    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>
    );

    act(() => useSidebarStore.setState({ open: true }));

    const nav = screen.getByRole('navigation', { name: 'Sections' });
    for (const { label } of NAV_ITEMS) {
      expect(within(nav).getByRole('link', { name: label })).toBeInTheDocument();
    }
  });

  it('invites a disconnected learner to connect instead of offering an account', () => {
    mockConnected(false);
    render(
      <MemoryRouter initialEntries={['/']}>
        <Header />
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Connect AI' })).toBeInTheDocument();
    // There is no auth in a zero-backend app, so a Sign In control was a dead end.
    expect(screen.queryByRole('button', { name: /sign in/i })).not.toBeInTheDocument();
  });
});

/**
 * The drawer is the entire navigation on a phone. It had a backdrop and was inert
 * when closed, but while open it did not trap focus, had no Escape, and let the page
 * behind scroll under the finger.
 */
describe('mobile drawer', () => {
  function renderDrawer() {
    useSidebarStore.setState({ open: false });
    const utils = render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>
    );
    act(() => useSidebarStore.setState({ open: true }));
    return utils;
  }

  it('is a modal dialog while open, and inert once closed', () => {
    renderDrawer();
    const dialog = screen.getByRole('dialog', { name: /Navigation and lessons/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    act(() => useSidebarStore.setState({ open: false }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes on Escape', () => {
    renderDrawer();
    expect(useSidebarStore.getState().open).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(useSidebarStore.getState().open).toBe(false);
  });

  it('locks the page behind it and restores scrolling on close', () => {
    document.body.style.overflow = 'auto';
    renderDrawer();
    expect(document.body.style.overflow).toBe('hidden');

    act(() => useSidebarStore.setState({ open: false }));
    expect(document.body.style.overflow).toBe('auto');
  });

  it('moves focus into the drawer when it opens', () => {
    renderDrawer();
    const dialog = screen.getByRole('dialog', { name: /Navigation and lessons/i });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});
