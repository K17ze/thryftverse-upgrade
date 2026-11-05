import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyEnhancement,
  invalidateEnhancementCapabilityCache,
} from "../lib/api/services/mediaEnhancement";

describe("media enhancement cancellation", () => {
  afterEach(() => {
    invalidateEnhancementCapabilityCache();
    vi.unstubAllGlobals();
  });

  it("cancels the server job when the editor cancels during polling", async () => {
    const controller = new AbortController();
    const requests: Array<{ url: string; method: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        requests.push({ url, method });
        if (url.endsWith("/media-enhancement/capabilities")) {
          return new Response(
            JSON.stringify({
              ok: true,
              available: true,
              reason: null,
              policyVersion: "test-policy",
              operations: [
                {
                  id: "op-color-correction",
                  label: "Color correction",
                  description: "Adjust color",
                  type: "color_correction",
                  riskTier: "A",
                },
              ],
              generatedAt: new Date(0).toISOString(),
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/media-enhancement/jobs") && method === "POST") {
          setTimeout(() => controller.abort(), 0);
          return new Response(
            JSON.stringify({
              ok: true,
              jobId: "enh-job-1",
              state: "queued",
              pollIntervalMs: 50,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/media-enhancement/jobs/enh-job-1/cancel")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (init?.signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    await expect(
      applyEnhancement("media-asset-1", "op-color-correction", controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(
      requests.some(
        ({ url, method }) =>
          url.endsWith("/media-enhancement/jobs/enh-job-1/cancel") &&
          method === "POST",
      ),
    ).toBe(true);
  });
});
