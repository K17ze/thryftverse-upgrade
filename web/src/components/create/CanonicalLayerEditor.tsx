"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Dispatch, SetStateAction } from "react";
import type { CreatorDocument } from "@/lib/api/services/creator";
import { fetchListingById, fetchListings } from "@/lib/api/services/listings";
import { uploadMediaFile } from "@/lib/api/services/uploads";
import { parseApiError } from "@/lib/api/http";
import { useToast } from "@/components/ui/Toast";
import {
  CREATOR_FILTER_CATALOG,
} from "../../../../packages/domain/creatorCatalogs";
import { CREATOR_CREATIVE_EFFECTS, buildCreatorCreativeEffect } from "@/lib/creator/creativeEffectRecipes";
import { CanonicalDrawingControls } from "./CanonicalDrawingControls";
import { CanonicalTextLayerControls } from "./CanonicalTextLayerControls";
import { CanonicalStickerControls } from "./CanonicalStickerControls";

const CREATOR_ADJUSTMENT_OPTIONS = [
  { id: "exposure", label: "Exposure", min: -1, max: 1, initial: 0 },
  { id: "contrast", label: "Contrast", min: -1, max: 1, initial: 0 },
  { id: "highlights", label: "Highlights", min: -1, max: 1, initial: 0 },
  { id: "shadows", label: "Shadows", min: -1, max: 1, initial: 0 },
  { id: "saturation", label: "Saturation", min: -1, max: 1, initial: 0 },
  { id: "temperature", label: "Temperature", min: -1, max: 1, initial: 0 },
  { id: "tint", label: "Tint", min: -1, max: 1, initial: 0 },
  { id: "fade", label: "Fade", min: 0, max: 1, initial: 0 },
  { id: "vignette", label: "Vignette", min: 0, max: 1, initial: 0 },
  { id: "sharpness", label: "Sharpness", min: 0, max: 1, initial: 0 },
] as const;

type LayerAtPage = {
  pageIndex: number;
  layer: CreatorDocument["pages"][number]["layers"][number];
};

export function CanonicalLayerEditor({
  document,
  setDocument,
  targetPageIndex,
  onTargetPageIndexChange,
}: {
  document: CreatorDocument;
  setDocument: Dispatch<SetStateAction<CreatorDocument>>;
  targetPageIndex: number;
  onTargetPageIndexChange: (pageIndex: number) => void;
}) {
  const [listingSearch, setListingSearch] = useState("");
  const [selectedListingId, setSelectedListingId] = useState<string | null>(
    null,
  );
  const [uploadingMaskFor, setUploadingMaskFor] = useState<string | null>(null);
  const { show } = useToast();
  const listingQuery = useQuery({
    queryKey: ["creator-product-search", listingSearch],
    queryFn: ({ signal }) =>
      fetchListings({ q: listingSearch.trim(), limit: 6 }, signal),
    enabled: listingSearch.trim().length >= 2 && selectedListingId === null,
    staleTime: 10_000,
  });
  const layers: LayerAtPage[] = document.pages.flatMap((page, pageIndex) =>
    page.layers.map((layer) => ({ pageIndex, layer })),
  );

  const updateLayer = (
    pageIndex: number,
    layerId: string,
    patch: Record<string, unknown>,
  ) =>
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.map((page, index) =>
        index !== pageIndex
          ? page
          : {
              ...page,
              layers: page.layers.map((layer) =>
                layer.id !== layerId ? layer : { ...layer, ...patch },
              ),
            },
      ),
    }));
  const updatePayload = (
    pageIndex: number,
    layerId: string,
    patch: Record<string, unknown>,
  ) =>
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.map((page, index) =>
        index !== pageIndex
          ? page
          : {
              ...page,
              layers: page.layers.map((layer) =>
                layer.id !== layerId
                  ? layer
                  : {
                      ...layer,
                      payload: { ...(layer.payload ?? {}), ...patch },
                    },
              ),
            },
      ),
    }));
  const addLayer = (
    pageIndex: number,
    type: string,
    payload: Record<string, unknown>,
    geometry: Record<string, number> = {},
  ) => {
    const id = `${type}_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
    setDocument((doc) => ({
      ...doc,
      pages: doc.pages.map((page, index) =>
        index !== pageIndex
          ? page
          : {
              ...page,
              layers: [
                ...page.layers,
                {
                  id,
                  type,
                  x: 0.5,
                  y: 0.5,
                  width: 0.25,
                  height: 0.15,
                  scale: 1,
                  rotation: 0,
                  zIndex: page.layers.length,
                  opacity: 1,
                  ...geometry,
                  payload,
                },
              ],
            },
      ),
    }));
  };

  const addProductTag = async () => {
    if (!selectedListingId) return;
    try {
      const listing = await fetchListingById(selectedListingId);
      if (!listing) {
        show("That item is no longer available.", "error");
        return;
      }
      addLayer(targetPageIndex, "product", {
        listingId: listing.id,
        snapshotTitle: listing.title,
        snapshotPriceGbp: listing.price,
        availability: listing.isSold ? "sold" : "active",
      });
      setSelectedListingId(null);
      setListingSearch("");
    } catch (error) {
      show(parseApiError(error, "Couldn’t load that item").message, "error");
    }
  };

  const attachMask = async (file: File, entry: LayerAtPage) => {
    setUploadingMaskFor(entry.layer.id);
    try {
      const receipt = await uploadMediaFile(file, "poster");
      updateLayer(entry.pageIndex, entry.layer.id, {
        maskRef: receipt.publicUrl,
        maskFinalizationId: receipt.finalizationId,
        maskMediaAssetId: receipt.mediaAssetId,
      });
      show("Mask attached", "success");
    } catch (error) {
      show(parseApiError(error, "Couldn’t upload that mask").message, "error");
    } finally {
      setUploadingMaskFor(null);
    }
  };

  return (
    <section className="mt-8 border-t border-border-subtle pt-5">
      <h2 className="text-body font-semibold">Layers</h2>
      <p className="mt-1 text-caption text-text-secondary">
        Add and place text, stickers, item tags, drawings, masks, and animation
        on any frame. Other layers remain intact when you edit this document.
      </p>
      <label className="mt-3 block text-meta">
        Add to frame
        <select
          value={targetPageIndex}
          onChange={(event) => onTargetPageIndexChange(Number(event.target.value))}
          className="ml-2 rounded border border-border bg-input px-2 py-1"
        >
          {document.pages.map((page, index) => (
            <option key={page.id} value={index}>
              Frame {index + 1}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-meta">
            Find an item
            <input
              value={listingSearch}
              onChange={(event) => {
                setListingSearch(event.target.value);
                setSelectedListingId(null);
              }}
              aria-label="Find an item to tag"
              placeholder="Search item title or brand"
              className="mt-1 w-full rounded border border-border bg-input px-2 py-2 text-caption"
            />
          </label>
          {selectedListingId ? (
            <p className="mt-2 text-caption">
              Item selected{" "}
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => setSelectedListingId(null)}
              >
                Change
              </button>
              <button
                type="button"
                className="ml-3 font-semibold underline"
                onClick={() => void addProductTag()}
              >
                Add item tag
              </button>
            </p>
          ) : (
            <ul className="mt-1">
              {(listingQuery.data?.items ?? [])
                .filter((item) => item.status === "active" && !item.isSold)
                .map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="min-h-10 w-full px-2 text-left text-caption hover:bg-surface-alt"
                      onClick={() => setSelectedListingId(item.id)}
                    >
                      {item.title} · £{item.price.toFixed(2)}
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </div>
      <CanonicalStickerControls
        pageIndex={targetPageIndex}
        addLayer={addLayer}
        canAddPhotoOverlay={(document.pages[targetPageIndex]?.layers ?? []).some((layer) => layer.type === "media" && layer.payload?.mediaType === "image") && !(document.pages[targetPageIndex]?.layers ?? []).some((layer) => layer.type === "media" && layer.payload?.mediaType === "video")}
      />
      <CanonicalDrawingControls pageIndex={targetPageIndex} layers={document.pages[targetPageIndex]?.layers ?? []} addLayer={addLayer} />
      <div className="mt-5 space-y-3">
        {layers.map(({ pageIndex, layer }) => {
          const keyframes = Array.isArray(layer.keyframes)
            ? (layer.keyframes as Array<Record<string, unknown>>)
            : [];
          const isVideo =
            layer.type === "media" && layer.payload?.mediaType === "video";
          const speedCurve = layer.payload?.speedCurve as
            | { easing?: string; points?: Array<Record<string, unknown>> }
            | undefined;
          const points = speedCurve?.points?.length
            ? speedCurve.points
            : [
                { id: `${layer.id}_start`, position: 0, speed: 1 },
                { id: `${layer.id}_end`, position: 1, speed: 1 },
              ];
          const effects = Array.isArray(layer.payload?.effects)
            ? (layer.payload.effects as Array<Record<string, unknown>>)
            : [];
          const adjustmentIndex = effects.findIndex(
            (effect) => effect.type === "adjust",
          );
          const adjustment = (
            adjustmentIndex >= 0 ? effects[adjustmentIndex] : {}
          ) as Record<string, unknown>;
          const filterIndex = effects.findIndex(
            (effect) => effect.type === "filter",
          );
          const filter = (
            filterIndex >= 0 ? effects[filterIndex] : {}
          ) as Record<string, unknown>;
          const setFilter = (id: string, amount: number) => {
            const next = [...effects];
            const creativeRecipe = buildCreatorCreativeEffect(id, amount);
            const filterNode = creativeRecipe ?? { type: "filter", id, amount };
            if (id === "normal") {
              if (filterIndex >= 0) next.splice(filterIndex, 1);
            } else if (filterIndex < 0) {
              next.push(filterNode);
            } else if (creativeRecipe) {
              next[filterIndex] = creativeRecipe;
            } else {
              const namedFilter: Record<string, unknown> = { ...filter, type: "filter", id, amount };
              delete namedFilter["recipe"];
              next[filterIndex] = namedFilter;
            }
            updatePayload(pageIndex, layer.id, { effects: next });
          };
          const setAdjustment = (
            property: "exposure" | "contrast" | "highlights" | "shadows" | "saturation" | "temperature" | "tint" | "fade" | "vignette" | "sharpness",
            value: number,
          ) => {
            const next = [...effects];
            if (adjustmentIndex < 0)
              next.push({
                type: "adjust",
                exposure: 0,
                contrast: 0,
                highlights: 0,
                shadows: 0,
                saturation: 0,
                temperature: 0,
                tint: 0,
                fade: 0,
                vignette: 0,
                sharpness: 0,
                [property]: value,
              });
            else next[adjustmentIndex] = { ...adjustment, [property]: value };
            updatePayload(pageIndex, layer.id, { effects: next });
          };
          return (
            <details
              key={`${document.pages[pageIndex]?.id}:${layer.id}`}
              className="rounded-md border border-border-subtle p-3"
            >
              <summary className="cursor-pointer text-caption font-semibold">
                Frame {pageIndex + 1} · {layer.type}
              </summary>
              {layer.type === "text" ? (
                <CanonicalTextLayerControls
                  payload={(layer.payload ?? {}) as Record<string, unknown>}
                  update={(patch) => updatePayload(pageIndex, layer.id, patch)}
                />
              ) : null}
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(
                  [
                    "x",
                    "y",
                    "width",
                    "height",
                    "scale",
                    "rotation",
                    "opacity",
                  ] as const
                ).map((property) => {
                  const scalePercent = [
                    "x",
                    "y",
                    "width",
                    "height",
                    "scale",
                    "opacity",
                  ].includes(property);
                  const rawValue =
                    typeof layer[property] === "number"
                      ? (layer[property] as number)
                      : property === "width" || property === "height"
                        ? 0.4
                        : property === "x" || property === "y"
                          ? 0.5
                          : 1;
                  const label =
                    property === "x"
                      ? "Horizontal position (%)"
                      : property === "y"
                        ? "Vertical position (%)"
                        : property === "width"
                          ? "Width (%)"
                          : property === "height"
                            ? "Height (%)"
                            : property === "scale"
                              ? "Scale (%)"
                              : property === "opacity"
                                ? "Opacity (%)"
                                : "Rotation (degrees)";
                  return (
                    <label key={property} className="text-meta">
                      {label}
                      <input
                        type="number"
                        step={property === "rotation" ? 1 : 1}
                        value={
                          Math.round(
                            (scalePercent ? rawValue * 100 : rawValue) * 100,
                          ) / 100
                        }
                        onChange={(event) =>
                          updateLayer(pageIndex, layer.id, {
                            [property]: scalePercent
                              ? Number(event.target.value) / 100
                              : Number(event.target.value),
                          })
                        }
                        className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                      />
                    </label>
                  );
                })}
              </div>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-meta">Animation</span>
                <button
                  type="button"
                  className="text-meta underline"
                  onClick={() =>
                    updateLayer(pageIndex, layer.id, {
                      keyframes: [
                        ...keyframes,
                        {
                          id: `kf_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
                          layerId: layer.id,
                          property: "positionX",
                          timeMs: 0,
                          value: Number(layer.x ?? 0.5),
                          easing: "linear",
                        },
                      ],
                    })
                  }
                >
                  Add keyframe
                </button>
              </div>
              {keyframes.map((keyframe, index) => (
                <div
                  key={String(keyframe.id)}
                  className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4"
                >
                  <label className="text-meta">
                    Property
                    <select
                      value={String(keyframe.property ?? "positionX")}
                      onChange={(event) => {
                        const next = [...keyframes];
                        next[index] = {
                          ...keyframe,
                          property: event.target.value,
                        };
                        updateLayer(pageIndex, layer.id, { keyframes: next });
                      }}
                      className="mt-1 w-full rounded border border-border bg-input px-1 py-1"
                    >
                      <option value="positionX">Horizontal position</option>
                      <option value="positionY">Vertical position</option>
                      <option value="position">Position</option>
                      <option value="scale">Scale</option>
                      <option value="rotation">Rotation</option>
                      <option value="opacity">Opacity</option>
                    </select>
                  </label>
                  <label className="text-meta">
                    Time (seconds)
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={Number(keyframe.timeMs ?? 0) / 1000}
                      onChange={(event) => {
                        const next = [...keyframes];
                        next[index] = {
                          ...keyframe,
                          timeMs: Math.max(
                            0,
                            Number(event.target.value) * 1000 || 0,
                          ),
                        };
                        updateLayer(pageIndex, layer.id, { keyframes: next });
                      }}
                      className="mt-1 w-full rounded border border-border bg-input px-1 py-1"
                    />
                  </label>
                  <label className="text-meta">
                    Value
                    <input
                      type="number"
                      step="0.01"
                      value={Number(keyframe.value ?? 0)}
                      onChange={(event) => {
                        const next = [...keyframes];
                        next[index] = {
                          ...keyframe,
                          value: Number(event.target.value) || 0,
                        };
                        updateLayer(pageIndex, layer.id, { keyframes: next });
                      }}
                      className="mt-1 w-full rounded border border-border bg-input px-1 py-1"
                    />
                  </label>
                  <label className="text-meta">
                    Motion
                    <select
                      value={String(keyframe.easing ?? "linear")}
                      onChange={(event) => {
                        const next = [...keyframes];
                        next[index] = {
                          ...keyframe,
                          easing: event.target.value,
                        };
                        updateLayer(pageIndex, layer.id, { keyframes: next });
                      }}
                      className="mt-1 w-full rounded border border-border bg-input px-1 py-1"
                    >
                      <option value="linear">Linear</option>
                      <option value="ease-in">Ease in</option>
                      <option value="ease-out">Ease out</option>
                      <option value="ease-in-out">Ease in and out</option>
                      <option value="spring">Spring</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="text-meta underline sm:col-span-4 sm:justify-self-end"
                    onClick={() =>
                      updateLayer(pageIndex, layer.id, {
                        keyframes: keyframes.filter(
                          (_, keyframeIndex) => keyframeIndex !== index,
                        ),
                      })
                    }
                  >
                    Remove keyframe
                  </button>
                </div>
              ))}
              {layer.type === "media" ? (
                <label className="mt-3 block text-meta">
                  Add an alpha mask
                  <input
                    type="file"
                    accept="image/png"
                    disabled={uploadingMaskFor === layer.id}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void attachMask(file, { pageIndex, layer });
                    }}
                    className="mt-1 block w-full text-caption"
                  />
                  {uploadingMaskFor === layer.id ? (
                    <span role="status">Uploading mask…</span>
                  ) : null}
                </label>
              ) : null}
              {isVideo ? (
                <div className="mt-4 border-t border-border-subtle pt-3">
                  <h4 className="text-caption font-medium">Video</h4>
                  <video
                    controls
                    preload="metadata"
                    src={
                      typeof layer.payload?.mediaUri === "string"
                        ? layer.payload.mediaUri
                        : undefined
                    }
                    className="mt-2 max-h-64 w-full rounded bg-black"
                  />
                  <p className="mt-1 text-meta text-text-muted">
                    Source preview. Saved edits are applied to the published
                    video.
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="text-meta">
                      Start (seconds)
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        value={Number(layer.payload?.trimStartMs ?? 0) / 1000}
                        onChange={(event) =>
                          updatePayload(pageIndex, layer.id, {
                            trimStartMs: Math.max(
                              0,
                              Number(event.target.value) * 1000 || 0,
                            ),
                          })
                        }
                        className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                      />
                    </label>
                    <label className="text-meta">
                      End (seconds)
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        value={
                          Number(
                            layer.payload?.trimEndMs ??
                              layer.payload?.videoDurationMs ??
                              0,
                          ) / 1000
                        }
                        onChange={(event) =>
                          updatePayload(pageIndex, layer.id, {
                            trimEndMs: Math.max(
                              0,
                              Number(event.target.value) * 1000 || 0,
                            ),
                          })
                        }
                        className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                      />
                    </label>
                    <label className="text-meta">
                      Start speed
                      <input
                        type="range"
                        min={0.25}
                        max={4}
                        step={0.05}
                        value={Number(points[0]?.speed ?? 1)}
                        onChange={(event) => {
                          const next = [...points];
                          next[0] = {
                            ...next[0],
                            position: 0,
                            speed: Number(event.target.value),
                          };
                          updatePayload(pageIndex, layer.id, {
                            speedCurve: {
                              easing: speedCurve?.easing ?? "linear",
                              points: next,
                            },
                          });
                        }}
                        className="mt-2 w-full"
                      />
                    </label>
                    <label className="text-meta">
                      End speed
                      <input
                        type="range"
                        min={0.25}
                        max={4}
                        step={0.05}
                        value={Number(points[points.length - 1]?.speed ?? 1)}
                        onChange={(event) => {
                          const next = [...points];
                          next[next.length - 1] = {
                            ...next[next.length - 1],
                            position: 1,
                            speed: Number(event.target.value),
                          };
                          updatePayload(pageIndex, layer.id, {
                            speedCurve: {
                              easing: speedCurve?.easing ?? "linear",
                              points: next,
                            },
                          });
                        }}
                        className="mt-2 w-full"
                      />
                    </label>
                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between">
                        <span className="text-meta">Speed curve points</span>
                        <button
                          type="button"
                          className="text-meta underline"
                          onClick={() => {
                            const middle = {
                              id: `speed_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
                              position: 0.5,
                              speed: 1,
                            };
                            const next = [...points, middle].sort(
                              (a, b) =>
                                Number(a.position ?? 0) -
                                Number(b.position ?? 0),
                            );
                            updatePayload(pageIndex, layer.id, {
                              speedCurve: {
                                easing: speedCurve?.easing ?? "linear",
                                points: next,
                              },
                            });
                          }}
                        >
                          Add curve point
                        </button>
                      </div>
                      {points.map((point, pointIndex) => (
                        <div
                          key={String(point.id ?? pointIndex)}
                          className="mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2"
                        >
                          <label className="text-meta">
                            Clip position (%)
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              disabled={
                                pointIndex === 0 ||
                                pointIndex === points.length - 1
                              }
                              value={Math.round(
                                Number(point.position ?? 0) * 100,
                              )}
                              onChange={(event) => {
                                const next = [...points];
                                next[pointIndex] = {
                                  ...point,
                                  position: Math.min(
                                    0.999,
                                    Math.max(
                                      0.001,
                                      Number(event.target.value) / 100,
                                    ),
                                  ),
                                };
                                next.sort(
                                  (a, b) =>
                                    Number(a.position ?? 0) -
                                    Number(b.position ?? 0),
                                );
                                updatePayload(pageIndex, layer.id, {
                                  speedCurve: {
                                    easing: speedCurve?.easing ?? "linear",
                                    points: next,
                                  },
                                });
                              }}
                              className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                            />
                          </label>
                          <label className="text-meta">
                            Speed ({Number(point.speed ?? 1).toFixed(2)}×)
                            <input
                              type="number"
                              min={0.25}
                              max={4}
                              step={0.05}
                              value={Number(point.speed ?? 1)}
                              onChange={(event) => {
                                const next = [...points];
                                next[pointIndex] = {
                                  ...point,
                                  speed: Math.min(
                                    4,
                                    Math.max(
                                      0.25,
                                      Number(event.target.value) || 1,
                                    ),
                                  ),
                                };
                                updatePayload(pageIndex, layer.id, {
                                  speedCurve: {
                                    easing: speedCurve?.easing ?? "linear",
                                    points: next,
                                  },
                                });
                              }}
                              className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                            />
                          </label>
                          {pointIndex > 0 && pointIndex < points.length - 1 ? (
                            <button
                              type="button"
                              aria-label="Remove speed curve point"
                              className="mb-1 px-2 text-danger-text"
                              onClick={() =>
                                updatePayload(pageIndex, layer.id, {
                                  speedCurve: {
                                    easing: speedCurve?.easing ?? "linear",
                                    points: points.filter(
                                      (_, index) => index !== pointIndex,
                                    ),
                                  },
                                })
                              }
                            >
                              ×
                            </button>
                          ) : (
                            <span />
                          )}
                        </div>
                      ))}
                    </div>
                    <label className="text-meta">
                      Speed transition
                      <select
                        value={speedCurve?.easing ?? "linear"}
                        onChange={(event) =>
                          updatePayload(pageIndex, layer.id, {
                            speedCurve: { easing: event.target.value, points },
                          })
                        }
                        className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                      >
                        <option value="linear">Linear</option>
                        <option value="smooth">Smooth</option>
                        <option value="hold">Hold</option>
                      </select>
                    </label>
                    <label className="text-meta">
                      Filter
                      <select
                        value={String(filter.id ?? "normal")}
                        onChange={(event) =>
                          setFilter(
                            event.target.value,
                            Number(filter.amount ?? 1),
                          )
                        }
                        className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                      >
                        <option value="normal">Original</option>
                        {CREATOR_FILTER_CATALOG.filter((preset) => preset.id !== "original").map((preset) => (
                          <option key={preset.id} value={preset.id}>{preset.name}</option>
                        ))}
                        <optgroup label="Creative recipes · deterministic filters">
                          {CREATOR_CREATIVE_EFFECTS.map((effect) => (
                            <option key={effect.id} value={effect.id} title={effect.description}>{effect.name}</option>
                          ))}
                        </optgroup>
                      </select>
                    </label>
                    {filterIndex >= 0 ? (
                      <label className="text-meta">
                        Filter strength (
                        {Math.round(Number(filter.amount ?? 1) * 100)}%)
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={Number(filter.amount ?? 1)}
                          onChange={(event) =>
                            setFilter(
                              String(filter.id ?? "warm"),
                              Number(event.target.value),
                            )
                          }
                          className="mt-2 w-full"
                        />
                      </label>
                    ) : null}
                    {CREATOR_ADJUSTMENT_OPTIONS.map(
                      (parameter) => (
                        <label key={parameter.id} className="text-meta">
                          {parameter.label}
                          <input
                            type="range"
                            min={parameter.min}
                            max={parameter.max}
                            step={0.05}
                            value={
                              typeof adjustment[parameter.id] === "number"
                                ? (adjustment[parameter.id] as number)
                                : parameter.initial
                            }
                            onChange={(event) =>
                              setAdjustment(
                                parameter.id,
                                Number(event.target.value),
                              )
                            }
                            className="mt-2 w-full"
                          />
                        </label>
                      ),
                    )}
                  </div>
                </div>
              ) : null}
              {layer.type === "media" && !isVideo ? (
                <div className="mt-4 border-t border-border-subtle pt-3">
                  <h4 className="text-caption font-medium">Photo look</h4>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="text-meta">
                      Filter
                      <select
                        value={String(filter.id ?? "normal")}
                        onChange={(event) =>
                          setFilter(
                            event.target.value,
                            Number(filter.amount ?? 1),
                          )
                        }
                        className="mt-1 w-full rounded border border-border bg-input px-2 py-1"
                      >
                        <option value="normal">Original</option>
                        {CREATOR_FILTER_CATALOG.filter((preset) => preset.id !== "original").map((preset) => (
                          <option key={preset.id} value={preset.id}>{preset.name}</option>
                        ))}
                        <optgroup label="Creative recipes · deterministic filters">
                          {CREATOR_CREATIVE_EFFECTS.map((effect) => (
                            <option key={effect.id} value={effect.id} title={effect.description}>{effect.name}</option>
                          ))}
                        </optgroup>
                      </select>
                    </label>
                    {filterIndex >= 0 ? (
                      <label className="text-meta">
                        Strength ({Math.round(Number(filter.amount ?? 1) * 100)}%)
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={Number(filter.amount ?? 1)}
                          onChange={(event) =>
                            setFilter(
                              String(filter.id ?? "warm"),
                              Number(event.target.value),
                            )
                          }
                          className="mt-2 w-full"
                        />
                      </label>
                    ) : null}
                    {CREATOR_ADJUSTMENT_OPTIONS.map(
                      (parameter) => (
                        <label key={parameter.id} className="text-meta">
                          {parameter.label}
                          <input
                            type="range"
                            min={parameter.min}
                            max={parameter.max}
                            step={0.05}
                            value={
                              typeof adjustment[parameter.id] === "number"
                                ? (adjustment[parameter.id] as number)
                                : parameter.initial
                            }
                            onChange={(event) =>
                              setAdjustment(parameter.id, Number(event.target.value))
                            }
                            className="mt-2 w-full"
                          />
                        </label>
                      ),
                    )}
                  </div>
                </div>
              ) : null}
            </details>
          );
        })}
      </div>
    </section>
  );
}
