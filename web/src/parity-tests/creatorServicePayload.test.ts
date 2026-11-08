import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createCreatorDocument,
  prepareCreatorDocumentForPublication,
  renderCreatorDocumentVideoExport,
  saveCreatorDocument,
  scheduleCreatorDocument,
  type CreatorDocument,
} from "../lib/api/services/creator";
import { fetchLook } from "../lib/api/services/social";

describe("canonical creator service request contract", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("saves the authored snapshot before publication when no cached hash exists", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init });
      return new Response(JSON.stringify({ serverVersion: 8, documentHash: "saved-hash" }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }));
    const document: CreatorDocument = {
      id: "doc-no-hash", type: "look", version: 3, serverVersion: 7,
      status: "draft", collaboratorRole: "owner",
      pages: [{ id: "page-1", layers: [{ id: "text-1", type: "text", payload: { text: "Unsaved edit" } }] }],
      metadata: { title: "Edited title" },
    };

    const prepared = await prepareCreatorDocumentForPublication(document);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.init?.method).toBe("POST");
    expect(new Headers(requests[0]?.init?.headers).get("If-Match")).toBe("7");
    expect(JSON.parse(String(requests[0]?.init?.body))).toMatchObject({
      metadata: { title: "Edited title" },
      pages: [{ layers: [{ payload: { text: "Unsaved edit" } }] }],
    });
    expect(prepared).toMatchObject({ serverVersion: 8, documentHash: "saved-hash", metadata: { title: "Edited title" } });
  });

  it("schedules the just-saved snapshot with its returned version and hash", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init });
      const body = requests.length === 1
        ? { serverVersion: 8, documentHash: "saved-hash" }
        : { ok: true, scheduleId: "schedule-1" };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    const authored: CreatorDocument = {
      id: "doc-schedule", type: "look", version: 3, serverVersion: 7,
      status: "draft", collaboratorRole: "owner", metadata: { title: "My edit" },
      pages: [{ id: "page-1", layers: [{ id: "text-1", type: "text", payload: { text: "My snapshot" } }] }],
    };

    const saved = await prepareCreatorDocumentForPublication(authored);
    await scheduleCreatorDocument(saved, "2026-12-01T12:00:00.000Z", "schedule-key");

    expect(requests).toHaveLength(2);
    expect(requests.map(({ init }) => init?.method)).toEqual(["POST", "POST"]);
    const scheduled = JSON.parse(String(requests[1]?.init?.body));
    expect(scheduled.publishCommand).toMatchObject({
      expectedLockVersion: 8,
      expectedDocumentHash: "saved-hash",
      compositionDocument: {
        metadata: { title: "My edit" },
        pages: [{ layers: [{ payload: { text: "My snapshot" } }] }],
      },
    });
    expect(new Headers(requests[1]?.init?.headers).get("Idempotency-Key")).toBe("schedule-key");
  });

  it("sends real canonical document creation and save payloads without stripping native fields", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        return new Response(
          JSON.stringify({
            documentId: "cd_payload_1",
            serverVersion: 1,
            documentHash: "hash-1",
            headRevision: 1,
            updatedAt: "2026-10-30T10:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );
    const authored = {
      id: "cd_payload_1",
      type: "look" as const,
      version: 3,
      canvas: { aspectRatio: 0.8 },
      pages: [
        {
          id: "page-1",
          layers: [
            {
              id: "media-1",
              type: "media",
              x: 0.4,
              y: 0.6,
              width: 0.7,
              height: 0.6,
              maskRef: "https://cdn.example/mask.png",
              maskFinalizationId: "mask-receipt",
              maskMediaAssetId: "mask-asset",
              keyframes: [
                {
                  id: "kf-1",
                  layerId: "media-1",
                  property: "positionX",
                  timeMs: 300,
                  value: 0.8,
                  easing: "ease-in-out",
                },
              ],
              payload: {
                mediaUri: "https://cdn.example/source.mp4",
                mediaType: "video",
                mediaFinalizationId: "video-receipt",
                mediaAssetId: "video-asset",
                trimStartMs: 500,
                trimEndMs: 4500,
                speedCurve: {
                  easing: "smooth",
                  points: [
                    { id: "start", position: 0, speed: 0.5 },
                    { id: "middle", position: 0.45, speed: 2 },
                    { id: "end", position: 1, speed: 1 },
                  ],
                },
                effects: [
                  { type: "filter", id: "warm", amount: 0.65 },
                  {
                    type: "adjust",
                    brightness: 0.1,
                    contrast: 1.2,
                    saturation: 0.9,
                  },
                ],
                volume: 0.6,
                fadeInMs: 250,
                fadeOutMs: 400,
                rendererExtension: { preserved: true },
              },
            },
            {
              id: "native-unknown",
              type: "native-only-future-layer",
              payload: { nested: { value: 17 } },
            },
            {
              id: "music-1",
              type: "music",
              x: 0.5,
              y: 0.8,
              width: 0.3,
              height: 0.1,
              payload: {
                trackName: "Original track",
                previewUrl: "https://cdn.example/audio.mp3",
                previewFinalizationId: "audio-receipt",
                previewMediaAssetId: "audio-asset",
                volume: 0.45,
                originalVolume: 0.2,
                trimStartMs: 120,
                trimEndMs: 2500,
                fadeInMs: 300,
                fadeOutMs: 450,
              },
            },
          ],
        },
      ],
      metadata: {
        title: "Shared",
        caption: "Keep all fields",
        visibility: "public",
      },
      audioMix: {
        masterVolume: 0.8,
        originalVolume: 0.72,
        trackVolumes: { "music-1": 0.4 },
      },
    };

    const created = await createCreatorDocument(authored);
    const createPayload = JSON.parse(String(requests[0]?.init?.body));
    expect(requests[0]?.url).toContain("/creator/documents");
    expect(createPayload.pages[0].layers[0]).toMatchObject({
      maskFinalizationId: "mask-receipt",
      keyframes: [{ property: "positionX", value: 0.8 }],
      payload: {
        trimStartMs: 500,
        trimEndMs: 4500,
        speedCurve: {
          points: [{ speed: 0.5 }, { position: 0.45, speed: 2 }, { speed: 1 }],
        },
        effects: [
          { type: "filter", id: "warm", amount: 0.65 },
          { type: "adjust", brightness: 0.1 },
        ],
        volume: 0.6,
        fadeInMs: 250,
        fadeOutMs: 400,
        rendererExtension: { preserved: true },
      },
    });
    expect(createPayload.pages[0].layers[1]).toEqual(
      authored.pages[0]!.layers[1],
    );
    expect(createPayload.pages[0].layers[2]).toEqual(
      authored.pages[0]!.layers[2],
    );
    expect(createPayload.audioMix).toEqual(authored.audioMix);

    const serverDocument: CreatorDocument = {
      ...authored,
      ...created,
      serverVersion: 1,
      status: "draft",
      collaboratorRole: "owner",
    };
    await saveCreatorDocument(serverDocument, 1);
    const saveRequest = requests[1]!;
    const savePayload = JSON.parse(String(saveRequest.init?.body));
    expect(new Headers(saveRequest.init?.headers).get("If-Match")).toBe("1");
    expect(savePayload.pages[0].layers).toEqual(authored.pages[0]!.layers);
    expect(savePayload.audioMix).toEqual({
      masterVolume: 0.8,
      originalVolume: 0.72,
      trackVolumes: { "music-1": 0.4 },
    });
    expect(savePayload).not.toHaveProperty("serverVersion");
  });

  it("maps server-owned look media identity for public credential inspection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              look: {
                id: "look-public-1",
                creatorId: "creator-1",
                title: "Look",
                mediaUrl: "https://cdn.example/look.jpg",
                mediaAssetId: "media-asset-server-issued",
                compositionDocument: { pages: [] },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    const look = await fetchLook("look-public-1");
    expect(look?.mediaAssetId).toBe("media-asset-server-issued");
    expect(look?.compositionDocument).toEqual({ pages: [] });
  });

  it("requests an authenticated saved-document video export without client media URLs", async () => {
    let requestUrl = "";
    let requestInit: RequestInit | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requestUrl = String(input);
        requestInit = init;
        return new Response(new Blob(["mp4"]), {
          status: 200,
          headers: { "Content-Type": "video/mp4" },
        });
      }),
    );
    const result = await renderCreatorDocumentVideoExport("doc-export-1");
    expect(requestUrl).toContain(
      "/creator/documents/doc-export-1/exports?format=video",
    );
    expect(requestInit?.cache).toBe("no-store");
    expect(requestInit?.body).toBeUndefined();
    expect(result.headers.get("content-type")).toBe("video/mp4");
  });
});
