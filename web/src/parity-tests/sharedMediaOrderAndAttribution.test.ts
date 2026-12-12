/**
 * A conversation's media, ordered and attributed the same way in both clients.
 *
 * The native media library (`frontend/src/utils/conversationMedia.ts`) settled
 * two questions: which order a media library is read in, and whose name a media
 * item carries. This surface answers the same two questions from the browser's
 * own sources — the conversation store and `GET /chat/conversations/:id/media` —
 * and it used to answer both differently.
 *
 * Order: the store keeps messages oldest-first because the thread renders
 * inverted; the server index is keyset-paginated newest-first. The grid
 * concatenated them, so the library changed direction at the seam — the oldest
 * cached media, then the newest server media.
 *
 * Attribution: a message the store held resolved through the participant profiles
 * ("You", or the other person's name); the same message from the server index was
 * labelled "Member" for everyone, the reader included. The lightbox beside the
 * grid said "You · 12 Nov" for one photo and "Member · 12 Nov" for the next one
 * from the same thread.
 *
 * The instants below are fixed, not relative to now: an order is the same
 * question whatever hour the test runs at.
 */
import { describe, expect, it } from "vitest";
import type { Conversation } from "../lib/contracts/domain";
import {
  mergeSharedMedia,
  remoteMediaItemFor,
  sharedMediaItemFor,
  sharedMediaItemsFor,
  type RemoteMediaRow,
  type SharedMediaItem,
} from "../components/inbox/media/sharedMediaModel";

const VIEWER = "viewer-1";
const PEER = "peer-1";

const NEWEST = "2026-11-29T21:00:00.000Z";
const RECENT = "2026-11-28T09:00:00.000Z";
const MIDDLE = "2026-11-25T09:00:00.000Z";
const OLDEST = "2026-11-20T09:00:00.000Z";
const SAME = "2026-11-27T09:00:00.000Z";

const conversation = {
  id: "conv-1",
  participantId: PEER,
  participantName: "Grace Hall",
  participantIds: [VIEWER, PEER],
  participantProfiles: [
    { id: VIEWER, username: "viewer", displayName: "Rowan" },
    { id: PEER, username: "graceh", displayName: "Grace" },
  ],
  messages: [],
} as unknown as Conversation;

const localItem = (over: Partial<SharedMediaItem> = {}): SharedMediaItem => ({
  id: "m-1",
  uri: "https://cdn.example/one.jpg",
  isVideo: false,
  senderLabel: "unset",
  timestamp: RECENT,
  ...over,
});

const serverRow = (over: Partial<RemoteMediaRow> = {}): RemoteMediaRow => ({
  id: "r-1",
  mediaUri: "https://cdn.example/two.jpg",
  mediaType: "image",
  senderUserId: PEER,
  createdAt: MIDDLE,
  ...over,
});

/** What the grid actually merges: index rows mapped by the mapper the hook uses. */
const serverItem = (over: Partial<RemoteMediaRow> = {}): SharedMediaItem =>
  remoteMediaItemFor(conversation, serverRow(over), VIEWER)!;

describe("a conversation's media keeps one order", () => {
  it("reads newest-first across both sources instead of changing direction at the seam", () => {
    const local = [
      localItem({ id: "old", timestamp: OLDEST }),
      localItem({ id: "recent", timestamp: RECENT }),
    ];
    const remote = [
      serverItem({ id: "server-newest", createdAt: NEWEST }),
      serverItem({ id: "server-middle", createdAt: MIDDLE }),
    ];

    expect(mergeSharedMedia(local, remote).map((item) => item.id)).toEqual([
      "server-newest",
      "recent",
      "server-middle",
      "old",
    ]);
  });

  it("keeps the store's version of a message it also received from the index", () => {
    const local = [
      localItem({ id: "dupe", uri: "https://cdn.example/hydrated.jpg", timestamp: SAME }),
    ];
    const remote = [
      serverItem({ id: "dupe", mediaUri: "https://cdn.example/thin.jpg", createdAt: SAME }),
    ];

    const merged = mergeSharedMedia(local, remote);
    expect(merged).toHaveLength(1);
    // The thinner index payload must not regress a poster the store already has.
    expect(merged[0].uri).toBe("https://cdn.example/hydrated.jpg");
  });

  it("keeps media whose clock it cannot read, after the dated media, in the order it arrived", () => {
    const merged = mergeSharedMedia(
      [
        localItem({ id: "no-date-a", timestamp: undefined }),
        localItem({ id: "no-date-b", timestamp: "not a date" }),
        localItem({ id: "dated", timestamp: MIDDLE }),
      ],
      [],
    );

    // Real media the reader sent is not removed because its timestamp is
    // unreadable — it is placed where no date can be claimed for it.
    expect(merged.map((item) => item.id)).toEqual(["dated", "no-date-a", "no-date-b"]);
  });
});

describe("a conversation's media carries the name the client already knows", () => {
  it("says You for the reader's own media from either source", () => {
    const mine = sharedMediaItemFor(
      conversation,
      { id: "m-own", mediaUri: "https://cdn.example/mine.jpg", senderId: VIEWER } as never,
      VIEWER,
    );
    const fromIndex = serverItem({ id: "r-own", senderUserId: VIEWER });

    expect(mine?.senderLabel).toBe("You");
    expect(fromIndex.senderLabel).toBe("You");
  });

  it("names the other participant from either source", () => {
    const theirs = sharedMediaItemFor(
      conversation,
      { id: "m-peer", mediaUri: "https://cdn.example/theirs.jpg", senderId: PEER } as never,
      VIEWER,
    );
    const fromIndex = serverItem({ id: "r-peer", senderUserId: PEER });

    expect(theirs?.senderLabel).toBe("Grace");
    expect(fromIndex.senderLabel).toBe("Grace");
  });

  it("names the unknown when an index row does not say who sent it", () => {
    // An index row with no sender is genuinely unknown. The fallback says that,
    // and it is the same fallback the thread's bubbles use (`senderLabelFor`).
    expect(serverItem({ id: "r-anon", senderUserId: null }).senderLabel).toBe("Member");
  });

  it("attributes a fixture row the same way the thread does", () => {
    const fixtureRow = sharedMediaItemFor(
      conversation,
      { id: "m-fixture", mediaUri: "https://cdn.example/x.jpg", sender: "me", senderId: "me" } as never,
    );
    expect(fixtureRow?.senderLabel).toBe("You");
  });

  it("excludes documents from a photo grid while leaving them in the thread", () => {
    const document = remoteMediaItemFor(
      conversation,
      serverRow({ mediaType: "document", mediaUri: "https://cdn.example/proof.pdf" }),
      VIEWER,
    );
    expect(document).toBeNull();
  });
});

describe("the grid and the thread's carousel are the same list", () => {
  it("maps the store's media through the rules the grid then merges", () => {
    const withMessages = {
      ...conversation,
      messages: [
        { id: "m1", mediaUri: "https://cdn.example/one.jpg", senderId: PEER, timestamp: MIDDLE },
        { id: "m2", mediaUri: "https://cdn.example/two.jpg", senderId: VIEWER, timestamp: RECENT },
        { id: "m3", text: "no media here", senderId: PEER, timestamp: RECENT },
        { id: "m4", mediaUri: "https://cdn.example/gone.jpg", isDeleted: true, senderId: PEER },
      ],
    } as unknown as Conversation;

    const items = sharedMediaItemsFor(withMessages, VIEWER);
    // The thread's own carousel follows the thread; the order a *library* needs
    // is settled in the merge. A deleted message's media is gone from both.
    expect(items.map((item) => item.id)).toEqual(["m1", "m2"]);
    expect(items.map((item) => item.senderLabel)).toEqual(["Grace", "You"]);

    // Nothing reorders or renames between the two surfaces.
    const merged = mergeSharedMedia(items, [serverItem({ id: "r-1", createdAt: NEWEST })]);
    expect(merged.map((item) => item.id)).toEqual(["r-1", "m2", "m1"]);
    expect(merged.map((item) => item.senderLabel)).toEqual(["Grace", "You", "Grace"]);
  });
});
