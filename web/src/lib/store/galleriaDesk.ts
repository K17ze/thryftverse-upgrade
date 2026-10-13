'use client';

/**
 * galleriaDesk — the member's own Galleria posts, in the preview build.
 *
 * Fixture mode keeps this device-local, like the moodboard, outfit and
 * recently-viewed stores do: there is no server to write to, and pretending
 * otherwise is how a demo ends up lying about itself. Live mode does not use
 * this file at all — `useGalleriaDesk` routes live sessions to the API
 * (POST/PATCH/DELETE /galleria/editorials…) and the rows persist in
 * `galleria_editorials` with their author, exactly as
 * `useListingTemplates` swaps between the API and the device store per
 * DATA_MODE.
 *
 * What a post is here is the same object the API accepts. The field limits
 * are the backend's (`createEditorialSchema`: title 200, excerpt 600, theme
 * 80, one body string 5000, status draft|published), so a draft composed in
 * this build is a valid editorial, not a mock of one. Read time is derived
 * from the words in the body by `readMinutesFor`, so the number a reader is
 * shown is the number the text supports.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { DESK_POST_ID_PREFIX } from '@/lib/api/services/galleria';
import type { EditorialBlock, GalleriaEditorial } from '@/lib/data/fixtures-media';
import { readMinutesFor } from '@/lib/data/fixtures-media';
import { syncStoreAcrossTabs } from './crossTabSync';

export type DeskStatus = 'draft' | 'published';

export interface DeskPost {
  id: string;
  title: string;
  /** Standfirst — the API's `excerpt`. */
  excerpt: string;
  /** Desk section — the API's `theme`, rendered as the story kicker. */
  theme: string;
  /** A photo from the author's own listings (see the cover picker). */
  heroUri: string;
  listingIds: string[];
  blocks: EditorialBlock[];
  status: DeskStatus;
  createdAt: string;
  updatedAt: string;
  authorId: string;
  authorName: string;
}

export interface DeskDraft {
  title: string;
  excerpt: string;
  theme: string;
  heroUri: string;
  listingIds: string[];
  blocks: EditorialBlock[];
  status: DeskStatus;
}

interface GalleriaDeskState {
  posts: DeskPost[];
  createPost: (draft: DeskDraft, author: { id: string; name: string }) => DeskPost;
  updatePost: (id: string, patch: Partial<DeskDraft>) => void;
  removePost: (id: string) => void;
}

/** Ordered newest-edit-first, the same ordering the API returns. */
function byUpdatedDesc(posts: DeskPost[]): DeskPost[] {
  return [...posts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const useGalleriaDesk = create<GalleriaDeskState>()(
  persist(
    (set) => ({
      posts: [],
      createPost: (draft, author) => {
        const now = new Date().toISOString();
        const post: DeskPost = {
          id: `${DESK_POST_ID_PREFIX}${crypto.randomUUID()}`,
          ...draft,
          createdAt: now,
          updatedAt: now,
          authorId: author.id,
          authorName: author.name,
        };
        set((state) => ({ posts: byUpdatedDesc([post, ...state.posts]) }));
        return post;
      },
      updatePost: (id, patch) =>
        set((state) => ({
          posts: byUpdatedDesc(
            state.posts.map((post) =>
              post.id === id ? { ...post, ...patch, updatedAt: new Date().toISOString() } : post,
            ),
          ),
        })),
      removePost: (id) => set((state) => ({ posts: state.posts.filter((p) => p.id !== id) })),
    }),
    {
      name: 'thryftverse.web.galleria-desk',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ posts: state.posts }),
    },
  ),
);

// A post written in one tab appears in the others. Rehydrate merges the
// partialized `posts` only, so nothing else in the store is disturbed.
syncStoreAcrossTabs({ store: useGalleriaDesk });

/** The session's own posts, newest edit first. */
export function deskPostsFor(posts: DeskPost[], userId: string): DeskPost[] {
  return posts.filter((post) => post.authorId === userId);
}

/** Read time always comes from the body, never from a typed guess. */
export function deskReadMinutes(blocks: EditorialBlock[]): number {
  return readMinutesFor(blocks);
}

/**
 * The reader's view of a member's own post. The story route renders one
 * editorial model, not two, so a desk post is expressed in that model rather
 * than given a parallel one: same article page, same typography, same
 * "Shop the story" rail, same share card.
 *
 * `issueLabel` is where the reader is told what they are looking at. It is not
 * an issue number and not a publish month — a member's post belongs to their
 * own desk, and saying so is what keeps the surface honest.
 */
export function deskPostAsEditorial(post: DeskPost): GalleriaEditorial {
  return {
    id: post.id,
    issueLabel: 'From your desk',
    kicker: post.theme || 'Member post',
    title: post.title,
    dek: post.excerpt,
    heroUri: post.heroUri,
    author: {
      name: post.authorName,
      role: post.status === 'published' ? 'Published by you' : 'Draft — only you can see this',
      avatarUri: '',
    },
    publishedAt: post.status === 'published' ? post.updatedAt : '',
    readMinutes: deskReadMinutes(post.blocks),
    body: post.blocks,
    listingIds: post.listingIds,
  };
}
