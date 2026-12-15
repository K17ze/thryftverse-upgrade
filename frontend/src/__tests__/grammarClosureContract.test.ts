/**
 * grammarClosureContract.test.ts — locks the cross-cutting grammar closures
 * landed 2026-12-15 (the token/primitive-layer consistency pass).
 *
 * Each assertion here names a defect that existed and the closure that removed
 * it. These are contract locks, not counts: each one fails when a second
 * authority for the same grammar reappears (a re-hardcoded press default, a
 * transition preset drifting back to the legacy curve, a role table restating
 * a Stroke number, a dead FontSize rung returning).
 *
 * The token-source parity itself (tokens.json ↔ mirrors) is
 * `tokenSourceParity.test.ts` + `npm run tokens:check`; this file covers the
 * closures those gates cannot see — agreements BETWEEN two published tables.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PressScale, State, FontSize, Stroke, Radius } from '../theme/designTokens';
import { PressPresets } from '../hooks/usePremiumPressFeedback';
import { StrokeRoleValue } from '../theme/surfaceRadiusRules';
import { Motion } from '../theme/motionTokens';
import { CORE_TOKENS } from '../theme/coreTokens.generated';
import { TypographyV2 } from '../theme/typography.v2';

const src = (rel: string) =>
  readFileSync(join(__dirname, '..', rel), 'utf8');

describe('press grammar — one feedback, two properties', () => {
  it('every PressScale rung sits inside the published 0.97–0.985 band', () => {
    for (const [name, value] of Object.entries(PressScale)) {
      expect(value, `PressScale.${name}`).toBeGreaterThanOrEqual(0.97);
      expect(value, `PressScale.${name}`).toBeLessThanOrEqual(0.985);
    }
  });

  it('PressScale.standard is the Design.md interaction-physics.press-in rung (0.98)', () => {
    // Design.md `interaction-physics.press-in` publishes "scale 0.98 and/or
    // opacity 0.86". Before the closure the 0.98 existed only as an unlisted
    // literal in AnimatedPressable; the rung now names it.
    expect(PressScale.standard).toBe(0.98);
  });

  it('State.pressedOpacity is the published companion dim (0.86)', () => {
    expect(State.pressedOpacity).toBe(0.86);
  });

  it('AnimatedPressable defaults read the published tokens, not literals', () => {
    // The defaults ARE the grammar: a surface that passes neither prop presses
    // at the Design.md pair. Source-locked in the repo's established style
    // (accessibilityStateContract.test.ts) because the defaults live in the
    // component signature, where no render can observe them without mocking
    // the whole press pipeline. A re-hardcoded 0.98/0.65 default fails here.
    const pressable = src('components/AnimatedPressable.tsx');
    expect(pressable).toContain('scaleValue = PressScale.standard');
    expect(pressable).toContain('activeOpacity = State.pressedOpacity');
    expect(pressable).not.toContain('scaleValue = 0.98');
    expect(pressable).not.toContain('activeOpacity = 0.65');
  });

  it('AppIconButton presses at a named rung, not a literal', () => {
    const button = src('components/common/AppIconButton.tsx');
    expect(button).toContain('PressScale.tap');
    expect(button).not.toMatch(/with(?:Spring|Timing)\(0\.97/);
  });
});

describe('motion grammar — one curve per interaction', () => {
  it('transitions and mapping agree on the tab-switch curve', () => {
    // The defect: `Motion.mapping.tabSwitch` said 'standard' (the canonical
    // assignment) while `Motion.transitions.tabSwitch` said 'crisp' (the
    // legacy in-out curve) — two published answers for one interaction.
    expect(Motion.mapping.tabSwitch.easing).toBe('standard');
    expect(Motion.transitions.tabSwitch.easing).toBe(Motion.mapping.tabSwitch.easing);
  });

  it('the feed-segment switch carries the house state-change curve, not the legacy one', () => {
    expect(Motion.transitions.segmentSwitch.easing).toBe('standard');
  });

  it('the legacy crisp curve is no longer published by any transition preset', () => {
    for (const [name, preset] of Object.entries(Motion.transitions)) {
      expect((preset as { easing: string }).easing, `transitions.${name}.easing`)
        .not.toBe('crisp');
    }
  });

  it('the Pinterest anim_speed_* ladder exists in both the hand table and the compiled core', () => {
    // The generated core used to under-report the mobile ladder: five
    // reference rungs lived only in motionTokens.ts. Parity now covers them;
    // this locks their presence on both sides.
    const rungs = { animSuperfast: 150, animFastest: 200, animFast: 300, animBase: 500, animSlow: 800 } as const;
    for (const [name, ms] of Object.entries(rungs)) {
      expect((Motion.duration as Record<string, number>)[name], `Motion.duration.${name}`).toBe(ms);
      expect(
        (CORE_TOKENS.motion.duration as Record<string, number>)[name],
        `CORE_TOKENS.motion.duration.${name}`,
      ).toBe(ms);
    }
  });

  it('segmentSwitch and peek are compiled into the token source, not mobile-only', () => {
    expect(CORE_TOKENS.motion.transitions.segmentSwitch).toBeDefined();
    expect(CORE_TOKENS.motion.transitions.peek).toBeDefined();
    expect(Motion.transitions.segmentSwitch.duration).toBe(
      CORE_TOKENS.motion.transitions.segmentSwitch.duration,
    );
    expect(Motion.transitions.peek.duration).toBe(CORE_TOKENS.motion.transitions.peek.duration);
    expect(Motion.transitions.peek.scaleFrom).toBe(
      CORE_TOKENS.motion.transitions.peek.scaleFrom,
    );
  });
});

describe('stroke grammar — one ladder, one role table', () => {
  it('StrokeRoleValue reads the Stroke ladder instead of restating it', () => {
    expect(StrokeRoleValue.separator).toBe(Stroke.hairline);
    expect(StrokeRoleValue.fieldOutline).toBe(Stroke.standard);
    expect(StrokeRoleValue.focusSelection).toBe(Stroke.emphasis);
  });

  it('the stroke ladder keeps its documented shape', () => {
    // hairline < standard < soft < emphasis < mediaRing — the order the
    // charter's stroke grammar (0.5 separator / 1 field / 2 focus) and the
    // Soft/mediaRing reservations depend on.
    expect(Stroke.hairline).toBeLessThan(Stroke.standard);
    expect(Stroke.standard).toBeLessThan(Stroke.soft);
    expect(Stroke.soft).toBeLessThan(Stroke.emphasis);
    expect(Stroke.emphasis).toBeLessThan(Stroke.mediaRing);
  });
});

describe('type scale — the legacy ladder aliases, it does not compete', () => {
  it('FontSize carries no display-band rung that contradicts TypographyV2', () => {
    // title 21 / heading 30 / display 40 / hero 56 / giant 72 were deleted:
    // zero consumers and every one contradicted the canonical role of the
    // same name. Their return would re-create two type scales.
    for (const dead of ['title', 'heading', 'display', 'hero', 'giant'] as const) {
      expect((FontSize as Record<string, number>)[dead], `FontSize.${dead}`).toBeUndefined();
    }
  });

  it('the surviving legacy rungs match the canonical roles they document', () => {
    expect(FontSize.micro).toBe(TypographyV2.caption.size);
    expect(FontSize.caption).toBe(TypographyV2.caption.size);
    expect(FontSize.body).toBe(TypographyV2.bodyStrong.size);
    expect(FontSize.bodyLarge).toBe(TypographyV2.sectionTitle.size);
  });
});

describe('radius grammar — the role table reads the one ladder', () => {
  it('the shape roles resolve through the compiled Radius grammar', () => {
    // Parity already pins Radius ↔ CORE_TOKENS.radius; this locks that the
    // role layer (surfaceRadiusRules) and the token source agree on the two
    // rungs the role table leans on most.
    expect(Radius.sheet).toBe(CORE_TOKENS.radius.sheet);
    expect(Radius.full).toBe(CORE_TOKENS.radius.full);
  });
});

// ============================================================================
// 2026-12-15 motion convergence closure — press presets, spring authority,
// out-of-band press depths, and S0-silent filter haptics.
// ============================================================================

/** Every production .ts/.tsx under src/, skipping tests and node_modules. */
function productionSources(): { rel: string; full: string }[] {
  const root = join(__dirname, '..');
  const out: { rel: string; full: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
        walk(full);
      } else if (/\.(tsx|ts)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        out.push({ rel: relative(root, full).replace(/\\/g, '/'), full });
      }
    }
  };
  walk(root);
  return out;
}

describe('press presets — the rung table is the only press authority', () => {
  it('PressPresets name PressScale rungs instead of re-deriving literals', () => {
    // The defect: the presets published their own depths — a primary button
    // at 0.985 (the *card* rung, while buttons press at 0.97) and rows at
    // 0.985 while FlatRow and InboxConversationRow press rows at 0.98. One
    // interaction, two answers; the rungs are the answers.
    expect(PressPresets.card.scaleValue).toBe(PressScale.tap);
    expect(PressPresets.primaryButton.scaleValue).toBe(PressScale.tap);
    expect(PressPresets.tabItem.scaleValue).toBe(PressScale.tap);
    expect(PressPresets.listRow.scaleValue).toBe(PressScale.standard);
    expect(PressPresets.destructive.scaleValue).toBe(PressScale.standard);
  });

  it('the icon preset is tint-only and silent — utility/icon targets get no scale and no haptic', () => {
    // Its consumers are the fullscreen viewer's close (S0) and like/save
    // (S1 — "icon swap, no haptic") per AGENTS §27.9. A scale or a baked
    // haptic returning here re-fires them on every icon press in the app.
    expect(PressPresets.iconButton.scaleValue).toBe(1);
    expect(PressPresets.iconButton.hapticFeedback).toBe('none');
  });

  it('the dead intensity hook and its out-of-band emphatic rung are gone', () => {
    // usePremiumPressFeedback had zero consumers and published emphatic:
    // 0.95, below the 0.97 floor. Its return would re-create a second press
    // authority next to PressScale.
    const file = src('hooks/usePremiumPressFeedback.ts');
    expect(file).not.toContain('INTENSITY_MAP');
    expect(file).not.toContain('export function usePremiumPressFeedback');
  });

  it('no production surface presses below the published 0.97 floor', () => {
    // 0.95 (publish retry / preview CTAs) and 0.9 (LUT remove glyph) were
    // below the band; a 0.995 row was effectively no feedback at all.
    // Over-band values are deliberately not scanned: the edge-to-edge hero's
    // 0.99 is a documented optical exception (DiscoveryFeedView), and
    // `scaleValue={1}` is the published no-scale row pattern.
    const offenders = productionSources()
      .filter(({ full }) => /scaleValue=\{0\.(?:[0-8]|9[0-6]?)\}/.test(readFileSync(full, 'utf8')))
      .map(({ rel }) => rel);
    expect(offenders).toEqual([]);
  });
});

describe('spring grammar — the token layer is the only spring authority', () => {
  it('no production file outside motionTokens carries an inline damping literal', () => {
    // The defect: ClipThumb's reorder lift and the poster viewer's
    // swipe-dismiss commit each carried bespoke {damping, stiffness}
    // triples next to published tokens built for the same job
    // (spring.reorder; the exit timing grammar). A bespoke triple is a
    // spring nobody owns — AGENTS §27.3: "Do not create a bespoke spring
    // per screen."
    const offenders = productionSources()
      .filter(({ rel, full }) =>
        rel !== 'theme/motionTokens.ts' && /damping:\s*\d/.test(readFileSync(full, 'utf8')))
      .map(({ rel }) => rel);
    expect(offenders).toEqual([]);
  });

  it('the poster viewer commit-dismiss follows the item-detail exit grammar', () => {
    // The defect: bespoke springs and no reduced-motion branch on the
    // swipe-to-dismiss commit, while useItemDetailDismiss — the other
    // full-screen viewer — exits on token timing with a reduced-motion
    // branch. The closure: Motion.duration rungs and an instant-jump
    // branch so the two viewers dismiss identically.
    const file = src('hooks/usePosterViewerGesture.ts');
    expect(file).toContain('Motion.duration.slow');
    expect(file).toMatch(/if \(reducedMotion\) \{[\s\S]{0,200}dismissTranslateY\.value = SCREEN_HEIGHT/);
  });
});

describe('filter haptics — S0 state changes are silent', () => {
  it('filter chips, badge removal and draft toggles carry no haptic', () => {
    // AGENTS §27.9 names "filter chip toggle, sort order" as S0 — silent.
    // The commit haptic belongs on the sheet's Apply (S2 — deliberate
    // commit), not on every draft toggle on the way there.
    expect(src('components/auctionhome/FilterChipsBar.tsx')).not.toContain('hapticFeedback');
    expect(src('components/browse/BrowseActiveFilterBadges.tsx')).not.toContain('useHaptic');
    const sheet = src('components/auction/FilterSheet.tsx');
    expect(sheet).not.toContain('haptics.tap()');
    expect(sheet).toContain('haptics.press()');
  });
});