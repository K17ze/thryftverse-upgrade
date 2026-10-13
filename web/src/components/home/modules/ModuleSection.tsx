'use client';

/**
 * ModuleSection — shared chrome for home-feed module bands.
 * Flat canvas grammar: hairline top separator, section title left,
 * optional quiet right-aligned link. No card wrappers, no decoration.
 *
 * Module fatigue (Pinterest Module Relevance parity): a band that passes
 * `moduleId` gains a quiet dismiss affordance and self-suppresses when
 * the user either dismissed it or scrolled it into view repeatedly
 * without ever engaging — the counts live in useFeedPrefs, persisted on
 * this device. An impression only registers once the band intersects the
 * viewport; suppression is hydration-gated so SSR never collapses a band
 * the client is about to hide.
 */

import { useCallback, useId, useRef } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useToast } from '@/components/ui/Toast';
import { useHydrated } from '@/lib/store/useStore';
import { moduleSuppressed, useFeedPrefs } from '@/lib/feedPrefs';

interface ModuleFatigue {
  /** Attach to the module's root element — counts the in-view impression. */
  sectionRef: (el: HTMLElement | null) => void;
  /** True once hydrated AND dismissed/fatigued — render nothing. */
  suppressed: boolean;
  /** Explicit dismiss — writes the pref and offers Undo via toast. */
  dismiss: (label: string) => void;
  /** Real engagement with module content — keeps the band alive. */
  noteEngagement: () => void;
}

/**
 * The shared module-fatigue channel. `undefined` opts the band out
 * entirely (shared chrome consumers outside the home feed unchanged).
 */
export function useModuleFatigue(moduleId: string | undefined): ModuleFatigue {
  const { show } = useToast();
  const hydrated = useHydrated();
  const dismissedModuleIds = useFeedPrefs((s) => s.dismissedModuleIds);
  const moduleImpressions = useFeedPrefs((s) => s.moduleImpressions);
  const moduleEngagements = useFeedPrefs((s) => s.moduleEngagements);
  const dismissModule = useFeedPrefs((s) => s.dismissModule);
  const undismissModule = useFeedPrefs((s) => s.undismissModule);
  const noteModuleImpression = useFeedPrefs((s) => s.noteModuleImpression);
  const noteModuleEngagement = useFeedPrefs((s) => s.noteModuleEngagement);

  const suppressed =
    moduleId != null &&
    hydrated &&
    moduleSuppressed(
      { dismissedModuleIds, moduleImpressions, moduleEngagements },
      moduleId,
    );

  // The impression fires once per mount, and only when the band actually
  // reaches the viewport — a module the user never scrolled to is not a
  // view. No observer (very old engine) counts on mount as the fallback.
  const counted = useRef(false);
  const sectionElement = useRef<HTMLElement | null>(null);
  const observer = useRef<IntersectionObserver | null>(null);
  const sectionRef = useCallback(
    (el: HTMLElement | null) => {
      sectionElement.current = el;
      observer.current?.disconnect();
      observer.current = null;
      if (!el || moduleId == null || counted.current) return;
      const count = () => {
        if (counted.current) return;
        counted.current = true;
        noteModuleImpression(moduleId);
      };
      if (typeof IntersectionObserver === 'undefined') {
        count();
        return;
      }
      observer.current = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          count();
          observer.current?.disconnect();
          observer.current = null;
        }
      });
      observer.current.observe(el);
    },
    [moduleId, noteModuleImpression],
  );

  const dismiss = useCallback(
    (label: string) => {
      if (moduleId == null) return;
      const active = document.activeElement;
      const restoreFocus = active instanceof HTMLElement && active.hasAttribute('data-module-dismiss');
      const section = restoreFocus ? active.closest('section') : null;
      const contentLinks = section
        ? Array.from(document.querySelectorAll<HTMLAnchorElement>('main a[href]'))
          .filter(link => !section.contains(link) && link.tabIndex >= 0 &&
            !link.closest('[hidden], [aria-hidden="true"]'))
        : [];
      // Editorial and catalogue destinations are valid continuations too.
      // At the feed tail, return to the preceding content instead of body.
      const nextLink = section
        ? contentLinks.find(link => Boolean(section.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING)) ??
          contentLinks.at(-1)
        : null;
      const nextHref = nextLink?.getAttribute('href');
      const focusY = section?.getBoundingClientRect().top ?? 0;
      dismissModule(moduleId);
      show(`Hidden \u2014 ${label} won\u2019t show again`, 'info', {
        label: 'Undo',
        onPress: () => {
          const undoControl = document.activeElement;
          undismissModule(moduleId);
          if (undoControl instanceof HTMLButtonElement) requestAnimationFrame(() => {
            if (document.activeElement !== document.body && document.activeElement !== undoControl) return;
            sectionElement.current?.querySelector<HTMLButtonElement>('[data-module-dismiss]')?.focus();
          });
        },
      });
      if (restoreFocus && nextHref) requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const candidates = Array.from(document.querySelectorAll<HTMLAnchorElement>('main a[href]'))
          .filter(link => link.getAttribute('href') === nextHref);
        const target = nextLink?.isConnected ? nextLink : candidates.sort((a, b) =>
          Math.abs(a.getBoundingClientRect().top - focusY) - Math.abs(b.getBoundingClientRect().top - focusY),
        )[0];
        target?.focus();
      });
    },
    [moduleId, dismissModule, undismissModule, show],
  );

  const noteEngagement = useCallback(() => {
    if (moduleId != null) noteModuleEngagement(moduleId);
  }, [moduleId, noteModuleEngagement]);

  return { sectionRef, suppressed, dismiss, noteEngagement };
}

export interface ModuleCompositionProps {
  /** Dormant pagination slots retain identity without fetching or rendering. */
  enabled?: boolean;
  /** Composition consumes the owner's actual presence, including absence. */
  renderSection?: (section: React.ReactNode | null) => React.ReactNode;
}

interface ModuleSectionProps extends ModuleCompositionProps {
  title: string;
  href?: string;
  linkLabel?: string;
  /** Quiet text-button affordance (e.g. "Clear") — used when there's no
   *  destination to link to. Same chrome weight as the link variant. */
  action?: { label: string; onClick: () => void };
  /** Hairline separator above the band — off for the first module. */
  bordered?: boolean;
  /** Stable feed-module id — opts the band into dismiss + fatigue. */
  moduleId?: string;
  available?: boolean;
  children: React.ReactNode;
}

export function ModuleSection({
  title,
  href,
  linkLabel = 'See all',
  action,
  bordered = true,
  moduleId,
  available = true,
  renderSection,
  children,
}: ModuleSectionProps) {
  const fatigue = useModuleFatigue(moduleId);
  const titleId = useId();

  const section = !available || fatigue.suppressed ? null : (
    <section
      ref={fatigue.sectionRef}
      aria-labelledby={titleId}
      className={`group/module ${bordered ? 'border-t border-border-subtle' : ''} py-5 sm:py-6`}
      onClickCapture={(e) => {
        // Content engagement keeps the band alive — any real activation
        // (link, button) counts. The dismiss control itself is excluded;
        // hiding a band is not engagement with it.
        const target = e.target as HTMLElement;
        if (target.closest('[data-module-dismiss]')) return;
        if (target.closest('a[href],button')) fatigue.noteEngagement();
      }}
    >
      <header className="mb-3 flex items-baseline">
        {/* Module headers sit in the display register (text-section-title, semibold) —
            the merchandising counterpart to SectionHeader's quiet
            section-title label used on utility screens. The "See all"
            affordance intentionally mirrors SectionHeader's chrome. */}
        <div className="flex min-w-0 flex-1 items-baseline justify-between gap-4 px-4 sm:px-6">
          <h2 id={titleId} className="text-section-title font-semibold text-text-primary">
            {title}
          </h2>
          {href ? (
            <Link
              href={href}
              className="pressable -my-2 inline-flex shrink-0 items-center gap-0.5 py-2 text-body font-medium text-text-secondary hover:text-text-primary"
            >
              {linkLabel}
              <Icon name="forward" size={16} />
            </Link>
          ) : null}
        </div>
        {action || moduleId ? (
          <div className="flex shrink-0 items-center gap-0.5 pr-4 sm:pr-6">
            {action ? (
              <button
                type="button"
                onClick={action.onClick}
                className="pressable shrink-0 text-body font-medium text-text-secondary hover:text-text-primary"
              >
                {action.label}
              </button>
            ) : null}
            {moduleId ? (
              // Dismiss — transparent 44px target, 15px glyph, no chrome.
              // -my-2 keeps the baseline row at text height; -mr-2 aligns
              // the glyph edge with the content gutter. On hover-capable
              // pointers the control reveals only while the band is
              // hovered or focused-within (the Rail chevron grammar —
              // a rest-state ✕ on every section header is chrome noise);
              // touch keeps it visible since there's no hover to gate on.
              <IconButton
                quiet
                name="close"
                size={16}
                data-module-dismiss
                onClick={() => fatigue.dismiss(title)}
                aria-label={`Hide ${title}`}
                className="-my-2 -mr-2 opacity-0 transition-opacity group-hover/module:opacity-100 group-focus-within/module:opacity-100 [@media(hover:none)]:opacity-100"
              />
            ) : null}
          </div>
        ) : null}
      </header>
      {children}
    </section>
  );
  return renderSection ? renderSection(section) : section;
}
