// _a11y-operable.mjs — the two WCAG 2.2 criteria axe cannot see.
//
// axe-core is strong on name/role/value and colour, and silent about geometry.
// Two Level-A/AA criteria are pure geometry, and they are the two that regress
// most often in a product that keeps adding controls:
//
//   SC 2.5.8 Target Size (Minimum) — a pointer target must be at least 24x24
//       CSS px, unless an exception applies: inline in a line of text, an
//       equivalent control of sufficient size elsewhere on the page,
//       block-level, or spacing clear of other targets.
//   SC 2.4.11 Focus Appearance — a keyboard-focused control must show a visible
//       indicator. A control you cannot see is a control you cannot use.
//
// Both are measured on the rendered page at the surface's real viewport,
// because a 24px promise means nothing at 390px if the component shrinks there.
const TARGET_MIN = 24;
const FOCUS_SAMPLE_LIMIT = Number(process.env.A11Y_FOCUS_SAMPLE ?? 60);

const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="combobox"]',
  '[role="searchbox"]',
  '[role="textbox"]',
].join(',');

/**
 * Measure pointer-target size and focus visibility for the controls that are
 * actually rendered. Returns counts plus a bounded set of samples — a gate that
 * dumps 400 rows is a gate nobody reads.
 *
 * Everything below runs inside the page, so the helper functions live inside the
 * evaluated function on purpose: a Node closure is not carried into the browser.
 */
export async function probeOperable(page) {
  // A keyboard press first, so :focus-visible resolves as it would for a
  // keyboard user rather than as it would for a pointer user.
  await page.keyboard.press('Tab').catch(() => {});
  const result = await page.evaluate(
    async ({ selector, minSize, sampleLimit }) => {
      const componentSelector = (el) => {
        const anchors = ['a', 'button', 'input', 'select', 'textarea', 'summary'];
        const containers = ['nav', 'form', 'main', 'section', 'header', 'footer'];
        const skipClass =
          /^(bg|text|border|ring|hover|focus|focus-within|sm|md|lg|xl|w-|h-|p-|m-|gap-|flex|grid|hidden|absolute|relative|fixed|sticky|top-|left-|right-|bottom-|z-|opacity-|transition|animate|cursor-|select-|pointer-|overflow|rounded|shadow)/;
        let node = el;
        let chosen = null;
        let depth = 0;
        while (node && node.nodeType === 1 && depth < 5) {
          const tag = node.tagName.toLowerCase();
          if (anchors.includes(tag) || containers.includes(tag)) {
            chosen = { tag, cls: '' };
            break;
          }
          const token = Array.from(node.classList ?? []).find(
            (t) => /^[a-z][a-z0-9_-]{3,}$/i.test(t) && !skipClass.test(t),
          );
          if (token) {
            chosen = { tag, cls: `.${token}` };
            break;
          }
          node = node.parentElement;
          depth += 1;
        }
        const head = chosen ? `${chosen.tag}${chosen.cls}` : 'element';
        const attrs = [];
        const label = el.getAttribute('aria-label');
        const text = (el.textContent ?? '').trim().slice(0, 32);
        if (label) attrs.push(`aria-label="${label.slice(0, 40)}"`);
        else if (text) attrs.push(`text="${text}"`);
        else if (el.getAttribute('name')) attrs.push(`name="${el.getAttribute('name')}"`);
        else if (el.getAttribute('href')) attrs.push(`href="${String(el.getAttribute('href')).slice(0, 40)}"`);
        else if (el.getAttribute('type')) attrs.push(`type="${el.getAttribute('type')}"`);
        const role = el.getAttribute('role');
        if (role) attrs.push(`role="${role}"`);
        return [head, ...attrs].join('');
      };

      const identity = (el) => `${componentSelector(el)}|${(el.textContent ?? '').trim().slice(0, 40)}`;

      const nodes = Array.from(document.querySelectorAll(selector));
      const items = [];
      for (const el of nodes) {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
        if (el.getAttribute('aria-hidden') === 'true') continue;
        if (el.disabled) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        items.push({ el, rect, selector: componentSelector(el), key: identity(el) });
      }

      const largestEquivalent = new Map();
      for (const item of items) {
        largestEquivalent.set(item.key, Math.max(largestEquivalent.get(item.key) ?? 0, item.rect.width, item.rect.height));
      }

      const proseAncestors = ['p', 'li', 'dd', 'td', 'blockquote', 'label', 'figcaption'];
      const stopAncestors = ['nav', 'main', 'section', 'form', 'ul', 'ol', 'table', 'body'];
      const isInline = (el) => {
        let node = el.parentElement;
        while (node && node.nodeType === 1) {
          const tag = node.tagName.toLowerCase();
          if (proseAncestors.includes(tag)) return true;
          if (stopAncestors.includes(tag)) return false;
          node = node.parentElement;
        }
        return false;
      };

      const isBlockLevel = (el, rect) =>
        getComputedStyle(el).display.includes('block') && rect.width >= 3 * minSize;

      // SC 2.5.8 spacing exception: a small target is acceptable when the 24x24
      // area around it is clear of every other target, because the pointer still
      // has unambiguous room to land.
      const spacingClear = (item) => {
        const x = item.rect.x + item.rect.width / 2 - minSize / 2;
        const y = item.rect.y + item.rect.height / 2 - minSize / 2;
        return !items.some(
          (other) =>
            other.el !== item.el &&
            x < other.rect.x + other.rect.width &&
            x + minSize > other.rect.x &&
            y < other.rect.y + other.rect.height &&
            y + minSize > other.rect.y,
        );
      };

      const targetSamples = [];
      const targetExempt = { equivalent: 0, inline: 0, block: 0, spacing: 0 };
      let targetBlocked = 0;
      const seen = new Set();
      for (const item of items) {
        if (item.rect.width >= minSize && item.rect.height >= minSize) continue;
        const dedupe = `${item.key}|${Math.round(item.rect.width)}x${Math.round(item.rect.height)}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);

        if ((largestEquivalent.get(item.key) ?? 0) >= minSize) {
          targetExempt.equivalent += 1;
          continue;
        }
        if (isInline(item.el)) {
          targetExempt.inline += 1;
          continue;
        }
        if (isBlockLevel(item.el, item.rect)) {
          targetExempt.block += 1;
          continue;
        }
        if (spacingClear(item)) {
          targetExempt.spacing += 1;
          continue;
        }
        targetBlocked += 1;
        if (targetSamples.length < 12) {
          targetSamples.push({
            selector: item.selector,
            size: `${Math.round(item.rect.width)}x${Math.round(item.rect.height)}`,
            rule: 'SC 2.5.8 target-size-minimum',
          });
        }
      }

      // Focus appearance: compare the style tokens a focus ring is drawn from,
      // before and during a keyboard focus. Identical tokens mean nothing is
      // drawn, which is what SC 2.4.11 forbids.
      const ringTokens = (el) => {
        const s = getComputedStyle(el);
        return [
          s.outlineStyle,
          s.outlineWidth,
          s.outlineColor,
          s.outlineOffset,
          s.boxShadow,
          s.borderTopWidth,
          s.borderTopColor,
          s.backgroundColor,
        ].join('|');
      };

      const focusSamples = [];
      let focusChecked = 0;
      let focusUnchecked = 0;
      let focusUnstyledCount = 0;
      const focusSeen = new Set();
      // Range-input thumbs draw their indicator on a pseudo-element
      // (::-webkit-slider-thumb) that getComputedStyle cannot resolve —
      // its painted background reads back as "none" whether the halo is
      // authored or not. Token equality is therefore meaningless for
      // them; they defer to a pixel comparison of the painted strip.
      const pixelCandidates = [];
      for (const item of items.slice(0, sampleLimit)) {
        const el = item.el;
        try {
          el.scrollIntoView({ block: 'nearest' });
          el.focus();
          if (!el.matches(':focus-visible')) {
            el.blur();
            focusUnchecked += 1;
            continue;
          }
          const during = ringTokens(el);
          el.blur();
          const before = ringTokens(el);
          focusChecked += 1;
          if (during === before) {
            if (el.tagName === 'INPUT' && el.getAttribute('type') === 'range') {
              const rect = el.getBoundingClientRect();
              const n = pixelCandidates.length;
              el.setAttribute('data-a11y-pxe', String(n));
              pixelCandidates.push({
                n,
                selector: item.selector,
                x: rect.x, y: rect.y, w: rect.width, h: rect.height,
              });
              continue;
            }
            focusUnstyledCount += 1;
            if (!focusSeen.has(item.selector) && focusSamples.length < 12) {
              focusSeen.add(item.selector);
              focusSamples.push({ selector: item.selector, rule: 'SC 2.4.11 focus-appearance' });
            }
          }
        } catch {
          focusUnchecked += 1;
        }
      }

      return {
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        counted: items.length,
        targetMin: minSize,
        targetBlocked,
        targetSamples,
        targetExempt,
        focusChecked,
        focusUnchecked,
        focusUnstyledCount,
        focusSamples,
        pixelCandidates,
      };
    },
    { selector: INTERACTIVE_SELECTOR, minSize: TARGET_MIN, sampleLimit: FOCUS_SAMPLE_LIMIT },
  );

  // Pixel verification for the range thumbs deferred above: a painted
  // change under keyboard focus is the indicator, regardless of which
  // element or pseudo-element draws it. Diff is byte-level — reduced
  // motion is pinned on the context, so a non-indicator run produces an
  // identical frame.
  const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
  for (const cand of result.pixelCandidates) {
    try {
      // Focus first so scrollIntoView settles before either capture —
      // both screenshots then share one scroll position and the only
      // difference between them is what focus painted. The clip is read
      // fresh here: the element's earlier rect is stale once the loop
      // above scrolled other targets into view.
      const placed = await page.evaluate((n) => {
        const el = document.querySelector(`[data-a11y-pxe="${n}"]`);
        if (!el) return null;
        el.scrollIntoView({ block: 'nearest' });
        el.focus();
        const ok = el.matches(':focus-visible');
        if (!ok) {
          el.blur();
          return null;
        }
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }, cand.n);
      if (!placed) {
        result.focusUnchecked += 1;
        continue;
      }
      const clip = {
        x: Math.max(0, Math.floor(placed.x - 4)),
        y: Math.max(0, Math.floor(placed.y - 4)),
        width: Math.ceil(placed.w + 8),
        height: Math.ceil(placed.h + 8),
      };
      clip.width = Math.min(clip.width, viewport.width - clip.x);
      clip.height = Math.min(clip.height, viewport.height - clip.y);
      if (clip.width < 4 || clip.height < 4) {
        result.focusUnchecked += 1;
        continue;
      }
      const focused = await page.screenshot({ clip });
      await page.evaluate((n) => {
        document.querySelector(`[data-a11y-pxe="${n}"]`)?.blur();
      }, cand.n);
      const unfocused = await page.screenshot({ clip });
      if (focused.equals(unfocused)) {
        result.focusUnstyledCount += 1;
        if (result.focusSamples.length < 12) {
          result.focusSamples.push({ selector: cand.selector, rule: 'SC 2.4.11 focus-appearance' });
        }
      }
    } catch {
      result.focusUnchecked += 1;
    }
  }
  return result;
}

export const OPERABLE_RULES = {
  targetSize: 'WCAG 2.2 SC 2.5.8 Target Size (Minimum) — 24x24 CSS px',
  focusAppearance: 'WCAG 2.2 SC 2.4.11 Focus Appearance — visible indicator on keyboard focus',
};
