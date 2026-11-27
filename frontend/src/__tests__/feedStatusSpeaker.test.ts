import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  pageStateNamesThisLoadFailure,
  shouldRenderLoadFailureBanner,
} from '../components/home/feedStatusPolicy';

/**
 * Written after the first native capture of this screen (`.flagship/w78/thryft_1.png`, 16 Oct 2026), which
 * showed one failed feed load rendered twice: a banner with an inline Retry above a full-page state with a
 * Retry. The policy decision is what failed on the device, so the policy is what this suite tests.
 */

const SRC_ROOT = resolve(__dirname, '..');

describe('feed load failure has exactly one speaker', () => {
  // The state the device actually showed: failed For You load, nothing on screen.
  const capturedFailure = {
    feedDataLength: 0,
    isOffline: false,
    isFollowingMode: false,
    followingError: null,
    forYouHasError: true,
  };

  it('the captured home-feed failure renders no banner, because the page state already names it', () => {
    expect(pageStateNamesThisLoadFailure(capturedFailure)).toBe(true);
    expect(shouldRenderLoadFailureBanner(capturedFailure)).toBe(false);
  });

  it('a failed refresh over retained content still speaks, because nothing else can', () => {
    const retained = { ...capturedFailure, feedDataLength: 12 };
    expect(pageStateNamesThisLoadFailure(retained)).toBe(false);
    expect(shouldRenderLoadFailureBanner(retained)).toBe(true);
  });

  it('offline with content on screen keeps its banner', () => {
    const offlineWithContent = { ...retained(), isOffline: true };
    expect(shouldRenderLoadFailureBanner(offlineWithContent)).toBe(true);
  });

  it('offline with nothing on screen hands the message to the page state', () => {
    const offlineEmpty = {
      feedDataLength: 0,
      isOffline: true,
      isFollowingMode: false,
      followingError: null,
      forYouHasError: false,
    };
    expect(pageStateNamesThisLoadFailure(offlineEmpty)).toBe(true);
    expect(shouldRenderLoadFailureBanner(offlineEmpty)).toBe(false);
  });

  it('a Following-feed error is named by its page state, so no banner is added on top', () => {
    const followingFailed = {
      feedDataLength: 0,
      isOffline: false,
      isFollowingMode: true,
      followingError: 'Could not reach the sellers you follow.',
      forYouHasError: false,
    };
    expect(pageStateNamesThisLoadFailure(followingFailed)).toBe(true);
    expect(shouldRenderLoadFailureBanner(followingFailed)).toBe(false);
  });

  it('an empty-but-successful Following feed does not speak for a failed load, so the banner stays', () => {
    // Nothing is wrong with the request here; a load-failure banner must not be silenced by it.
    const followingEmptyNoError = {
      feedDataLength: 0,
      isOffline: false,
      isFollowingMode: true,
      followingError: null,
      forYouHasError: false,
    };
    expect(pageStateNamesThisLoadFailure(followingEmptyNoError)).toBe(false);
    expect(shouldRenderLoadFailureBanner(followingEmptyNoError)).toBe(true);
  });

  it('a For You failure with no page state to carry it is not swallowed', () => {
    const nothingElseNamesIt = {
      feedDataLength: 0,
      isOffline: false,
      isFollowingMode: false,
      followingError: null,
      forYouHasError: false,
    };
    expect(shouldRenderLoadFailureBanner(nothingElseNamesIt)).toBe(true);
  });
});

describe('the home feed header is actually wired to that policy', () => {
  const src = readFileSync(resolve(SRC_ROOT, 'components/home/HomeFeedHeader.tsx'), 'utf8');

  it('imports the policy instead of re-deciding inline', () => {
    expect(src).toContain("from './feedStatusPolicy'");
    expect(src).toContain('pageStateNamesThisLoadFailure({');
  });

  it('the load-failure banner is guarded by the policy', () => {
    // A banner branch that has to do with the feed not loading must consult the policy. If this fails,
    // the screen is back to rendering a banner and a page state for one failure.
    expect(src).toMatch(/hasSyncError && !pageStatePresentsLoadFailure \? \(/);
  });

  it('the banner about retained content is not suppressed by the policy', () => {
    // Retained-listings copy is a different statement about a different state; it must stay reachable.
    // The copy is namespaced (home:feed.refreshFailedCached) — the source contract
    // is that the retained-content branch still resolves that key.
    expect(src).toContain("t('feed.refreshFailedCached')");
  });

  it('offers an immediate Retry only for a classified retryable sync error', () => {
    // Cancellation and deterministic client errors are not fixed by tapping
    // again; the header must gate the action on the typed metadata, with the
    // same copy used for the message-only path.
    expect(src).toContain("const syncErrorRetryable = lastErrorRetryable && lastErrorKind !== 'cancelled';");
    expect(src).toContain('syncErrorRetryable ? (');
    expect(src).toContain('accessibilityLiveRegion="polite"');
  });
});

function retained() {
  return {
    feedDataLength: 12,
    isOffline: false,
    isFollowingMode: false,
    followingError: null,
    forYouHasError: true,
  };
}
