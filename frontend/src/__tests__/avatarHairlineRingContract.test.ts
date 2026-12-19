/**
 * The avatar hairline ring (wave 91) — the token and its media-background
 * application.
 *
 * Pinterest ships a 1dp theme-invariant container border on avatars drawn
 * over arbitrary backgrounds. This app published the width as
 * `AvatarRing.hairline` in the avatar token ladder and applied it where a
 * single avatar's background is arbitrary media: the story viewer's author
 * avatar over the poster media under the top scrim. The ring is NOT applied
 * on flat surfaces (a ring there is decorative chrome, §4) and the profile
 * hero keeps its own heavier authored overlap ring — a different job.
 *
 * What is locked:
 *   - the token exists in the ladder at 1px (theme-invariant by construction);
 *   - the story viewer's author-avatar slot draws it — through the token, not
 *     a hand-typed literal — in both render branches (image and initials
 *     placeholder), so the slot reads as one control either way.
 *
 * Source-contract shape, the same pattern copyCatalogueIntegrity.test.ts
 * uses: the application is a style composition inside a heavy screen that no
 * unit harness renders; the identifiers below are the stable seam.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AvatarRing } from '../theme/designTokens';

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('the avatar hairline ring', () => {
  it('the token is published in the ladder at one pixel', () => {
    expect(AvatarRing.hairline).toBe(1);
    // The ladder comment registers it beside AvatarSize; the export lives in
    // the token layer, not at a call site.
    const ladder = read('../theme/designTokens.ts');
    expect(ladder).toMatch(/export const AvatarRing = \{/);
  });

  it('the story viewer applies the ring to the author avatar through the token', () => {
    const viewer = read('../screens/PosterViewerScreen.tsx');

    // The ring style is built from the token — no hand-typed width.
    expect(viewer).toMatch(/borderWidth: AvatarRing\.hairline/);
    // Both render branches of the author-avatar slot carry it: the image
    // branch through containerStyle (CachedImage applies `style` to the
    // container AND the image — a second hairline inside the first), the
    // initials placeholder through its style array.
    expect(viewer).toMatch(/containerStyle=\{\[styles\.authorAvatarRing/);
    expect(viewer).toMatch(/styles\.authorAvatar, styles\.authorAvatarPlaceholder, styles\.authorAvatarRing/);
  });

  it('flat-surface avatars are not ringed — the ring stays a media-background treatment', () => {
    // The chat list row and the inbox row draw avatars on flat surfaces; if
    // either ever adopts the ring, this fails and the rule gets re-decided
    // instead of drifting.
    const chatTopBar = read('../components/chat/ChatTopBar.tsx');
    expect(chatTopBar).not.toMatch(/AvatarRing\.hairline/);
    const inboxRow = read('../components/inbox/InboxRow.tsx');
    expect(inboxRow).not.toMatch(/AvatarRing\.hairline/);
  });
});