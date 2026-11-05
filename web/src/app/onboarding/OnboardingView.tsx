'use client';

/**
 * /onboarding — the mobile OnboardingScreen's web counterpart: wordmark
 * top, bottom-anchored welcome block, one CTA that asks for notification
 * permission, a Skip link, and the denial recovery states. Completion
 * writes the persisted flag the app shell honours on first visit.
 *
 * Native ordering puts AgeVerificationScreen BEFORE this screen — the
 * web gate lands here instead: until `ageConfirmedAt` exists the 18+
 * self-declaration renders first, and a member who declines gets the
 * denied statement rather than a redirect loop.
 */

import { useRouter } from 'next/navigation';
import { useEffect, useState,useRef } from 'react';
import {completeOnboardingNavigationOnce} from '@/lib/onboardingNavigation';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { RevealTitle } from '@/components/ui/RevealTitle';
import { useHydrated, useStore } from '@/lib/store/useStore';
import { useSettingsPrefs } from '@/lib/store/settingsPrefs';
import { useConfirmAge } from '@/lib/hooks/useConfirmAge';
import { ONBOARDING_RETURN_KEY } from '@/components/layout/AppShell';
import { DATA_MODE } from '@/lib/api/client';
import { LISTINGS } from '@/lib/data/fixtures';
import { getListingCoverUri } from '@/lib/utils/media';

/**
 * Denial has two honest shapes:
 * - 'dismissed' — the browser prompt was closed or left unanswered; a
 *   genuine retry is still allowed.
 * - 'blocked' — Notification.permission === 'denied'. The browser will
 *   not show the prompt again no matter how often we ask, so retrying is
 *   a lie — the only real path is the browser's site settings.
 */
type Denial = 'dismissed' | 'blocked' | null;

/**
 * The ask runs as the double-permission pattern: the welcome step never
 * fires the browser prompt — it hands off to a pre-ask that says what we
 * send and what it costs, and only the explicit "Enable notifications"
 * CTA on that step raises Notification.requestPermission(). A denied
 * prompt is sticky in most browsers, so the honest explanation comes first.
 */
type Step = 'intro' | 'notify';

const LIVE = DATA_MODE === 'live';

/**
 * The intro step's media moment — a small authored strip of real
 * catalogue covers, picked across departments (dress, sneakers, jacket,
 * bag) so the first-run leads with the product's range the way
 * Pinterest/Depop open on imagery, not a text wall. Fixture-sourced like
 * every other surface; live mode never borrows seed imagery as
 * marketing, so the strip is fixture-only.
 */
const INTRO_MEDIA_IDS = ['l6', 'l4', 'l3', 'l8'];
const INTRO_MEDIA = INTRO_MEDIA_IDS.flatMap((id) => {
  const listing = LISTINGS.find((l) => l.id === id);
  const cover = listing ? getListingCoverUri(listing.images) : '';
  return listing && cover ? [{ id: listing.id, title: listing.title, cover }] : [];
});

export function OnboardingView() {
  const router = useRouter();
  const markOnboardingSeen = useStore((s) => s.markOnboardingSeen);
  const [step, setStep] = useState<Step>('intro');
  const [requesting, setRequesting] = useState(false);
  const [denial, setDenial] = useState<Denial>(null);
  const [underAge, setUnderAge] = useState(false);
  const navigationCompleted=useRef(false);

  // Mirror of the AppShell gate: a session that already completed
  // onboarding has no business here — land on home. Hydration-gated
  // because the flag lives in persisted storage SSR can't see.
  const hydrated = useHydrated();
  const hasSeenOnboarding = useStore((s) => s.hasSeenOnboarding);
  const ageConfirmedAt = useSettingsPrefs((s) => s.ageConfirmedAt);
  const confirmAge = useConfirmAge();
  useEffect(() => {
    // Both flags are the exit condition: a returning member gated here for
    // the age declaration continues to their stashed destination once it
    // lands; anyone fully seen goes home (or to the stash, same rule).
    if (hydrated && hasSeenOnboarding && ageConfirmedAt) {
      completeOnboardingNavigationOnce(navigationCompleted,returnTo,path=>router.replace(path));
    }
  }, [hydrated, hasSeenOnboarding, ageConfirmedAt, router]);

  /**
   * The stashed deep-link destination (AppShell writes it when it gates
   * to /onboarding) — validated to an internal path (starts with '/',
   * never protocol-relative) and consumed on read so a reload can't
   * replay a stale destination.
   */
  const returnTo = (): string => {
    try {
      const stashed = sessionStorage.getItem(ONBOARDING_RETURN_KEY);
      sessionStorage.removeItem(ONBOARDING_RETURN_KEY);
      if (stashed && stashed.startsWith('/') && !stashed.startsWith('//')) {
        return stashed;
      }
    } catch {
      // Storage unavailable — home is the honest default.
    }
    return '/';
  };

  const finish = () => {
    markOnboardingSeen();
    completeOnboardingNavigationOnce(navigationCompleted,returnTo,path=>router.replace(path));
  };

  /**
   * Live web onboarding leaves browser push opt-in to its explicit control
   * in notification settings, where support/configuration can be checked
   * before a permission prompt. This avoids asking on page load or implying
   * delivery before a browser subscription is registered.
   */
  const handleGetStarted = () => {
    if (LIVE) {
      finish();
      return;
    }
    setStep('notify');
  };

  const handleContinue = async () => {
    setRequesting(true);
    try {
      if (typeof Notification === 'undefined') {
        // No Notifications API — nothing to ask for; don't block entry.
        finish();
        return;
      }
      if (Notification.permission === 'denied') {
        setDenial('blocked');
        return;
      }
      const result = await Notification.requestPermission();
      if (result === 'granted') finish();
      else setDenial(result === 'denied' ? 'blocked' : 'dismissed');
    } finally {
      setRequesting(false);
    }
  };

  /** Blocked-state recheck — reads the live permission again after the
   *  member has (hopefully) enabled notifications in browser settings. */
  const checkAgain = () => {
    if (typeof Notification === 'undefined') {
      finish();
      return;
    }
    if (Notification.permission === 'granted') {
      finish();
      return;
    }
    // Still blocked → stay honest on this state; back to default → retry.
    if (Notification.permission === 'default') setDenial('dismissed');
  };

  if (hydrated && hasSeenOnboarding && ageConfirmedAt) {
    // Redirect in flight — render nothing rather than flash the welcome.
    return null;
  }

  return (
    <div className="flex min-h-[calc(100dvh-56px)] flex-col px-5 pb-10 pt-8 sm:px-8 lg:items-center lg:justify-center lg:py-12">
      {/* Flat canvas at every tier — below lg a transparent full-height
          column (wordmark top, welcome block bottom-anchored, exactly the
          mobile composition); at lg the same column centers itself at
          dialog width, spacing carrying the structure instead of a
          boxed card. */}
      <div className="flex min-h-0 flex-1 flex-col lg:w-full lg:max-w-dialog lg:flex-none">
        <p className="select-none text-wordmark text-text-primary">Thryftverse</p>

        <div className="mt-auto max-w-copy lg:mt-12 lg:max-w-none">
        {!hydrated || !ageConfirmedAt ? (
          /* The 18+ gate renders first — AgeVerificationScreen sits ahead
             of onboarding natively, so this step is the default paint
             (SSR-safe: pre-hydration renders it for everyone). */
          underAge ? (
            /* Denied — statement only, a quiet way back to re-answer,
               no forward path (mobile's "close app" honesty). */
            <>
              <h1 className="text-screen-title text-text-primary">
                Thryftverse is 18+
              </h1>
              <p className="mt-3 max-w-bubble text-body text-text-secondary">
                This marketplace is only available to members 18 and older.
              </p>
              <button
                type="button"
                onClick={() => setUnderAge(false)}
                className="pressable mt-6 text-body font-medium text-text-secondary hover:text-text-primary"
              >
                Go back
              </button>
            </>
          ) : (
            <>
              <h1 className="text-screen-title text-text-primary">
                You must be 18 or older to use Thryftverse.
              </h1>
              <p className="mt-3 max-w-bubble text-caption leading-relaxed text-text-muted">
                A self-declaration stored on this device. Some features may
                require age verification later.
              </p>
              <div className="mt-6 space-y-2">
                <Button variant="primary" className="w-full" onClick={confirmAge}>
                  I&rsquo;m 18 or older
                </Button>
                <Button variant="quiet" className="w-full" onClick={() => setUnderAge(true)}>
                  I&rsquo;m under 18
                </Button>
              </div>
            </>
          )
        ) : denial === 'blocked' ? (
          <>
            <h1 className="text-screen-title text-text-primary">
              Notifications are blocked
            </h1>
            <p className="mt-3 text-body text-text-secondary">
              Your browser won&rsquo;t let Thryftverse ask again. To get order updates and
              auction alerts, allow notifications for this site in your browser&rsquo;s site
              settings &mdash; usually the padlock or tune icon in the address bar &mdash;
              then check again.
            </p>
            <div className="mt-6 space-y-2">
              <Button variant="primary" className="w-full" onClick={checkAgain}>
                I&rsquo;ve enabled them — check again
              </Button>
              <Button variant="outline" className="w-full" onClick={finish}>
                Continue without
              </Button>
            </div>
          </>
        ) : denial === 'dismissed' ? (
          <>
            <h1 className="text-screen-title text-text-primary">
              Notifications off
            </h1>
            <p className="mt-3 text-body text-text-secondary">
              You&rsquo;ll miss order updates and auction alerts. Enable them later in Settings.
            </p>
            <div className="mt-6 space-y-2">
              <Button variant="primary" className="w-full" onClick={finish}>
                Continue without
              </Button>
              <Button
                variant="outline"
                className="w-full"
                disabled={requesting}
                onClick={handleContinue}
              >
                {requesting ? 'Requesting…' : 'Try again'}
              </Button>
            </div>
          </>
        ) : step === 'notify' ? (
          <>
            <h1 className="text-screen-title text-text-primary">
              Stay in the loop
            </h1>
            <p className="mt-3 text-body text-text-secondary">
              Thryftverse sends order updates, price drops on pieces you&rsquo;ve saved,
              and auction alerts &mdash; only the categories you leave on in Settings.
            </p>
            <p className="mt-3 text-body text-text-secondary">
              Your browser will ask if it can show notifications.
            </p>
            <div className="mt-6 space-y-2">
              <Button
                variant="primary"
                className="w-full"
                disabled={requesting}
                onClick={handleContinue}
              >
                {requesting ? 'Requesting…' : 'Enable notifications'}
              </Button>
              <Button variant="quiet" className="w-full" onClick={finish}>
                Not now
              </Button>
            </div>
          </>
        ) : (
          <>
            {/* Catalogue covers lead the pitch — one restrained strip,
                not a gallery. Alternate tiles drop half a step so the row
                reads as an authored cluster, not a uniform grid; the
                listing titles double as honest alt text. */}
            {!LIVE && INTRO_MEDIA.length > 0 ? (
              <div className="mb-7 grid grid-cols-4 gap-2 sm:gap-2.5">
                {INTRO_MEDIA.map((item, i) => (
                  <AppImage
                    key={item.id}
                    src={item.cover}
                    alt={item.title}
                    className={`aspect-product rounded-xl ${i % 2 === 1 ? 'mt-4' : ''}`}
                    sizes="(max-width: 640px) 21vw, 104px"
                    priority={i < 2}
                  />
                ))}
              </div>
            ) : null}
            <RevealTitle
              text="Find pieces no one else has."
              className="text-screen-title text-text-primary"
            />
            <p className="mt-3 text-body text-text-secondary">
              Curated fashion from independent sellers. Co-own high-value pieces. Bid at live auctions.
            </p>
            <div className="mt-6 space-y-2">
              <Button variant="primary" className="w-full" onClick={handleGetStarted}>
                Get started
              </Button>
              <Button variant="quiet" className="w-full" onClick={finish}>
                Skip
              </Button>
            </div>
          </>
        )}
        </div>
      </div>
    </div>
  );
}
