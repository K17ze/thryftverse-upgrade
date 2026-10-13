'use client';

/**
 * useGalleriaDesk — the authoring surface's data path, one hook, two truths.
 *
 * Fixture mode writes to the device store (`lib/store/galleriaDesk.ts`)
 * because there is no server to write to. Live mode writes to the API and
 * never touches the device store. The switch is made once, here, the same way
 * `useListingTemplates` swaps between the API and a device store, so no
 * component below has to know which world it is in.
 *
 * Validation mirrors the backend's `createEditorialSchema` field for field
 * (title 200, excerpt 600, theme 80, a body block's text 5000, a list item
 * 500, status draft|published) so a draft that passes here is a request the
 * API will accept. A rejected write is returned to the caller as
 * `{ ok: false, error }` — a 403 from "the editorial desk publishes" is shown
 * to the member, not swallowed.
 */

import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as galleriaService from '@/lib/api/services/galleria';
import type { EditorialBlock } from '@/lib/data/fixtures-media';
import { readMinutesFor } from '@/lib/data/fixtures-media';
import { deskPostsFor, useGalleriaDesk as useDeskStore } from '@/lib/store/galleriaDesk';
import type { DeskDraft, DeskPost } from '@/lib/store/galleriaDesk';
import { useSession } from '@/lib/session/SessionProvider';
import type { GalleriaEditorial } from '@/lib/data/fixtures-media';

const blockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('p'), text: z.string().trim().max(5000) }),
  z.object({ kind: z.literal('h2'), text: z.string().trim().max(200) }),
  z.object({ kind: z.literal('list'), items: z.array(z.string().trim().max(500)).max(12) }),
  z.object({ kind: z.literal('quote'), text: z.string().trim().max(1000), credit: z.string().trim().max(200) }),
]);

/** The composer's document, validated to the API's own limits. */
export const deskDraftSchema = z.object({
  title: z.string().trim().min(1, 'A headline is required').max(200),
  dek: z.string().trim().max(600),
  theme: z.string().trim().max(80),
  heroUri: z.string().max(1000),
  listingIds: z.array(z.string().max(120)).max(8),
  blocks: z.array(blockSchema).max(80),
  status: z.enum(['draft', 'published']),
});

export type DeskDraftInput = z.infer<typeof deskDraftSchema>;

/** Both storage paths are mapped onto one shape the surface can render. */
export interface DeskPostView {
  id: string;
  title: string;
  dek: string;
  theme: string;
  heroUri: string;
  listingIds: string[];
  blocks: EditorialBlock[];
  status: 'draft' | 'published';
  readMinutes: number;
  /** When this draft last changed, for the desk list. */
  editedAt: string;
  publishedAt: string;
}

function fromStorePost(post: DeskPost): DeskPostView {
  return {
    id: post.id,
    title: post.title,
    dek: post.excerpt,
    theme: post.theme,
    heroUri: post.heroUri,
    listingIds: post.listingIds,
    blocks: post.blocks,
    status: post.status,
    readMinutes: readMinutesFor(post.blocks),
    editedAt: post.updatedAt,
    publishedAt: post.status === 'published' ? post.updatedAt : '',
  };
}

function fromApiEditorial(row: GalleriaEditorial): DeskPostView {
  return {
    id: row.id,
    title: row.title,
    dek: row.dek,
    theme: row.kicker,
    heroUri: row.heroUri,
    listingIds: row.listingIds,
    blocks: row.body,
    status: row.issueLabel === 'Unpublished draft' ? 'draft' : 'published',
    readMinutes: row.readMinutes,
    editedAt: row.publishedAt,
    publishedAt: row.publishedAt,
  };
}

export interface DeskWriteResult {
  ok: boolean;
  error?: string;
}

function writeError(error: unknown, fallback: string): string {
  return parseApiError(error, fallback).message;
}

export function useGalleriaDeskSurface() {
  const { user, isGuest, sessionLoading } = useSession();
  const queryClient = useQueryClient();
  const isLive = DATA_MODE === 'live';

  const storePosts = useDeskStore((state) => state.posts);
  const storeCreate = useDeskStore((state) => state.createPost);
  const storeUpdate = useDeskStore((state) => state.updatePost);
  const storeRemove = useDeskStore((state) => state.removePost);

  const liveQuery = useQuery({
    queryKey: ['galleria', 'desk', user?.id ?? 'anon'],
    queryFn: ({ signal }) => galleriaService.fetchMyGalleriaEditorials(signal),
    enabled: isLive && !!user,
  });

  const posts = useMemo<DeskPostView[]>(() => {
    if (isLive) return (liveQuery.data ?? []).map(fromApiEditorial);
    if (!user) return [];
    return deskPostsFor(storePosts, user.id).map(fromStorePost);
  }, [isLive, liveQuery.data, storePosts, user]);

  const invalidate = useCallback(() => {
    // The desk list, and the hub that lists published stories: publishing
    // from here is supposed to change what the hub shows.
    void queryClient.invalidateQueries({ queryKey: ['galleria'] });
  }, [queryClient]);

  const createMutation = useMutation({
    mutationFn: (input: { draft: DeskDraftInput }) =>
      galleriaService.createGalleriaEditorial({
        title: input.draft.title,
        excerpt: input.draft.dek,
        theme: input.draft.theme,
        heroImageUrl: input.draft.heroUri,
        authorName: user?.displayName || user?.username || '',
        authorAvatar: user?.avatar || '',
        blocks: input.draft.blocks,
        readTimeMinutes: readMinutesFor(input.draft.blocks),
        status: input.draft.status,
      }),
    onSuccess: invalidate,
  });

  const updateMutation = useMutation({
    mutationFn: (input: { id: string; patch: Partial<DeskDraftInput> }) =>
      galleriaService.updateGalleriaEditorial(input.id, {
        ...(input.patch.title !== undefined ? { title: input.patch.title } : {}),
        ...(input.patch.dek !== undefined ? { excerpt: input.patch.dek } : {}),
        ...(input.patch.theme !== undefined ? { theme: input.patch.theme } : {}),
        ...(input.patch.heroUri !== undefined ? { heroImageUrl: input.patch.heroUri } : {}),
        ...(input.patch.blocks !== undefined
          ? {
              blocks: input.patch.blocks,
              readTimeMinutes: readMinutesFor(input.patch.blocks),
            }
          : {}),
        ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
      }),
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => galleriaService.deleteGalleriaEditorial(id),
    onSuccess: invalidate,
  });

  const create = useCallback(
    async (draft: DeskDraftInput): Promise<DeskWriteResult> => {
      const parsed = deskDraftSchema.safeParse(draft);
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid draft' };
      if (!user) return { ok: false, error: 'Sign in to write for the Galleria.' };

      if (!isLive) {
        storeCreate(
          {
            title: parsed.data.title,
            excerpt: parsed.data.dek,
            theme: parsed.data.theme,
            heroUri: parsed.data.heroUri,
            listingIds: parsed.data.listingIds,
            blocks: parsed.data.blocks,
            status: parsed.data.status,
          } satisfies DeskDraft,
          { id: user.id, name: user.displayName || user.username },
        );
        return { ok: true };
      }

      try {
        await createMutation.mutateAsync({ draft: parsed.data });
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: writeError(
            error,
            parseApiError(error).status === 403
              ? 'Your account can save a draft; the editorial desk publishes.'
              : 'Could not save this story.',
          ),
        };
      }
    },
    [isLive, storeCreate, user, createMutation],
  );

  const update = useCallback(
    async (id: string, patch: DeskDraftInput): Promise<DeskWriteResult> => {
      const parsed = deskDraftSchema.safeParse(patch);
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid draft' };

      if (!isLive) {
        storeUpdate(id, {
          title: parsed.data.title,
          excerpt: parsed.data.dek,
          theme: parsed.data.theme,
          heroUri: parsed.data.heroUri,
          listingIds: parsed.data.listingIds,
          blocks: parsed.data.blocks,
          status: parsed.data.status,
        });
        return { ok: true };
      }

      try {
        await updateMutation.mutateAsync({ id, patch: parsed.data });
        return { ok: true };
      } catch (error) {
        return { ok: false, error: writeError(error, 'Could not update this story.') };
      }
    },
    [isLive, storeUpdate, updateMutation],
  );

  const remove = useCallback(
    async (id: string): Promise<DeskWriteResult> => {
      if (!isLive) {
        storeRemove(id);
        return { ok: true };
      }
      try {
        await deleteMutation.mutateAsync(id);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: writeError(error, 'Could not withdraw this story.') };
      }
    },
    [isLive, storeRemove, deleteMutation],
  );

  return {
    isLive,
    posts,
    isLoading: isLive && !!user && liveQuery.isLoading,
    isError: isLive && liveQuery.isError,
    error: isLive && liveQuery.error ? writeError(liveQuery.error, 'Your desk could not be loaded.') : null,
    retry: () => void liveQuery.refetch(),
    isGuest,
    sessionLoading,
    userId: user?.id ?? null,
    authorName: user?.displayName || user?.username || '',
    create,
    update,
    remove,
    isSaving:
      createMutation.isPending || updateMutation.isPending || deleteMutation.isPending,
  };
}
