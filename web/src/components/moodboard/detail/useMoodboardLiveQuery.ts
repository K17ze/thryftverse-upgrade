import { useQuery } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import * as listingsService from '@/lib/api/services/listings';
import { useSessionIdentity } from '@/lib/session/SessionProvider';
import type { Listing } from '@/lib/contracts/domain';
import type { MoodboardItemPosition } from '@/lib/data/fixtures-content';
import { mapMoodboardCanvasObjects, type MoodboardCanvasObject } from '../moodboardCanvasModel';

export interface LiveMoodboardData {
  board: {
    id: string;
    ownerId: string;
    title: string;
    itemIds: string[];
    itemCount: number;
    isPrivate: boolean | null;
    coverUri?: string | null;
    createdAt?: string;
    themeId: string | null;
    viewerRole: string | null;
  };
  items: Listing[];
  canvasObjects: MoodboardCanvasObject[];
  rowIdByListing: Record<string, string>;
  positions: Record<string, MoodboardItemPosition>;
  unavailableListingCount: number;
  unsupportedMediaCount: number;
}

export function useMoodboardLiveQuery(id: string) {
  const { user } = useSessionIdentity();
  return useQuery<LiveMoodboardData | null>({
    queryKey: ['moodboard', id, 'live', user?.id ?? 'guest'],
    queryFn: async ({ signal }): Promise<LiveMoodboardData | null> => {
      const wire = await socialService.fetchMoodboard(id, signal);
      if (!wire) return null;
      const shoppableIds = [...new Set(wire.items.map((i) => i.listingId).filter(Boolean))];
      const hydratedItems = await Promise.all(
        shoppableIds.map((listingId) =>
          listingsService.fetchListingById(listingId, signal).catch((error: unknown) => {
            if (signal.aborted) throw error;
            return null;
          }),
        ),
      );
      const items = hydratedItems.filter(
        (l): l is Listing => l != null,
      );
      const rowIdByListing: Record<string, string> = {};
      const positions: Record<string, MoodboardItemPosition> = {};
      for (const item of wire.items) {
        if (item.listingId && item.id) rowIdByListing[item.listingId] = item.id;
        if (item.id && item.position) positions[item.id] = item.position;
      }
      return {
        board: {
          id: wire.id,
          ownerId: wire.creatorId,
          title: wire.title,
          itemIds: shoppableIds,
          itemCount: wire.items.length,
          isPrivate: typeof wire.isPublic === 'boolean' ? !wire.isPublic : null,
          coverUri: wire.coverImage,
          createdAt: wire.createdAt,
          themeId: wire.theme,
          viewerRole: wire.viewerRole,
        },
        items,
        canvasObjects: mapMoodboardCanvasObjects(wire.items, items),
        rowIdByListing,
        positions,
        unavailableListingCount: shoppableIds.length - items.length,
        unsupportedMediaCount: wire.items.filter((item) => !item.id).length,
      };
    },
    // Member-scoped read — a guest fetch of a private board is a
    // guaranteed 401 the surface would misdescribe as a connection
    // failure, so the client renders the sign-in wall itself.
    enabled: DATA_MODE === 'live' && !!id && Boolean(user),
  });
}
