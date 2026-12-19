import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import Link from 'next/link';
import { IconButton } from '@/components/ui/IconButton';
import { blockDisabledLinkActivation } from '@/components/ui/disabledLinkActivation';

/**
 * Web IconButton disabled-link behavior — rendered contract.
 *
 * Wave 76 converted this lock from a source-string scan (toContain
 * against the component source, including one exact className template
 * literal) to rendered-behavior assertions: the node parity runner now
 * transforms TSX (vitest.config's oxc jsx automatic), so the component
 * renders through react-dom/server and the assertions read the OUTPUT
 * DOM. The old scan failed in both directions — it broke on cosmetic
 * restyling while the contract held, and it passed while the rendered
 * branch could rot (its title promised "without a destination" but no
 * assertion ever checked the href was gone; the rendered contract does).
 *
 * Coverage boundary, stated honestly:
 *   - the rendered a11y contract (role, aria-disabled, tab order,
 *     destination, accessible name, dimming) — renderToStaticMarkup;
 *   - the activation-blocker wiring — the element tree the component's
 *     render function produces (static markup cannot serialize event
 *     handlers; forwardRef's `.render` is the slot React itself invokes);
 *   - the blocker function — unit-tested below;
 *   - real event dispatch end-to-end would need jsdom + a DOM renderer —
 *     evaluated and deliberately not added: the no-href render already
 *     removes the navigation path the blockers defend, and the blocker's
 *     cancel-and-stop semantics are pinned by the unit test.
 */

type ProducedElement = { type: unknown; props: Record<string, unknown> };

/** The element tree the component produces for these props — forwardRef
 *  keeps the component function on `.render`. */
const produce = (
  IconButton as unknown as {
    render: (props: Record<string, unknown>, ref: unknown) => ProducedElement;
  }
).render;

function classTokens(html: string): string[] {
  const match = html.match(/class="([^"]*)"/);
  return match ? match[1].split(/\s+/).filter(Boolean) : [];
}

describe('web IconButton disabled link behavior', () => {
  it('renders the disabled link inert: announced, out of the tab order, without a destination', () => {
    const html = renderToStaticMarkup(
      createElement(IconButton, {
        name: 'back',
        href: '/some/destination',
        disabled: true,
        'aria-label': 'Open destination',
      }),
    );

    // AT hears the link role in its disabled state.
    expect(html).toContain('role="link"');
    expect(html).toContain('aria-disabled="true"');
    // Out of the tab order.
    expect(html).toContain('tabindex="-1"');
    // The accessible name lives on the control itself.
    expect(html).toContain('aria-label="Open destination"');
    // "Without a destination" — no href rides on the disabled anchor.
    expect(html).not.toContain('href=');
    // The inert dimming renders; the unconditional pointer-events-none
    // hack does not (a `disabled:` variant is inert on an anchor — it is
    // never :disabled — so it cannot swallow the state announcement).
    const tokens = classTokens(html);
    expect(tokens).toContain('opacity-40');
    expect(tokens).not.toContain('pointer-events-none');
    // The glyph stays decoration — one label, on the control.
    expect(html).toContain('aria-hidden="true"');
  });

  it('wires every activation path to the blocker, replacing any caller handler', () => {
    const tree = produce(
      {
        name: 'back',
        href: '/x',
        disabled: true,
        'aria-label': 'Go',
        onClick: vi.fn(),
      },
      null,
    );

    expect(tree.type).toBe('a');
    for (const handler of [
      'onClick',
      'onClickCapture',
      'onAuxClick',
      'onAuxClickCapture',
      'onKeyDown',
      'onKeyDownCapture',
      'onKeyUp',
      'onKeyUpCapture',
    ]) {
      expect(tree.props[handler]).toBe(blockDisabledLinkActivation);
    }
    // The disabled anchor carries no destination.
    expect(tree.props).not.toHaveProperty('href');
  });

  it('an enabled link keeps its destination — the href removal is the disabled branch, not a lost prop', () => {
    // Rendering the anchor branch through markup would need Next's router
    // context; the produced tree carries the same fact: a real <Link>
    // holding the href.
    const tree = produce({ name: 'back', href: '/dest', 'aria-label': 'Go' }, null);

    expect(tree.type).toBe(Link);
    expect(tree.props.href).toBe('/dest');
  });

  it('the plain button branch keeps its type and passes the disabled attribute through', () => {
    const html = renderToStaticMarkup(
      createElement(IconButton, {
        name: 'close',
        'aria-label': 'Close',
        disabled: true,
      }),
    );

    expect(html).toContain('<button');
    expect(html).toContain('type="button"');
    expect(html).toContain('disabled=""');
    expect(html).not.toContain('role="link"');
  });

  it('cancels activation and prevents it bubbling into an enclosing control', () => {
    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    };

    blockDisabledLinkActivation(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
  });
});