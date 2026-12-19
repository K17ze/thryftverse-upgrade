import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FRAME_MS, HOLD_MS } from '@/components/poster/viewer/usePosterWorkflow';

/**
 * posterViewerGrammarParity.test.ts — the poster viewer's immersive
 * grammar is a SHARED contract, and the remaining web/native divergences
 * are deliberate and recorded here so they stop being re-flagged.
 *
 * Wave-76 source verification (2026-12-19) of the recorded research
 * finding "web poster surface is a fraction of the native immersive
 * viewer's depth — hold-pause, media-error freeze, per-frame retry are
 * native-only today": STALE. All three exist on web (usePosterWorkflow +
 * PosterClient + PosterVideoFrame): hold-pause via the 180ms zone-hold
 * threshold with a Paused pill and banked-progress resume; media-error
 * freeze via the same `paused || overlayLayerOpen || mediaError` veto
 * union as native; per-frame retry via `mediaRetryKey` re-keying the
 * media element behind an honest "Couldn't load this frame" overlay.
 * This lock pins the shared grammar on both sides and records the
 * divergences as decisions.
 *
 * Shared grammar (both surfaces — locked below):
 *   - hold-pause: press-and-hold pauses playback and progression;
 *     release resumes from the banked elapsed (native 350ms long-press
 *     token; web 180ms — platform-tuned, both sub-second)
 *   - media-error freeze: a media error freezes playback AND
 *     auto-advance (identical veto union)
 *   - per-frame retry: the error overlay's Retry clears the error and
 *     re-keys the media element (frame identity + retry key) — video,
 *     composition canvas and image stages all report into the freeze
 *     and all re-key on retry
 *   - overlay veto: managed layers (options/report/sticker panel;
 *     native adds share/confirm) pause playback and progression
 *   - terminal hold: the last frame of the last story rests full —
 *     close is always manual, never an auto-advance off the rail
 *   - double-tap heart, multi-story traversal with the enter-frame
 *     hand-off, video progress driven by real playback (never a
 *     wall-clock fake), end-of-media advance
 *   - honest load channel: a 404 resolves to the "unavailable" state;
 *     a THROWN read (network drop, 5xx) is a distinct transient state
 *     with a retry — never the absence claim (native's loadError
 *     missing/offline/connection split; the web offline case rides the
 *     global chrome strip)
 *   - media-less frames never render a broken media element
 *
 * Deliberate divergences (web side — NOT parity gaps):
 *   - keyboard navigation (arrows/Escape) — a web affordance; mobile
 *     has no keyboard
 *   - desktop frame arrows — pointer affordance for the wide viewport
 *   - pinch-to-zoom, haptics, safe-area insets — platform affordances
 *     with no web equivalent (the browser supplies page zoom)
 *
 * Deliberate divergences (native side — recorded, pinned present so the
 * record is a fact and not a regression):
 *   - video buffering spinner (400ms threshold) — native-only; the web
 *     video shows its poster still and turns a failure into the honest
 *     media-error overlay
 *   - per-viewer OfflineBanner — the web ships the offline strip once,
 *     app-wide, in the chrome (PlatformRuntime), not per surface
 *   - moodboard canvas frame (MoodboardPosterFrame) — native renders
 *     the live board for contentType 'moodboard'; the web viewer renders
 *     the quiet media-less treatment (those stories publish an empty
 *     media_url). A web moodboard canvas is a product build, not a
 *     parity lock — if it is ever wanted, it is its own wave.
 *
 * Technique: the web grammar spans hook + client + video-frame wiring
 * across three files, and rendering the full viewer would need the app's
 * providers (router, session, query client, toast) — so the surface
 * wiring is pinned by source scan, the suite's established technique for
 * multi-file surfaces (the renderable ui-primitive contract is pinned by
 * rendered behavior in iconButtonAccessibility.test.ts). Native modules
 * import React Native and can never enter the node runner — pinned by
 * source scan, permanently. The hold threshold and frame duration are
 * locked behaviorally (exported constants).
 */

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const WEB_HOOK = read('../components/poster/viewer/usePosterWorkflow.ts');
const WEB_CLIENT = read('../app/poster/[id]/PosterClient.tsx');
const NATIVE_SCREEN = read('../../../frontend/src/screens/PosterViewerScreen.tsx');
const NATIVE_GESTURE = read('../../../frontend/src/hooks/usePosterViewerGesture.ts');

describe('the hold threshold and frame duration are real, sub-second tuning', () => {
  it('exports a sub-second hold-pause threshold and a positive frame duration', () => {
    expect(Number.isFinite(HOLD_MS)).toBe(true);
    expect(HOLD_MS).toBeGreaterThan(0);
    // A "hold" that takes a second-plus is not a hold.
    expect(HOLD_MS).toBeLessThan(1000);
    expect(Number.isFinite(FRAME_MS)).toBe(true);
    expect(FRAME_MS).toBeGreaterThan(0);
  });
});

describe('web viewer — the shared grammar is wired', () => {
  it('hold-pause: the zone hold sets the pause and the release suppresses the tap', () => {
    expect(WEB_HOOK).toContain('holdTimer.current = window.setTimeout');
    expect(WEB_HOOK).toContain('setPaused(true);');
    expect(WEB_HOOK).toContain('suppressClick.current = true;');
    expect(WEB_HOOK).toContain('setPaused(false);');
    // The pause banks the elapsed so a resume continues mid-frame.
    expect(WEB_HOOK).toContain('progressMs.current = Date.now() - started;');
    expect(WEB_CLIENT).toContain('onPointerDown={w.onZoneDown}');
    expect(WEB_CLIENT).toContain('onPointerUp={w.onZoneRelease}');
  });

  it('media-error freeze: the same veto union as native pauses playback and progression', () => {
    expect(WEB_HOOK).toContain(
      'const playbackPaused = paused || overlayLayerOpen || mediaError;',
    );
    expect(WEB_HOOK).toContain(
      'const overlayLayerOpen = optionsOpen || reportOpen || activeSticker != null;',
    );
    // The stage and the video element both consume the veto.
    expect(WEB_CLIENT).toContain('paused={w.playbackPaused}');
  });

  it('per-frame retry: the overlay Retry clears the error and re-keys the media', () => {
    expect(WEB_HOOK).toContain('retryMedia: () => {');
    expect(WEB_HOOK).toContain('setMediaError(false);');
    expect(WEB_HOOK).toContain('setMediaRetryKey((k) => k + 1);');
    expect(WEB_CLIENT).toContain("Couldn&apos;t load this frame");
    expect(WEB_CLIENT).toContain('onClick={w.retryMedia}');
    // The media element re-mounts on frame + retry identity.
    expect(WEB_CLIENT).toContain('w.mediaRetryKey');
    // A media failure reaches the freeze: every media stage reports it —
    // video, composition canvas and image (the image stage re-keys too,
    // so the retry actually re-fetches).
    expect(WEB_CLIENT).toContain('onError={() => w.setMediaError(true)}');
    expect(WEB_CLIENT).toContain('onMediaError={() => w.setMediaError(true)}');
    expect(WEB_CLIENT).toContain('key={`${w.slides[w.frame]}-${w.mediaRetryKey}`}');
  });

  it('terminal hold: the last frame of the last story rests full — close is manual', () => {
    expect(WEB_HOOK).toContain('const isLastOfRail = frame >= frameCount - 1 && !nextStoryId;');
    expect(WEB_HOOK).toContain('setProgress(1);');
  });

  it('the double-tap heart and multi-story traversal are wired', () => {
    expect(WEB_HOOK).toContain('const DOUBLE_TAP_MS = 280;');
    expect(WEB_HOOK).toContain('triggerHeart(e.clientX, e.clientY);');
    expect(WEB_HOOK).toContain('router.push(`/poster/${nextStoryId}`);');
    // The prev-story hop lands on that story's last frame.
    expect(WEB_HOOK).toContain("sessionStorage.setItem(ENTER_FRAME_KEY, 'last');");
  });

  it('keyboard navigation — the web affordance — is wired and cleanup-safe', () => {
    expect(WEB_HOOK).toContain("if (e.key === 'ArrowRight') next();");
    expect(WEB_HOOK).toContain("if (e.key === 'ArrowLeft') prev();");
    expect(WEB_HOOK).toContain("if (e.key === 'Escape') router.back();");
    expect(WEB_HOOK).toContain("window.removeEventListener('keydown', onKey);");
  });

  it('the honest load channel: transient failure is distinct from the absence claim', () => {
    // The workflow separates the channels: a thrown read with no data is
    // a load failure with a recovery; a null resolve is the verified
    // absence. Gated on !data so a failed refetch never nukes a
    // populated stage.
    expect(WEB_HOOK).toContain('const loadFailed = isError && !data;');
    expect(WEB_HOOK).toContain('const retryLoad = () => {');
    expect(WEB_CLIENT).toContain('if (w.loadFailed) {');
    expect(WEB_CLIENT).toContain("title=\"Couldn't load this story\"");
    expect(WEB_CLIENT).toContain('onAction={w.retryLoad}');
    // The absence claim stays reserved for the resolved-null state.
    expect(WEB_CLIENT).toContain('This poster has expired or been removed.');
  });

  it('a media-less frame never renders a broken media element', () => {
    expect(WEB_CLIENT).toContain('activeFrame && !activeFrame.mediaUrl');
    expect(WEB_CLIENT).toContain(') : w.slides[w.frame] ? (');
  });
});

describe('native viewer — the same grammar, pinned', () => {
  it('the veto union, the retry re-key and the pause indicator match the web contract', () => {
    expect(NATIVE_SCREEN).toContain(
      'const playbackPaused = isPaused || overlayLayerOpen || mediaError;',
    );
    expect(NATIVE_SCREEN).toContain('const handleRetryMedia = () => {');
    expect(NATIVE_SCREEN).toContain('setMediaRetryKey((k) => k + 1);');
    // The media element re-mounts on frame + retry identity.
    expect(NATIVE_SCREEN).toContain('key={`video-${activeFrame.id}-${mediaRetryKey}`}');
    expect(NATIVE_SCREEN).toContain('key={`img-${activeFrame.id}-${mediaRetryKey}`}');
    expect(NATIVE_SCREEN).toContain('t(\'viewer.mediaErrorTitle\')');
    expect(NATIVE_SCREEN).toContain('onPress={handleRetryMedia}');
    expect(NATIVE_SCREEN).toContain('{isPaused && !mediaError && (');
    expect(NATIVE_SCREEN).toContain('holdAtEnd={isLastFrameOfLastStory}');
  });

  it('hold-pause runs off the shared motion token, not a bespoke constant', () => {
    expect(NATIVE_GESTURE).toContain('Motion.gestures.longPressMs');
    expect(NATIVE_GESTURE).toContain('setIsPaused(true);');
    expect(NATIVE_GESTURE).toContain('setIsPaused(false);');
    expect(NATIVE_GESTURE).toContain('.minDuration(LONG_PRESS_THRESHOLD_MS)');
  });

  it('the native load channel distinguishes missing from offline from connection', () => {
    expect(NATIVE_SCREEN).toContain("const isMissing = loadError.kind === 'missing';");
  });
});

describe('recorded divergences — pinned present, so the record is a fact', () => {
  it('native-only: the buffering spinner, the per-viewer offline banner, the moodboard canvas', () => {
    expect(NATIVE_SCREEN).toContain('{isBuffering && !mediaError && !isPaused && (');
    expect(NATIVE_SCREEN).toContain('<OfflineBanner onRetry={handleRetryMedia} />');
    expect(NATIVE_SCREEN).toContain('<MoodboardPosterFrame');
  });

  it('the web offline strip ships once, app-wide, in the chrome', () => {
    // The web viewer does not repeat it per surface — PlatformRuntime
    // mounts the single global strip.
    const runtime = read('../components/flagship/PlatformRuntime.tsx');
    expect(runtime).toContain('<OfflineBanner />');
  });
});