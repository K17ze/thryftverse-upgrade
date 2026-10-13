'use client';

import { useCallback, useRef } from 'react';

interface FocusedContent {
  element: HTMLElement;
  href: string;
  buttonLabel: string | null;
  inWall: boolean;
  sectionLabel: string | null;
}

const buttonLabel = (element: HTMLElement) =>
  element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '';

/** A resolved editorial section can move a tile to another wall parent.
 * Preserve that exact content control across the resulting DOM remount;
 * focus intentionally moved elsewhere always wins. */
export function useDiscoveryFocus() {
  const cleanup = useRef<(() => void) | null>(null);
  return useCallback((root: HTMLDivElement | null) => {
    cleanup.current?.();
    cleanup.current = null;
    if (!root) return;
    let focused: FocusedContent | null = null;
    let frame: number | null = null;

    const onFocus = (event: FocusEvent) => {
      const element = event.target;
      if (!(element instanceof HTMLElement) || !root.contains(element)) {
        focused = null;
        return;
      }
      const owner = element.closest('[role="listitem"], li');
      const link = element instanceof HTMLAnchorElement ? element :
        owner?.querySelector<HTMLAnchorElement>('article > a[href]') ??
        owner?.querySelector<HTMLAnchorElement>('a[href]');
      const href = link?.getAttribute('href');
      focused = href && (element instanceof HTMLAnchorElement || element instanceof HTMLButtonElement)
        ? {
          element, href, buttonLabel: element instanceof HTMLButtonElement ? buttonLabel(element) : null,
          inWall: element.closest('[data-discovery-wall]') != null,
          sectionLabel: element.closest('section')?.getAttribute('aria-label') ?? null,
        }
        : null;
    };
    const onBlur = (event: FocusEvent) => {
      const saved = focused;
      if (event.target !== saved?.element) return;
      // Chrome may blur just before React detaches a focused node. Decide
      // after the commit; a deliberate blur leaves the original node intact.
      queueMicrotask(() => {
        if (focused === saved && saved.element.isConnected && document.activeElement === document.body) focused = null;
      });
    };
    const observer = new MutationObserver(() => {
      if (!focused || focused.element.isConnected || frame != null) return;
      const saved = focused;
      frame = requestAnimationFrame(() => {
        frame = null;
        if (focused !== saved || document.activeElement !== document.body) return;
        const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))
          .filter(link => link.getAttribute('href') === saved.href &&
            (link.closest('[data-discovery-wall]') != null) === saved.inWall &&
            (link.closest('section')?.getAttribute('aria-label') ?? null) === saved.sectionLabel);
        let target: HTMLElement | undefined;
        // A focused toggle may have changed state before the remount.
        const currentLabel = saved.buttonLabel == null ? null : buttonLabel(saved.element);
        if (currentLabel == null) target = links[0];
        else for (const link of links) {
          const owner = link.closest('[role="listitem"], li');
          target = Array.from(owner?.querySelectorAll<HTMLButtonElement>('button') ?? [])
            .find(button => !button.disabled && buttonLabel(button) === currentLabel);
          if (target) break;
        }
        if (target && target.tabIndex >= 0 && !target.closest('[hidden], [aria-hidden="true"]')) {
          target.focus({ preventScroll: true });
          const rect = target.getBoundingClientRect();
          const viewport = getComputedStyle(document.documentElement);
          const top = Number.parseFloat(viewport.scrollPaddingTop) || 0;
          const bottom = innerHeight - (Number.parseFloat(viewport.scrollPaddingBottom) || 0);
          if (rect.top < top || rect.bottom > bottom) {
            target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
          }
        }
      });
    });
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onBlur);
    observer.observe(root, { childList: true, subtree: true });
    cleanup.current = () => {
      observer.disconnect();
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onBlur);
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, []);
}
