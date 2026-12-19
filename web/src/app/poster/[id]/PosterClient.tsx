'use client';

/**
 * Poster viewer — immersive media stage, web port of PosterViewerScreen.
 * Progress segments top, author row beneath (links to the creator's
 * profile), caption + lifecycle meta + reply/reaction rail on the bottom
 * scrim, shoppable hotspots and interactive stickers pinned to the
 * frame. Tap right/left to step frames — the last frame of a story
 * steps into the next active story; press-and-hold pauses, arrow keys
 * navigate, Escape closes.
 *
 * Video frames play muted-autoplay <video>; the progress segment tracks
 * real playback position and the frame advances on media end — never a
 * wall-clock fake. Tap the frame anywhere to toggle mute via the top
 * chrome's volume control.
 *
 * Resolves three sources: the live story wire (fetchPosterStory), feed
 * posters (POSTERS + POSTER_SLIDES) and the member's own archive stories
 * (fixtures-posters), so archive cards open in the same chrome. Own
 * stories get archive/delete; every viewer gets report (non-owners),
 * copy-link, and download where a savable file exists.
 *
 * Load-channel honesty: a story that 404s is the "unavailable" state; a
 * thrown read (network drop, 5xx) is a distinct transient state with a
 * retry — the absence claim is never rendered for a failure the surface
 * cannot verify. A media-less frame (moodboard stories publish an empty
 * media_url) renders the quiet stage treatment, never a broken media
 * element; every media stage reports failures into the freeze + retry
 * overlay. The shared grammar and the recorded native-only divergences
 * are pinned in parity-tests/posterViewerGrammarParity.test.ts.
 */

import { useParams } from 'next/navigation';
import { AppImage } from '@/components/ui/AppImage';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { ReportSheet } from '@/components/report/ReportSheet';
import { usePosterWorkflow } from '@/components/poster/viewer/usePosterWorkflow';
import { PosterTopChrome } from '@/components/poster/viewer/PosterTopChrome';
import { PosterBottomScrim } from '@/components/poster/viewer/PosterBottomScrim';
import { PosterHotspots } from '@/components/poster/viewer/PosterHotspots';
import { PosterOptionsSheet } from '@/components/poster/viewer/PosterOptionsSheet';
import { PosterStickers } from '@/components/poster/viewer/PosterStickers';
import { PosterStickerPanel } from '@/components/poster/viewer/PosterStickerPanel';
import { PosterVideoFrame } from '@/components/poster/viewer/PosterVideoFrame';
import { PosterHeartBurst } from '@/components/poster/viewer/PosterHeartBurst';
import { PosterCompositionCanvas } from '@/components/poster/composition/PosterCompositionCanvas';
import { CreatorCredentialDisclosure } from '@/components/create/CreatorCredentialDisclosure';

export function PosterClient() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const w = usePosterWorkflow(id);

  if (w.isLoading) {
    return (
      <div role="status"
        className="flex h-[calc(100dvh-4rem-76px)] items-center justify-center md:h-[calc(100dvh-4.5rem)]"
        aria-busy
        aria-label="Loading poster"
      >
        <Skeleton className="h-full w-full max-w-compact lg:max-w-160" />
      </div>
    );
  }

  if (w.loadFailed) {
    /* Transient read failure — the honest reason, with the recovery
       (native loadFailedTitle/loadFailedBody/tryAgain). Never the
       "expired or been removed" absence claim below: a network drop or
       a 5xx does not verify the story is gone (§11). */
    return (
      <EmptyState
        icon="alert"
        title="Couldn't load this story"
        subtitle="Check your connection and try again."
        actionLabel="Try again"
        onAction={w.retryLoad}
      />
    );
  }

  if (!w.data || w.isRemoved) {
    return (
      <EmptyState
        icon="image"
        title="Poster unavailable"
        subtitle="This poster has expired or been removed."
        actionLabel="Back to feed"
        onAction={() => w.router.push('/')}
      />
    );
  }

  const activeFrame = w.activeFrame;
  const canPrev = w.frame > 0 || w.hasPrevStory;
  const canNext = w.frame < w.frameCount - 1 || w.hasNextStory;

  return (
    <div className="relative flex h-[calc(100dvh-4rem-76px)] justify-center overflow-hidden bg-scrim-ink md:h-[calc(100dvh-4.5rem)]">
      {/* Desktop frame arrows — shown while a frame/story step exists in
          that direction (multi-story traversal, native arrow parity). */}
      {canPrev ? (
        <IconButton
          name="back"
          onMediaFilled
          onClick={w.prev}
          aria-label={w.frame > 0 ? 'Previous frame' : 'Previous story'}
          size={20}
          className="absolute left-5 top-1/2 z-elevated -translate-y-1/2 max-lg:hidden"
        />
      ) : null}
      {canNext ? (
        <IconButton
          name="forward"
          onMediaFilled
          onClick={w.next}
          aria-label={
            w.frame < w.frameCount - 1 ? 'Next frame' : 'Next story'
          }
          size={20}
          className="absolute right-5 top-1/2 z-elevated -translate-y-1/2 max-lg:hidden"
        />
      ) : null}

      <div className="relative h-full w-full max-w-compact lg:max-w-160">
        {/* Stage — a validated poster composition renders its authored
            page through the same WYSIWYG document the native viewer
            draws (raw media stays the fallback for legacy frames);
            video frames render real <video> (muted autoplay,
            playback-driven progress, end-driven advance); image/text
            frames render the still. */}
        {w.compositionDoc && w.compositionPage ? (
          <PosterCompositionCanvas
            key={`${activeFrame?.id ?? w.frame}-${w.mediaRetryKey}`}
            document={w.compositionDoc}
            page={w.compositionPage}
            muted={w.muted}
            paused={w.playbackPaused}
            onVideoProgress={w.setVideoProgress}
            onVideoEnded={w.onVideoEnded}
            onMediaError={() => w.setMediaError(true)}
          />
        ) : w.isVideo && activeFrame ? (
          <PosterVideoFrame
            key={`${activeFrame.id}-${w.mediaRetryKey}`}
            src={w.playbackSrc}
            poster={activeFrame.mediaUrl !== w.playbackSrc ? activeFrame.mediaUrl : null}
            muted={w.muted}
            paused={w.playbackPaused}
            onProgress={w.setVideoProgress}
            onEnded={w.onVideoEnded}
            onError={() => w.setMediaError(true)}
          />
        ) : activeFrame && !activeFrame.mediaUrl ? (
          /* Text-only / media-less frames — the authored background when
             one is set, otherwise the quiet stage backdrop; a media-less
             frame never renders a broken media element (moodboard stories
             publish an empty media_url — native shows the live board
             there; a web canvas port is a product build, recorded in
             posterViewerGrammarParity). */
          <div
            className="absolute inset-0"
            style={
              activeFrame.backgroundColor
                ? { backgroundColor: activeFrame.backgroundColor }
                : undefined
            }
          />
        ) : w.slides[w.frame] ? (
          <AppImage
            key={`${w.slides[w.frame]}-${w.mediaRetryKey}`}
            src={w.slides[w.frame]}
            alt={w.caption ?? `Poster by @${w.authorUsername ?? 'author'}`}
            fill
            priority
            className="h-full w-full"
            imgClassName="object-cover"
            sizes="(max-width: 560px) 100vw, 560px"
            onError={() => w.setMediaError(true)}
          />
        ) : null}

        {/* Media failure — honest retry, never a fake still. "Load", not
            "play": the freeze covers video, composition and image stages
            (native viewer.mediaErrorTitle: "Couldn't load this media"). */}
        {w.mediaError ? (
          <div className="absolute inset-0 z-elevated flex flex-col items-center justify-center gap-3 bg-scrim-ink">
            <p className="text-body text-scrim-text-secondary">
              Couldn&apos;t load this frame
            </p>
            <button
              type="button"
              onClick={w.retryMedia}
              className="pressable rounded-md bg-overlay px-4 py-2.5 text-body font-semibold text-scrim-text-primary"
            >
              Retry
            </button>
          </div>
        ) : null}

        {/* Tap zones — invisible navigation; press-and-hold pauses,
            double-tap drops a heart. Zones stay mounted for single-frame
            stories so the heart gesture still lands. */}
        <button
          type="button"
          aria-label={w.frame > 0 ? 'Previous frame' : 'Previous story'}
          onPointerDown={w.onZoneDown}
          onPointerUp={w.onZoneRelease}
          onPointerLeave={w.onZoneRelease}
          onClick={(e) => w.onZoneClick(e, w.prev)}
          className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize"
        />
        <button
          type="button"
          aria-label={w.frame < w.frameCount - 1 ? 'Next frame' : 'Next story'}
          onPointerDown={w.onZoneDown}
          onPointerUp={w.onZoneRelease}
          onPointerLeave={w.onZoneRelease}
          onClick={(e) => w.onZoneClick(e, w.next)}
          className="absolute inset-y-0 right-0 w-2/3 cursor-e-resize"
        />

        {/* Shoppable hotspots — tap records the tag click (fire-and-forget)
            before the listing link navigates. */}
        <PosterHotspots tags={w.tags} onTagPress={w.onTagPress} />

        {/* Interactive stickers — poll/quiz/question/style_vote cards
            pinned at their authored frame coordinates. Skipped while a
            composition renders — the canvas already supplies those
            layers (native `!compositionDoc` rule). */}
        {!w.compositionDoc ? (
          <PosterStickers stickers={w.stickers} onStickerTap={w.openSticker} />
        ) : null}

        {w.paused ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-overlay px-3 py-1.5 text-meta text-scrim-text-secondary">
              <Icon name="pause" size={14} />
              Paused
            </span>
          </div>
        ) : null}

        {/* Top chrome */}
        <PosterTopChrome
          slides={w.slides}
          frameCount={w.frameCount}
          frame={w.frame}
          progress={w.isVideo ? w.videoProgress : w.progress}
          author={w.author}
          authorUsername={w.authorUsername}
          authorHref={w.authorHref}
          createdAt={w.data.createdAt}
          isOwn={w.isOwn}
          isVideo={w.isVideo}
          muted={w.muted}
          onToggleMute={w.toggleMute}
          onShare={w.sharePoster}
          onOpenOptions={() => w.setOptionsOpen(true)}
          onClose={() => w.router.back()}
        />

        {/* Bottom Scrim */}
        <PosterBottomScrim
          caption={w.caption}
          compositionActive={!!w.compositionDoc}
          story={w.data.story}
          storyStatus={w.storyStatus}
          hoursLeft={w.hoursLeft}
          frame={w.frame}
          frameCount={w.frameCount}
          canReply={w.canReply}
          isOwn={w.isOwn}
          storyId={id}
          onShare={w.sharePoster}
          authorUsername={w.authorUsername}
          replyDraft={w.replyDraft}
          onReplyDraftChange={w.setReplyDraft}
          sendingReply={w.sendingReply}
          onSendReply={() => void w.sendReply()}
          onQuickReply={(text) => void w.sendReply(text)}
          allowReactions={w.allowReactions}
          viewerReaction={w.viewerReaction}
          onReaction={(reaction) => void w.sendReaction(reaction)}
          isSaved={w.isSaved}
          onToggleSave={w.toggleSave}
        />
      </div>

      {/* Double-tap love marker — client-coord fixed glyph. */}
      {w.heart ? (
        <PosterHeartBurst key={w.heart.key} x={w.heart.x} y={w.heart.y} />
      ) : null}

      <PosterOptionsSheet
        id={id}
        open={w.optionsOpen}
        onClose={() => w.setOptionsOpen(false)}
        isOwn={w.isOwn}
        storyStatus={w.storyStatus}
        onCopyLink={w.copyLink}
        onReport={
          w.reportTarget ? () => w.setReportOpen(true) : undefined
        }
        downloadHref={w.downloadHref}
        onArchive={w.archiveNow}
        onDeleteRequest={w.askDelete}
        confirm={w.confirm}
        onDismissConfirm={() => w.setConfirm(null)}
      />
      <CreatorCredentialDisclosure document={w.compositionDoc} assetIds={(w.data.story?.frames ?? []).flatMap((frame) => typeof frame.mediaAssetId === 'string' ? [frame.mediaAssetId] : [])} />

      {/* Sticker interaction surface — poll fills, quiz reveal, question
          input; the panel pauses the stage while it's open. */}
      <PosterStickerPanel
        sticker={w.activeSticker}
        onClose={w.closeSticker}
        result={w.activeStickerResult}
        isSubmitting={w.stickerSubmitting}
        questionAnswer={w.questionAnswer}
        onQuestionAnswerChange={w.setQuestionAnswer}
        questionAnswerSent={w.questionSent}
        onVote={(optionId) => void w.voteOnSticker(optionId)}
        onQuestionSubmit={() => void w.submitQuestionAnswer()}
      />

      {/* UGC report — non-owners only, filed against the active frame. */}
      {w.reportTarget ? (
        <ReportSheet
          open={w.reportOpen}
          onClose={() => w.setReportOpen(false)}
          target={w.reportTarget}
        />
      ) : null}

      {w.wall}
    </div>
  );
}
