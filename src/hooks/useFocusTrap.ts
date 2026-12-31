import { useEffect, type RefObject } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * P4 — keeps keyboard focus inside a modal while it is open.
 *
 * `role="dialog"` + `aria-modal` tell assistive tech the background is inert, but
 * without this the Tab key still walks the page behind the overlay, which is worse
 * than not marking it modal at all. Focus is restored to whatever opened the dialog.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean
): void {
  useEffect(() => {
    if (!active) return;

    const container = containerRef.current;
    if (!container) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    // Move focus in immediately: a dialog that opens without focus leaves the
    // keyboard user exactly where they were, with no visible change.
    // preventScroll is essential: the mobile drawer is mid-slide (still partly
    // off-screen) when this runs, and a plain focus() makes the browser scroll the
    // window to reveal the focused element — which jumped the page to the top every
    // time the navigation drawer opened. The dialog is fixed-position; focusing it
    // must never move the page behind it.
    const initial =
      container.querySelector<HTMLElement>('[data-autofocus]') ??
      container.querySelector<HTMLElement>(FOCUSABLE);
    initial?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;

      const focusable = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.offsetParent !== null || element === document.activeElement
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeElement = document.activeElement as HTMLElement | null;

      const inside = activeElement ? container.contains(activeElement) : false;

      if (event.shiftKey) {
        if (!inside || activeElement === first) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!inside || activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    // Anything that steals focus outside the dialog (a background element clicked
    // through a transparent overlay) is pulled back.
    const handleFocusIn = (event: FocusEvent) => {
      if (!container.contains(event.target as Node)) {
        const first = container.querySelector<HTMLElement>(FOCUSABLE);
        first?.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn);
      // Restore focus without scrolling: returning to the trigger (e.g. the header
      // menu button) must not yank the page to the top when the dialog closes.
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [active, containerRef]);
}
