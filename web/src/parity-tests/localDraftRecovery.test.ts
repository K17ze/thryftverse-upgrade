import { describe, expect, it } from "vitest";
import type { CreatorDocument } from "../lib/api/services/creator";
import {
  clearCreatorLocalDraftRecoveryIfMatches,
  discardCreatorLocalDraftRecoveryRevision,
  readCreatorLocalDraftRecovery,
  writeCreatorLocalDraftRecovery,
} from "../lib/creator/localDraftRecovery";
import { creatorFlowOwnerGeneration } from "../lib/creator/ownerGeneration";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

function draft(): CreatorDocument {
  return {
    id: "draft-1",
    type: "poster",
    version: 1,
    canvas: { aspectRatio: 9 / 16, background: { type: "color", value: "#1a1a1a" } },
    pages: [{ id: "page-1", layers: [] }],
    metadata: { title: "Local edit", caption: "", visibility: "public" },
    updatedAt: new Date().toISOString(),
    serverVersion: 4,
    status: "draft",
    collaboratorRole: "owner",
  };
}

describe("owner-scoped local creator draft recovery", () => {
  it("changes the creator flow generation synchronously across account states", () => {
    expect(creatorFlowOwnerGeneration("alice", false)).not.toBe(creatorFlowOwnerGeneration("bob", false));
    expect(creatorFlowOwnerGeneration("alice", false)).not.toBe(creatorFlowOwnerGeneration(null, true));
    expect(creatorFlowOwnerGeneration(null, true)).not.toBe(creatorFlowOwnerGeneration(null, false));
  });

  it("isolates a draft snapshot by both account and document", () => {
    const storage = new MemoryStorage();
    const document = draft();

    expect(writeCreatorLocalDraftRecovery(storage, "alice", document)).not.toBeNull();
    expect(readCreatorLocalDraftRecovery(storage, "alice", document.id)?.document).toEqual(document);
    expect(readCreatorLocalDraftRecovery(storage, "bob", document.id)).toBeNull();
    expect(readCreatorLocalDraftRecovery(storage, "alice", "another-draft")).toBeNull();
  });

  it("clears only the confirmed snapshot and keeps a newer local revision", () => {
    const storage = new MemoryStorage();
    const confirmed = draft();
    const newer = { ...confirmed, metadata: { ...confirmed.metadata, caption: "Typed while saving" } };
    writeCreatorLocalDraftRecovery(storage, "alice", newer);

    expect(clearCreatorLocalDraftRecoveryIfMatches(storage, "alice", confirmed.id, confirmed)).toBe(false);
    expect(readCreatorLocalDraftRecovery(storage, "alice", confirmed.id)?.document).toEqual(newer);
    expect(clearCreatorLocalDraftRecoveryIfMatches(storage, "alice", confirmed.id, newer)).toBe(true);
    expect(readCreatorLocalDraftRecovery(storage, "alice", confirmed.id)).toBeNull();
  });

  it("does not discard a newer revision than the recovery prompt showed", () => {
    const storage = new MemoryStorage();
    const first = writeCreatorLocalDraftRecovery(storage, "alice", draft())!;
    const newer = { ...draft(), metadata: { title: "Newer local edit", caption: "", visibility: "public" } };
    writeCreatorLocalDraftRecovery(storage, "alice", newer);

    expect(discardCreatorLocalDraftRecoveryRevision(storage, "alice", newer.id, first.revision)).toBe(false);
    expect(readCreatorLocalDraftRecovery(storage, "alice", newer.id)?.document).toEqual(newer);
  });

  it("rejects malformed stored recovery documents instead of restoring them", () => {
    const storage = new MemoryStorage();
    storage.setItem("thryftverse.creator.local-recovery.v1:alice:draft-1", JSON.stringify({
      schemaVersion: 1,
      ownerId: "alice",
      documentId: "draft-1",
      revision: "rev-1",
      savedAt: new Date().toISOString(),
      baseServerVersion: 4,
      document: { id: "draft-1", type: "poster", pages: [], metadata: {} },
    }));

    expect(readCreatorLocalDraftRecovery(storage, "alice", "draft-1")).toBeNull();
  });

  it("keeps editing safe when browser storage is full or unavailable", () => {
    const blockedStorage = {
      getItem: () => null,
      setItem: () => { throw new Error("quota exceeded"); },
      removeItem: () => {},
    };

    expect(writeCreatorLocalDraftRecovery(blockedStorage, "alice", draft())).toBeNull();
  });
});
