/**
 * Assembly pass-through tests for the discovery placeholder contract
 * (blurhash audit — look/poster/moodboard units carried only URIs).
 *
 * The unit builders are pure mappers: whatever the API item carries flows to
 * the unit verbatim, and whatever it lacks must surface as `undefined` —
 * the renderer fails closed on absence and nothing is fabricated here.
 */
import { describe, expect, it } from 'vitest';
import type { Listing } from '../domain';
import { assembleDiscoveryFeed } from '../utils/discoveryFeedAssembly';
import type {
  LookFeedUnit,
  MoodboardFeedUnit,
  PosterFeedUnit,
} from '../contracts/discoveryFeedUnit';
import type { LookApiItem } from '../services/looksApi';
import type { PosterStory, PosterFrame } from '../services/postersApi';
import type { Moodboard, MoodboardItem } from '../services/moodboardApi';

const listing = (id: string): Listing =>
  ({
    id,
    sellerId: `seller-${id}`,
    title: `Listing ${id}`,
    images: ['https://img.test/x.jpg'],
  }) as unknown as Listing;

const look = (over: Partial<LookApiItem> = {}): LookApiItem =>
  ({
    id: 'look-1',
    creatorId: 'creator-1',
    title: 'Summer fit',
    mediaUrl: 'https://img.test/look-1.jpg',
    mediaType: 'image',
    visibility: 'public',
    status: 'published',
    tags: [],
    ...over,
  }) as LookApiItem;

const frame = (over: Partial<PosterFrame> = {}): PosterFrame =>
  ({
    id: 'frame-1',
    mediaUrl: 'https://img.test/poster-1.jpg',
    mediaType: 'image',
    sortOrder: 0,
    ...over,
  }) as PosterFrame;

const story = (frames: PosterFrame[]): PosterStory =>
  ({
    id: 'story-1',
    status: 'active',
    audience: 'public',
    frames,
  }) as unknown as PosterStory;

const moodboard = (over: Partial<Moodboard> = {}): Moodboard =>
  ({
    id: 'mb-1',
    title: 'Autumn tones',
    isPublic: true,
    isDemo: false,
    coverImage: 'https://img.test/mb-cover.jpg',
    items: [
      { id: 'mi-1', imageUri: 'https://img.test/mb-a.jpg' } as MoodboardItem,
    ],
    ...over,
  }) as Moodboard;

const unitsOf = <T>(units: ReturnType<typeof assembleDiscoveryFeed>, type: string): T[] =>
  units.filter((u) => u.type === type) as unknown as T[];

describe('assembleDiscoveryFeed — placeholder pass-through', () => {
  it('look units carry the API item blurhash/lqip/focalPoint verbatim', () => {
    const units = assembleDiscoveryFeed([listing('a')], 2, {
      looks: [look({
        blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.',
        lqip: 'data:image/jpeg;base64,AAAA',
        focalPoint: { x: 0.4, y: 0.6 },
      })],
    });
    const [unit] = unitsOf<LookFeedUnit>(units, 'look');
    expect(unit.blurhash).toBe('LGF5]+Yk^6#M@-5c,1J5@[or[Q6.');
    expect(unit.lqip).toBe('data:image/jpeg;base64,AAAA');
    expect(unit.focalPoint).toEqual({ x: 0.4, y: 0.6 });
  });

  it('look units without source metadata project undefined — never fabricated', () => {
    const units = assembleDiscoveryFeed([listing('a')], 2, {
      looks: [look({ blurhash: null, focalPoint: null })],
    });
    const [unit] = unitsOf<LookFeedUnit>(units, 'look');
    expect(unit.blurhash).toBeUndefined();
    expect(unit.lqip).toBeUndefined();
    expect(unit.focalPoint).toBeUndefined();
    expect(unit.coverImageUri).toBe('https://img.test/look-1.jpg');
  });

  it('poster units take placeholders from the cover frame actually rendered', () => {
    const units = assembleDiscoveryFeed([listing('a')], 2, {
      posters: [story([
        frame({
          blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
          focalPoint: { x: 0.5, y: 0.25 },
        }),
      ])],
    });
    const [unit] = unitsOf<PosterFeedUnit>(units, 'poster');
    expect(unit.coverUri).toBe('https://img.test/poster-1.jpg');
    expect(unit.blurhash).toBe('LEHV6nWB2yk8pyo0adR*.7kCMdnj');
    expect(unit.focalPoint).toEqual({ x: 0.5, y: 0.25 });
  });

  it('video poster frames keep the bound-asset placeholder on the rendered poster', () => {
    const units = assembleDiscoveryFeed([listing('a')], 2, {
      posters: [story([
        frame({
          mediaType: 'video',
          mediaUrl: 'https://img.test/master.m3u8',
          posterUrl: 'https://img.test/poster-still.jpg',
          blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.',
        }),
      ])],
    });
    const [unit] = unitsOf<PosterFeedUnit>(units, 'poster');
    // The tile renders the poster still — the placeholder is the same
    // bound asset's processing output, so it truthfully describes it.
    expect(unit.coverUri).toBe('https://img.test/poster-still.jpg');
    expect(unit.blurhash).toBe('LGF5]+Yk^6#M@-5c,1J5@[or[Q6.');
  });

  it('poster units skip text/empty frames rather than borrowing a placeholder', () => {
    const units = assembleDiscoveryFeed([listing('a')], 2, {
      posters: [story([
        frame({ id: 'text', mediaUrl: '', mediaType: 'text', blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.' }),
        frame({ id: 'img', mediaUrl: 'https://img.test/real.jpg' }),
      ])],
    });
    const [unit] = unitsOf<PosterFeedUnit>(units, 'poster');
    // Cover is the image frame — the skipped text frame's blurhash is not
    // attached to a URI it doesn't describe.
    expect(unit.coverUri).toBe('https://img.test/real.jpg');
    expect(unit.blurhash).toBeUndefined();
  });

  it('moodboard units carry the cover_* contract while item cells keep their own', () => {
    const units = assembleDiscoveryFeed([listing('a')], 2, {
      moodboards: [moodboard({
        coverBlurhash: 'LKO2?U%2Tw=w]~RBVZRi};RPxuwH',
        coverFocalPoint: { x: 0.3, y: 0.7 },
        items: [
          {
            id: 'mi-1',
            imageUri: 'https://img.test/mb-a.jpg',
            blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.',
            focalPoint: { x: 0.5, y: 0.5 },
          } as MoodboardItem,
        ],
      })],
    });
    const [unit] = unitsOf<MoodboardFeedUnit>(units, 'moodboard');
    expect(unit.blurhash).toBe('LKO2?U%2Tw=w]~RBVZRi};RPxuwH');
    expect(unit.focalPoint).toEqual({ x: 0.3, y: 0.7 });
    // Item-level fields stay on the item — the collage reads them per cell.
    expect(unit.moodboard.items[0].blurhash).toBe('LGF5]+Yk^6#M@-5c,1J5@[or[Q6.');
    expect(unit.moodboard.items[0].focalPoint).toEqual({ x: 0.5, y: 0.5 });
  });

  it('moodboard units without a resolvable cover emit no placeholder', () => {
    const units = assembleDiscoveryFeed([listing('a')], 2, {
      moodboards: [moodboard({ coverBlurhash: null, coverFocalPoint: null })],
    });
    const [unit] = unitsOf<MoodboardFeedUnit>(units, 'moodboard');
    expect(unit.blurhash).toBeUndefined();
    expect(unit.lqip).toBeUndefined();
    expect(unit.focalPoint).toBeUndefined();
  });
});
