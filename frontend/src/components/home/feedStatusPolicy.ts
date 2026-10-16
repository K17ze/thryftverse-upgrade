/**
 * Which surface should speak about a failed feed load.
 *
 * `HomeFeedHeader` already states the rule in its own comment: "Consolidated status surface — one banner
 * at a time. Per 2026 research: never stack multiple banners." What the rule did not cover is the case
 * where a banner and the full-page state below it describe the *same* failure. On a real device the home
 * feed rendered both at once: a "Couldn't load the feed." banner with an inline Retry sitting above a
 * "Couldn't load your feed" state that also had a Retry and a "Browse all" route - two controls with the
 * same label for one failure, one of them smaller and in a worse position than the other.
 *
 * The policy keeps the two surfaces to one speaker:
 *
 * - With content on screen, a banner is the only thing that can speak, because the full-page state is not
 *   rendered at all. Retained listings plus a failed refresh must stay visible as a partial failure.
 * - With no content on screen and the page-level state about to name this failure, the page state wins.
 *   It is larger, it sits where the hand reaches, and it carries both the retry and the alternate route.
 * - With no content and nothing else naming this failure, the banner must stay. Suppressing it would make
 *   the app silent about a failure it knows about, which is worse than duplicating one.
 *
 * Mode is passed as a boolean rather than the app's `'following' / 'foryou'` vocabulary so this decision
 * can be stated and tested without depending on how the screen names its tabs.
 */

export interface FeedLoadFailureInput {
  /** Listings currently rendered in the feed. */
  readonly feedDataLength: number;
  /** The device reports no network. */
  readonly isOffline: boolean;
  /** The viewer is on the Following feed rather than For You. */
  readonly isFollowingMode: boolean;
  /** Error text from the Following feed query, when that mode failed. */
  readonly followingError?: string | null;
  /** The For You query failed. */
  readonly forYouHasError: boolean;
}

/** True when the full-page empty/error state will name this same load failure. */
export function pageStateNamesThisLoadFailure(input: FeedLoadFailureInput): boolean {
  if (input.feedDataLength > 0) {
    // No full-page state renders while content is on screen.
    return false;
  }
  if (input.isOffline) {
    return true;
  }
  if (input.isFollowingMode) {
    // The Following branch renders a page state for any error it can name; an empty-but-successful
    // Following feed is a different message and does not speak for a failed load.
    return Boolean(input.followingError);
  }
  return input.forYouHasError;
}

/** Whether a load-failure banner should be rendered for this state. */
export function shouldRenderLoadFailureBanner(input: FeedLoadFailureInput): boolean {
  return !pageStateNamesThisLoadFailure(input);
}
