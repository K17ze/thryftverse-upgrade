import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";

const exportService = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock("../services/creatorDocumentVideoExport.js", () => ({
  renderCreatorDocumentVideoExport: exportService.render,
}));

import { registerCreatorDocumentRoutes } from "../routes/creatorDocuments.js";

type Handler = (request: FastifyRequest, reply: FastifyReply) => unknown;

function getExportHandler() {
  const handlers = new Map<string, Handler>();
  const app = {
    get(path: string, handler: Handler) {
      handlers.set(path, handler);
    },
    post() {},
    put() {},
    delete() {},
    patch() {},
    log: { error: vi.fn() },
  } as unknown as FastifyInstance;
  registerCreatorDocumentRoutes({
    app,
    db: {} as Pool,
    resolveAuthenticatedUserId: () => "creator-1",
  });
  const handler = handlers.get("/creator/documents/:documentId/exports");
  if (!handler) throw new Error("Video export route was not registered");
  return handler;
}

describe("creator video export HTTP adapter", () => {
  beforeEach(() => exportService.render.mockReset());

  it("returns a no-store inline MP4 from the saved-document renderer", async () => {
    const buffer = Buffer.from("rendered-mp4");
    exportService.render.mockResolvedValue({
      ok: true,
      buffer,
      contentType: "video/mp4",
      durationMs: 4200,
    });
    const handler = getExportHandler();
    const request = {
      params: { documentId: "doc-1" },
      query: { format: "video" },
      authUser: { role: "creator" },
      raw: { once: vi.fn(), off: vi.fn() },
    } as unknown as FastifyRequest;
    const response = {
      status: 0,
      headers: new Map<string, string>(),
      contentType: "",
      body: undefined as unknown,
    };
    const reply = {
      raw: { once: vi.fn(), off: vi.fn(), writableEnded: false },
      code(status: number) {
        response.status = status;
        return this;
      },
      header(name: string, value: string) {
        response.headers.set(name, value);
        return this;
      },
      type(value: string) {
        response.contentType = value;
        return this;
      },
      send(value: unknown) {
        response.body = value;
        return this;
      },
    } as unknown as FastifyReply;

    await handler(request, reply);
    expect(exportService.render).toHaveBeenCalledWith({
      db: expect.any(Object),
      documentId: "doc-1",
      actorUserId: "creator-1",
      isAdmin: false,
      signal: expect.any(AbortSignal),
    });
    expect(response).toMatchObject({
      status: 200,
      contentType: "video/mp4",
      body: buffer,
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toBe(
      'inline; filename="creator-export.mp4"',
    );
    expect(response.headers.get("x-video-duration-ms")).toBe("4200");
  });

  it("keeps receipt/readiness errors typed instead of returning an empty video", async () => {
    exportService.render.mockResolvedValue({
      ok: false,
      status: 422,
      error: "Media is not ready",
      code: "MEDIA_RECEIPT_MISMATCH",
    });
    const handler = getExportHandler();
    const request = {
      params: { documentId: "doc-1" },
      query: { format: "video" },
      raw: { once: vi.fn(), off: vi.fn() },
    } as unknown as FastifyRequest;
    const response = { status: 0, payload: undefined as unknown };
    const reply = {
      raw: { once: vi.fn(), off: vi.fn(), writableEnded: false },
      code(status: number) {
        response.status = status;
        return this;
      },
    } as unknown as FastifyReply;
    response.payload = await handler(request, reply);
    expect(response).toEqual({
      status: 422,
      payload: {
        ok: false,
        error: "Media is not ready",
        code: "MEDIA_RECEIPT_MISMATCH",
      },
    });
  });

  it("wires client disconnect cancellation to the renderer signal", async () => {
    exportService.render.mockResolvedValue({
      ok: true,
      buffer: Buffer.from("rendered-mp4"),
      contentType: "video/mp4",
      durationMs: 1000,
    });
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const request = {
      params: { documentId: "doc-1" },
      query: { format: "video" },
      raw: {
        once: (event: string, handler: (...args: unknown[]) => void) => handlers.set(`request:${event}`, handler),
        off: vi.fn(),
      },
    } as unknown as FastifyRequest;
    const handler = getExportHandler();
    const reply = {
      raw: {
        once: (event: string, callback: (...args: unknown[]) => void) => handlers.set(`reply:${event}`, callback),
        off: vi.fn(),
        writableEnded: false,
      },
      code: () => reply,
      header: () => reply,
      type: () => reply,
      send: () => reply,
    } as unknown as FastifyReply;
    await handler(request, reply);
    const signal = exportService.render.mock.calls[0]?.[0]?.signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    handlers.get("request:aborted")?.();
    expect(signal.aborted).toBe(true);
  });
});
