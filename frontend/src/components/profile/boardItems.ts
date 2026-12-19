/**
 * Profile Boards-tab view-model — pure projections between the moodboard
 * domain row and the `MoodboardCollectionGrid` card shape, plus the
 * tab-visibility grammar shared by the public profile (conditional tab)
 * and the self profile (always-visible tab).
 *
 * Mirrored from web `usePublicProfileWorkflow` / `useOwnerBoards`: the
 * Boards tab is visible while boards exist, while the query is loading or
 * errored, while more pages remain, or while the tab is the selected one —
 * it only disappears once a settled empty page proves the member has none.
 */
import type { Moodboard } from '../../services/moodboardApi';

/** Board card projection consumed by MoodboardCollectionGrid. */
export interface BoardItem {
  id: string;
  title: string;
  itemCount: number;
  covers: string[];
  updatedAt?: number;
  isPrivate?: boolean;
}

/**
 * Map a moodboard domain row to the collection-grid card projection.
 * Covers prefer the composed board cover, then item imagery in canvas
 * order — the same "persisted covers first" rule as the closet's
 * `buildClosetBoards`, so a board reads the same on every surface.
 */
export function moodboardToBoardItem(board: Moodboard): BoardItem {
  const itemCovers = board.items
    .map((item) => item.imageUri)
    .filter((uri): uri is string => Boolean(uri));
  const covers = [...new Set([board.coverImage, ...itemCovers].filter(Boolean))].slice(0, 4);
  const updatedAt = Date.parse(board.updatedAt);
  return {
    id: board.id,
    title: board.title,
    itemCount: board.items.length,
    covers,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : undefined,
    isPrivate: !board.isPublic,
  };
}

/** Map a moodboard page set to grid cards, dropping trashed boards. */
export function moodboardsToBoardItems(boards: ReadonlyArray<Moodboard>): BoardItem[] {
  return boards.filter((b) => !b.deletedAt).map(moodboardToBoardItem);
}

/** Inputs for the boards-tab visibility/count grammar. */
export interface BoardsTabSignal {
  boardCount: number;
  isLoading: boolean;
  isError: boolean;
  hasMore: boolean;
  isActiveTab: boolean;
  /**
   * The aggregate withheld this profile's social content from the viewer
   * (private profile, non-follower). The gated viewer KEEPS the tab — the
   * panels name the boundary ("only visible to followers") instead of the
   * tab vanishing behind the withheld query — and the count is withheld:
   * a gated projection's zero is not a fact. Mirrors the web workflow's
   * `!canViewSocial` leg and the Looks tab's withheld-count rule on the
   * same rail. The self profile never sets it.
   */
  socialContentGated?: boolean;
}

/**
 * Public-profile grammar (web parity): the tab renders while boards exist,
 * while the query is unsettled (loading / error / more pages), while it is
 * the selected tab, or while the viewer is gated — and hides once a settled
 * empty result proves the member has no public boards.
 */
export function boardsTabVisible(signal: BoardsTabSignal): boolean {
  return (
    signal.socialContentGated === true ||
    signal.boardCount > 0 ||
    signal.isLoading ||
    signal.isError ||
    signal.hasMore ||
    signal.isActiveTab
  );
}

/**
 * Tab count honesty (web parity): while the board list is unsettled, a next
 * page exists, or the viewer is gated, a number would claim a total the
 * client cannot see — the rail renders no count until the fully-loaded
 * length is the truth.
 */
export function boardsTabCount(signal: BoardsTabSignal): number | undefined {
  return signal.socialContentGated === true || signal.isLoading || signal.isError || signal.hasMore
    ? undefined
    : signal.boardCount;
}
