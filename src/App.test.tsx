/**
 * Route wiring tests.
 *
 * Every page except Home is lazy, so a wrong export name or a missing <Route> fails
 * only at navigation time — which is exactly how /study could exist and still be
 * unreachable. These render the real shell at each path.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { useStudyStore } from '@/engine/studyStore';

// Every page but Home is a dynamic import, and resolving a page plus its dependency
// graph exceeds RTL's 1s default once the whole suite is running in parallel.
const settle = { timeout: 8000 };

beforeEach(() => {
  localStorage.clear();
  useStudyStore.setState({ sessions: [], activeSessionId: null });
});

describe('routes', () => {
  it('serves the landing page at /', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Learning Tracks')).toBeInTheDocument(), settle);
  });

  it('serves Prof. Stack at /study through the app shell', async () => {
    render(
      <MemoryRouter initialEntries={['/study']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(
      () =>
        expect(
          screen.getByRole('heading', { name: /Study with Prof. Stack/i })
        ).toBeInTheDocument(),
      settle
    );
    // The shell must survive the lazy chunk resolving inside it.
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
  });

  it('serves the generator and the course library', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/generate']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(
      () =>
        expect(
          screen.getByRole('heading', { name: /Generate Interactive Course/i })
        ).toBeInTheDocument(),
      settle
    );
    unmount();

    render(
      <MemoryRouter initialEntries={['/my-courses']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(
      () =>
        expect(screen.getByRole('heading', { name: /My Custom Courses/i })).toBeInTheDocument(),
      settle
    );
  });

  it('redirects an unknown path home instead of rendering a blank shell', async () => {
    render(
      <MemoryRouter initialEntries={['/nope']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Learning Tracks')).toBeInTheDocument(), settle);
  });
});
