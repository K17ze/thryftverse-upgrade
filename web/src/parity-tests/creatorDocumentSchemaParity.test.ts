import { describe, expect, it } from "vitest";
// Two-surface schema parity gate. The web document validator
// (web/src/lib/creator/document.ts) is a deliberate port of the native
// composition schema — web cannot import the native module into its bundle,
// so the port is kept honest by running every contract fixture through BOTH
// schemas and requiring identical accept/reject verdicts. A capability added
// on native (a new enum member, a new payload field, a new bound) fails here
// on the same commit that adds it there, instead of surfacing months later
// as a dropped draft or a rejected publish.
import { CreatorDocumentSchema as WebCreatorDocumentSchema } from "../lib/creator/document";
import { CreatorDocumentSchema as NativeCreatorDocumentSchema } from "../../../frontend/src/creator/core/projectStore/composition/document";

type MutableDoc = Record<string, unknown>;

/** Minimal document every layer fixture hangs off. */
function baseDocument(): MutableDoc {
  return {
    id: "doc_parity",
    type: "poster",
    version: 1,
    canvas: {
      aspectRatio: 0.8,
      background: { type: "color", value: "#1a1a1a" },
    },
    pages: [
      {
        id: "page_1",
        durationMs: 5000,
        layers: [],
      },
    ],
    metadata: { caption: "", title: "" },
    updatedAt: "2026-11-11T00:00:00.000Z",
  };
}

function withLayer(payload: Record<string, unknown>, layerExtra: Record<string, unknown> = {}): MutableDoc {
  const doc = baseDocument();
  (doc.pages as MutableDoc[])[0].layers = [
    {
      id: "layer_1",
      type: "media",
      x: 0.5,
      y: 0.5,
      width: 0.8,
      height: 0.8,
      payload: { mediaUri: "https://cdn.example.com/clip.mp4", mediaType: "video", ...payload },
      ...layerExtra,
    },
  ];
  return doc;
}

function withTextLayer(payload: Record<string, unknown>): MutableDoc {
  const doc = baseDocument();
  (doc.pages as MutableDoc[])[0].layers = [
    {
      id: "layer_text",
      type: "text",
      payload: { text: "hello", ...payload },
    },
  ];
  return doc;
}

interface CorpusCase {
  name: string;
  doc: () => MutableDoc;
}

const cases: CorpusCase[] = [
  { name: "minimal valid document", doc: baseDocument },
  {
    name: "canvas chromeTheme + fps",
    doc: () => {
      const doc = baseDocument();
      (doc.canvas as MutableDoc).chromeTheme = "light";
      (doc.canvas as MutableDoc).fps = 30;
      return doc;
    },
  },
  {
    name: "page transitionDurationMs override",
    doc: () => {
      const doc = baseDocument();
      const page = (doc.pages as MutableDoc[])[0];
      page.transitionId = "fade";
      page.transitionDurationMs = 400;
      return doc;
    },
  },
  {
    name: "metadata activePageIndex + playheadMs",
    doc: () => {
      const doc = baseDocument();
      (doc.metadata as MutableDoc).activePageIndex = 0;
      (doc.metadata as MutableDoc).playheadMs = 1200;
      return doc;
    },
  },
  {
    name: "keyframes: split-axis positionX/positionY tracks",
    doc: () =>
      withLayer({}, {
        keyframes: [
          { id: "k1", layerId: "layer_1", property: "positionX", timeMs: 0, value: 0.2, easing: "linear" },
          { id: "k2", layerId: "layer_1", property: "positionY", timeMs: 500, value: 0.7, easing: "ease-out" },
          { id: "k3", layerId: "layer_1", property: "position", timeMs: 900, value: 0.5, easing: "spring" },
        ],
      }),
  },
  {
    name: "speedCurve point at FREEZE_SPEED (0.01) — authored hold",
    doc: () =>
      withLayer({
        speedCurve: {
          points: [
            { id: "p1", position: 0, speed: 0.01 },
            { id: "p2", position: 1, speed: 4 },
          ],
          easing: "smooth",
        },
      }),
  },
  {
    name: "media greenScreen recipe + background receipts",
    doc: () =>
      withLayer({
        greenScreen: {
          backgroundUri: "https://cdn.example.com/bg.jpg",
          keyColor: "#00ff00",
          tolerance: 0.4,
          feather: 0.1,
          despill: 0.5,
        },
        greenScreenBackgroundFinalizationId: "fin_bg",
        greenScreenBackgroundMediaAssetId: "asset_bg",
      }),
  },
  {
    name: "media motionEffect + gridLayout",
    doc: () =>
      withLayer({
        motionEffect: { id: "ken-burns", intensity: 0.6 },
        gridLayout: { size: 3, introMs: 800 },
      }),
  },
  {
    name: "media vibrance + grain adjust fields and curves recipe node",
    doc: () =>
      withLayer({
        effects: [
          { type: "adjust", vibrance: 0.3, grain: 0.2 },
          {
            // `curves` is recipe-only — it lives inside a filter node's
            // recipe array, never as a top-level effect node.
            type: "filter",
            id: "custom-grade",
            amount: 1,
            recipe: [
              {
                type: "curves",
                master: [
                  [0, 0],
                  [1, 1],
                ],
              },
            ],
          },
        ],
      }),
  },
  {
    name: "out-of-bounds gridLayout degrades via .catch on both schemas",
    doc: () => withLayer({ gridLayout: { size: 9 } }),
  },
  {
    name: "unknown textTreatment degrades via .catch, layer survives",
    doc: () => withTextLayer({ textTreatment: "treatmentFromFutureBuild" }),
  },
  {
    name: "unknown textAnimation degrades via .catch, layer survives",
    doc: () => withTextLayer({ textAnimation: "animFromFutureBuild" }),
  },
  {
    name: "isEmojiSticker text layer",
    doc: () => withTextLayer({ text: "🔥", isEmojiSticker: true }),
  },
  {
    name: "time layer authored label",
    doc: () => {
      const doc = baseDocument();
      (doc.pages as MutableDoc[])[0].layers = [
        { id: "layer_time", type: "time", payload: { label: "9:41 PM" } },
      ];
      return doc;
    },
  },
  {
    name: "music layer receipts + ducking + originalVolume",
    doc: () => {
      const doc = baseDocument();
      (doc.pages as MutableDoc[])[0].layers = [
        {
          id: "layer_music",
          type: "music",
          payload: {
            trackName: "Midnight",
            artistName: "Someone",
            previewUrl: "https://cdn.example.com/track.mp3",
            previewFinalizationId: "fin_prev",
            previewMediaAssetId: "asset_prev",
            artworkFinalizationId: "fin_art",
            artworkMediaAssetId: "asset_art",
            originalVolume: 0.4,
            duckingEnabled: true,
            duckingLevel: 0.2,
          },
        },
      ];
      return doc;
    },
  },
  {
    name: "draw stroke with the extended tool vocabulary",
    doc: () => {
      const doc = baseDocument();
      (doc.pages as MutableDoc[])[0].layers = [
        {
          id: "layer_draw",
          type: "draw",
          payload: {
            strokes: [
              { points: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }], tool: "electricity", color: "#fff" },
              { points: [{ x: 0.2, y: 0.2 }], tool: "pixelate" },
              { points: [{ x: 0.3, y: 0.3 }], tool: "glow" },
            ],
          },
        },
      ];
      return doc;
    },
  },
  {
    name: "adjustment layer with vibrance + grain effect fields",
    doc: () => {
      const doc = baseDocument();
      (doc.pages as MutableDoc[])[0].layers = [
        {
          id: "layer_adj",
          type: "adjustment",
          payload: { effects: [{ type: "adjust", vibrance: -0.2, grain: 0.5 }], scope: "all" },
        },
      ];
      return doc;
    },
  },
];

const rejectedCases: CorpusCase[] = [
  {
    name: "scalar speed below SPEED_MIN rejected (0.1 < 0.25)",
    doc: () => withLayer({ speed: 0.1 }),
  },
  {
    name: "speedCurve point below FREEZE_SPEED rejected (0 < 0.01)",
    doc: () =>
      withLayer({
        speedCurve: { points: [{ id: "p", position: 0.5, speed: 0 }], easing: "linear" },
      }),
  },
  {
    name: "unknown keyframe property rejected",
    doc: () =>
      withLayer({}, {
        keyframes: [
          { id: "k", layerId: "layer_1", property: "colour", timeMs: 0, value: 1, easing: "linear" },
        ],
      }),
  },
  {
    name: "transitionDurationMs above bound rejected (5000 > 2000)",
    doc: () => {
      const doc = baseDocument();
      (doc.pages as MutableDoc[])[0].transitionDurationMs = 5000;
      return doc;
    },
  },
  {
    name: "chromeTheme outside enum rejected",
    doc: () => {
      const doc = baseDocument();
      (doc.canvas as MutableDoc).chromeTheme = "sepia";
      return doc;
    },
  },
  {
    name: "unknown draw tool rejected",
    doc: () => {
      const doc = baseDocument();
      (doc.pages as MutableDoc[])[0].layers = [
        {
          id: "layer_draw",
          type: "draw",
          payload: {
            strokes: [{ points: [{ x: 0, y: 0 }], tool: "laserPointer" }],
          },
        },
      ];
      return doc;
    },
  },
  {
    name: "unknown effect node type rejected (no .catch on the effects array)",
    doc: () => withLayer({ effects: [{ type: "warp", amount: 1 }] }),
  },
  {
    name: "eleven pages rejected",
    doc: () => {
      const doc = baseDocument();
      doc.pages = Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, layers: [] }));
      return doc;
    },
  },
  {
    name: "media layer missing mediaUri rejected",
    doc: () => {
      const doc = withLayer({});
      const layer = (doc.pages as MutableDoc[])[0].layers as MutableDoc[];
      delete (layer[0].payload as MutableDoc).mediaUri;
      return doc;
    },
  },
];

describe("creator document schema parity (web port vs native composition)", () => {
  for (const c of cases) {
    it(`accepts parity: ${c.name}`, () => {
      const doc = c.doc();
      const web = WebCreatorDocumentSchema.safeParse(doc);
      const native = NativeCreatorDocumentSchema.safeParse(doc);
      expect(
        web.success,
        `web verdict ${web.success} vs native ${native.success} — ` +
          (web.success ? "" : `web error: ${web.error?.message}`),
      ).toBe(native.success);
      expect(native.success, `native rejected: ${native.success ? "" : native.error?.message}`).toBe(true);
    });
  }

  for (const c of rejectedCases) {
    it(`rejects parity: ${c.name}`, () => {
      const doc = c.doc();
      const web = WebCreatorDocumentSchema.safeParse(doc);
      const native = NativeCreatorDocumentSchema.safeParse(doc);
      expect(web.success).toBe(false);
      expect(native.success).toBe(false);
    });
  }
});
