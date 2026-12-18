'use client';

/**
 * Moodboard detail — port of MoodboardEditor's read surface:
 * compact board identity, owner row, quiet edit affordances
 * for the owner, masonry of board items.
 * Supports inline rename, per-tile remove with Undo, drag reorder,
 * multi-select batch remove, canvas layout, versions history, and import sheet.
 */

import { BackBar } from '@/components/profile/BackBar';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import {
  MoodboardSkeleton,
  MoodboardErrorState,
  MoodboardNotFoundState,
  MoodboardPrivateWallState,
  MoodboardAuthWallState,
} from '@/components/moodboard/detail/MoodboardStatusStates';
import { MoodboardCoverHeader } from '@/components/moodboard/detail/MoodboardCoverHeader';
import {
  MoodboardOptionsSheet,
  MoodboardVisibilityStatus,
} from '@/components/moodboard/detail/MoodboardOptionsSheet';
import { MoodboardSheetsGroup } from '@/components/moodboard/detail/MoodboardSheetsGroup';
import { MoodboardViewArea } from '@/components/moodboard/detail/MoodboardViewArea';
import { RelatedMoodboards } from '@/components/moodboard/detail/RelatedMoodboards';
import { MoodboardPartialState } from '@/components/moodboard/detail/MoodboardPartialState';
import { useMoodboardDetailWorkflow } from '@/components/moodboard/detail/useMoodboardDetailWorkflow';

const LIVE = DATA_MODE === 'live';

export function MoodboardClient() {
  const {
    sessionLoading,
    me,
    liveBoardQuery,
    invitePending,
    hydrated,
    board,
    owner,
    title,
    isPrivate,
    canShareBoard,
    visibilityPending,
    visibilityUnconfirmed,
    visibilityRetry,
    checkVisibility,
    itemIds,
    items,
    summaries,
    units,
    themeId,
    theme,
    canvasPositions,
    canvasObjects,
    canvasActions,
    canvasItemById,
    positionCanvasItem,
    layerCanvasItem,
    isEditing,
    selectMode,
    setSelectMode,
    selectedIds,
    setSelectedIds,
    importOpen,
    setImportOpen,
    candidates,
    titleDraft,
    setTitleDraft,
    titleInputRef,
    optionsOpen,
    setOptionsOpen,
    view,
    setView,
    canvasSelectedId,
    setCanvasSelectedId,
    commentsOpen,
    setCommentsOpen,
    commentAnchor,
    setCommentAnchor,
    collabOpen,
    setCollabOpen,
    versionsOpen,
    setVersionsOpen,
    compareVersion,
    setCompareVersion,
    viewerRole,
    isOwner,
    canEditItems,
    canComment,
    syncIssue,
    shareBoard,
    startEditing,
    startRename,
    stopEditing,
    commitTitle,
    togglePrivacy,
    toggleSelect,
    removeWithUndo,
    removeSelected,
    addItems,
    addLook,
    setBoardTheme,
    setBoardItems,
    restoreBoardSnapshot,
    boardActions,
    trackLive,
    rowIdByListing,
    listingIdByRowId,
    columns,
    show,
  } = useMoodboardDetailWorkflow();

  if (
    DATA_MODE === 'live' &&
    (sessionLoading || ((liveBoardQuery.isLoading || invitePending) && !board))
  ) {
    return <MoodboardSkeleton />;
  }

  // Auth branch — the read is member-scoped and gated on the session, so
  // a guest deep link earns a sign-in wall here, not a 401 the surface
  // would misdescribe as a connection failure.
  if (DATA_MODE === 'live' && !sessionLoading && !me) {
    return <MoodboardAuthWallState />;
  }

  if (DATA_MODE === 'live' && liveBoardQuery.isError && !board) {
    const status = parseApiError(liveBoardQuery.error).status;
    // 401 with a session is an expired/invalid token — ask for sign-in
    // again. 403 is the real private wall: signed in, no access.
    if (status === 401) {
      return <MoodboardAuthWallState />;
    }
    if (status === 403) {
      return <MoodboardPrivateWallState />;
    }
    return <MoodboardErrorState onRetry={() => void liveBoardQuery.refetch()} />;
  }

  if (!board) {
    if (!hydrated) {
      return (
        <div role="status" aria-label="Loading board" className="mx-auto max-w-content" aria-busy>
          <BackBar />
        </div>
      );
    }
    return <MoodboardNotFoundState />;
  }

  if (isPrivate && !isOwner && !viewerRole) {
    return <MoodboardPrivateWallState />;
  }

  return (
    <div className="mx-auto max-w-content">
      <BackBar
        actions={
          <>
            <IconButton
              name="comment"
              aria-label="Board comments"
              onClick={() => {
                setCommentAnchor(null);
                setCommentsOpen(true);
              }}
            />
            {!isPrivate ? (
              <IconButton
                name="share"
                aria-label={canShareBoard ? 'Share board' : 'Share unavailable until visibility is confirmed'}
                onClick={shareBoard}
                disabled={!canShareBoard}
              />
            ) : null}
            {canEditItems ? (
              isEditing ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={stopEditing}
                  className="ml-1"
                >
                  Done
                </Button>
              ) : (
                <>
                  {isOwner ? (
                    <>
                      <IconButton
                        name="people"
                        aria-label="Collaborators"
                        onClick={() => setCollabOpen(true)}
                      />
                      <IconButton
                        name="clock"
                        aria-label="Version history"
                        onClick={() => setVersionsOpen(true)}
                      />
                    </>
                  ) : null}
                  <IconButton
                    name="edit"
                    aria-label="Edit board"
                    onClick={startEditing}
                  />
                  {isOwner ? (
                    <IconButton
                      name="more"
                      aria-label="More options"
                      onClick={() => setOptionsOpen(true)}
                    />
                  ) : null}
                </>
              )
            ) : null}
          </>
        }
      />

      <MoodboardVisibilityStatus
        isPrivate={isPrivate}
        pending={visibilityPending}
        unconfirmed={visibilityUnconfirmed}
        retry={visibilityRetry}
        onCheck={() => void checkVisibility()}
        onRetry={togglePrivacy}
      />

      {syncIssue ? (
        <p className="px-4 pt-2 text-meta text-warning-text sm:px-6">
          Some edits couldn’t sync — check your connection and try again.
        </p>
      ) : null}

      <MoodboardCoverHeader
        ref={titleInputRef}
        coverUri={board.coverUri}
        title={title}
        isPrivate={isPrivate}
        isEditing={isEditing}
        isOwner={isOwner}
        titleDraft={titleDraft}
        onTitleDraftChange={setTitleDraft}
        onCommitTitle={commitTitle}
        onResetTitle={() => setTitleDraft(title)}
        owner={owner}
        itemCount={liveBoardQuery.data?.board.itemCount ?? items.length}
        createdAt={board.createdAt}
      />

      <MoodboardPartialState
        unavailableListingCount={liveBoardQuery.data?.unavailableListingCount ?? 0}
        unsupportedMediaCount={liveBoardQuery.data?.unsupportedMediaCount ?? 0}
        pending={liveBoardQuery.isFetching}
        refreshFailed={liveBoardQuery.isError}
        onRetry={() => void liveBoardQuery.refetch()}
      />

      <MoodboardViewArea
        boardId={board.id}
        items={items}
        itemIds={itemIds}
        canvasObjects={canvasObjects}
        canvasDisabled={canvasActions.disabled}
        canvasStatus={canvasActions.status}
        canvasUnconfirmed={canvasActions.unconfirmed}
        onCheckCanvasResult={() => void canvasActions.checkResult()}
        onRetryCanvasEdit={canvasActions.retryFailure}
        hasUnavailableItems={Boolean(liveBoardQuery.data?.unavailableListingCount || liveBoardQuery.data?.unsupportedMediaCount)}
        theme={theme}
        themeId={themeId}
        canvasPositions={canvasPositions}
        isEditing={isEditing}
        isOwner={isOwner}
        view={view}
        onSelectView={setView}
        canvasSelectedId={canvasSelectedId}
        onSelectCanvasItem={setCanvasSelectedId}
        onPositionCanvasItem={positionCanvasItem}
        onLayerCanvasItem={layerCanvasItem}
        onRemoveItem={(itemId) => removeWithUndo([itemId])}
        onCommentItem={(itemId) => {
          setCommentAnchor(itemId);
          setCommentsOpen(true);
        }}
        selectMode={selectMode}
        selectedIds={selectedIds}
        onOpenImport={() => setImportOpen(true)}
        onToggleSelectMode={() => {
          setSelectMode((v) => !v);
          setSelectedIds(new Set());
        }}
        onSelectTheme={(tId) => {
          if (DATA_MODE === 'live') {
            void trackLive(boardActions.setBoardTheme(board.id, tId)).catch(() =>
              show("Couldn't save the theme — try again", 'error'),
            );
            return;
          }
          setBoardTheme(board.id, tId);
        }}
        onRemoveSelected={removeSelected}
        onCancelSelection={() => {
          setSelectMode(false);
          setSelectedIds(new Set());
        }}
        onToggleSelect={toggleSelect}
        summaries={summaries}
        units={units}
        columns={columns}
        setBoardItems={setBoardItems}
      />

      {/* Continuation — related public boards (real listing overlap /
          same curator). Self-omits when nothing relates. */}
      <RelatedMoodboards
        boardId={board.id}
        ownerId={board.ownerId}
        itemIds={itemIds}
      />

      <MoodboardSheetsGroup
        boardId={board.id}
        importOpen={importOpen}
        onCloseImport={() => setImportOpen(false)}
        importCandidates={candidates}
        onAddItems={addItems}
        // Look curation is a live-mode capability: the fixture board model
        // is listing-keyed and has no look render path, so the fixture
        // sheet keeps its listing-only grammar.
        onAddLook={LIVE ? addLook : undefined}
        commentsOpen={commentsOpen}
        onCloseComments={() => {
          setCommentsOpen(false);
          setCommentAnchor(null);
        }}
        commentAnchor={commentAnchor}
        anchorRowId={commentAnchor ? canvasItemById[commentAnchor]?.id ?? rowIdByListing[commentAnchor] ?? null : null}
        canvasItems={canvasObjects}
        listingIdByRowId={listingIdByRowId}
        boardItems={items}
        canModerateComments={isOwner || viewerRole === 'editor'}
        canComment={!LIVE ? undefined : canComment}
        collabOpen={collabOpen}
        onCloseCollab={() => setCollabOpen(false)}
        isOwner={isOwner}
        versionsOpen={versionsOpen}
        onCloseVersions={() => setVersionsOpen(false)}
        compareVersion={compareVersion}
        onCloseCompare={() => setCompareVersion(null)}
        currentSnapshot={{ itemIds, positions: canvasPositions, themeId }}
        onCompareVersion={(v) => {
          setVersionsOpen(false);
          setCompareVersion(v);
        }}
        onRestoreVersion={(v) => {
          restoreBoardSnapshot(board.id, {
            itemIds: v.itemIds,
            themeId: v.themeId,
            positions: v.positions,
          });
          setVersionsOpen(false);
          setCompareVersion(null);
          show(`Restored r${v.revision}`, 'success');
        }}
      />

      <MoodboardOptionsSheet
        open={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        isPrivate={isPrivate}
        visibilityPending={visibilityPending}
        visibilityUnconfirmed={visibilityUnconfirmed}
        canShareBoard={canShareBoard}
        onStartRename={startRename}
        onStartEditing={startEditing}
        onTogglePrivacy={togglePrivacy}
        onShare={() => void shareBoard()}
      />
    </div>
  );
}
