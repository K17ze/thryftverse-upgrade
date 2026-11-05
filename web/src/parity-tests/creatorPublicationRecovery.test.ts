import { describe, expect, it, vi } from "vitest";
import {
  publishCreatorDocumentRecoverably,
  recoverCreatorDocumentPublication,
  type CreatorDocument,
} from "../lib/api/services/creator";
import { attemptStorageKey } from "../../../packages/domain/attempts.js";

class DurableStorage implements Storage {
  private values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

describe("creator publication recovery", () => {
  it("recovers a committed publish after a lost response and remount without publishing twice", async () => {
    const owner = "creator-owner-1";
    const document: CreatorDocument = {
      id: "doc-recovery-1",
      type: "look",
      version: 8,
      pages: [
        {
          id: "frame-1",
          layers: [
            {
              id: "native-layer",
              type: "future",
              payload: { preserved: true },
            },
          ],
        },
      ],
      metadata: { title: "Shared project" },
      serverVersion: 8,
      documentHash: "server-hash-8",
      status: "draft",
      collaboratorRole: "owner",
    };
    const storage = new DurableStorage();
    const publication = {
      ok: true,
      publicationId: "publication-1",
      targetId: "look-1",
      destination: "look" as const,
      revisionNumber: 9,
      state: "published",
    };
    let committedKey: string | null = null;
    let publishRequests = 0;
    let submittedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "GET" && url.includes("/publications/")) {
          if (committedKey && url.endsWith(encodeURIComponent(committedKey))) {
            return new Response(JSON.stringify(publication), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          return new Response(
            JSON.stringify({ ok: false, error: "not_found" }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          );
        }
        if (method === "POST" && url.endsWith("/publications")) {
          publishRequests += 1;
          committedKey = new Headers(init?.headers).get("Idempotency-Key");
          submittedBody = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          // Backend committed, but the client connection failed before receiving the response.
          throw new Error("connection reset after commit");
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    await expect(
      publishCreatorDocumentRecoverably(
        storage,
        owner,
        document,
        "server-hash-8",
      ),
    ).rejects.toThrow();
    const attemptKey = attemptStorageKey(
      owner,
      `creator-publication:${document.id}`,
    );
    expect(storage.getItem(attemptKey)).not.toBeNull();
    expect(publishRequests).toBe(1);
    expect(submittedBody).toMatchObject({
      revision: 8,
      expectedLockVersion: 8,
      expectedDocumentHash: "server-hash-8",
      compositionDocument: {
        pages: [{ layers: [{ type: "future", payload: { preserved: true } }] }],
      },
    });

    // Simulate a fresh editor mount with the same durable owner-scoped store.
    const recovered = await recoverCreatorDocumentPublication(
      storage,
      owner,
      document.id,
    );
    expect(recovered).toEqual(publication);
    expect(storage.getItem(attemptKey)).toBeNull();
    expect(publishRequests).toBe(1);
  }, 20000);
});
