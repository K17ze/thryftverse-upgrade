"use client";

import { CREATOR_TEXT_STYLE_CATALOG } from "../../../../packages/domain/creatorCatalogs";
import {
  CREATOR_TEXT_ALIGNMENTS,
  CREATOR_TEXT_BACKGROUND_STYLES,
  CREATOR_TEXT_EFFECT_IDS,
} from "../../../../packages/domain/creatorCompositionVocabulary";
import { TEXT_ANIMATION_IDS, TEXT_TREATMENT_IDS } from "../../../../frontend/modules/thryft-media-export/src/textTreatments";
import { TEXT_STYLES } from "../../../../frontend/modules/thryft-media-export/src/textTypography";
import type { TextLayerPayload } from "@/lib/creator/document";
import { CanonicalTextAnimationPreview } from "./CanonicalTextAnimationPreview";

const TEXT_TREATMENT_LABELS: Record<(typeof TEXT_TREATMENT_IDS)[number], string> = {
  extrude: "Extruded", block: "Block shadow", chromatic: "Color offset",
  offset: "Offset shadow", lift: "Lifted", matcha: "Matcha",
};
const TEXT_ANIMATION_LABELS: Record<(typeof TEXT_ANIMATION_IDS)[number], string> = {
  none: "None", typewriter: "Typewriter", bounce: "Bounce", fade: "Fade",
  slide: "Slide", glitchIn: "Glitch in", glitchOut: "Glitch out", wave: "Wave",
  karaoke: "Karaoke", blurIn: "Blur in", blurOut: "Blur out",
  displaceIn: "Displace in", displaceOut: "Displace out", stretch: "Stretch",
  bulge: "Bulge", softMaskIn: "Soft mask in", softMaskOut: "Soft mask out",
  path: "Path", crafty: "Crafty", spooky: "Spooky",
};
const INPUT = "mt-1 w-full rounded border border-border bg-input px-2 py-1";
// The text layer's payload patch — derived from the composition schema so
// enum-valued fields (alignment, textEffect, background.style, …) reject
// arbitrary strings at compile time. DOM values are narrowed back to the
// vocabulary before they are written.
type Payload = Partial<TextLayerPayload>;
type Color = { space: "srgb"; r: number; g: number; b: number; a: number };

function toColor(hex: string): Color {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "ffffff";
  return {
    space: "srgb",
    r: Number.parseInt(value.slice(0, 2), 16) / 255,
    g: Number.parseInt(value.slice(2, 4), 16) / 255,
    b: Number.parseInt(value.slice(4, 6), 16) / 255,
    a: 1,
  };
}
function toHex(color: unknown, fallback = "#ffffff"): string {
  if (!color || typeof color !== "object") return fallback;
  const candidate = color as Partial<Color>;
  if (typeof candidate.r !== "number" || typeof candidate.g !== "number" || typeof candidate.b !== "number") return fallback;
  return `#${[candidate.r, candidate.g, candidate.b].map((channel) => Math.round(Math.max(0, Math.min(1, channel)) * 255).toString(16).padStart(2, "0")).join("")}`;
}

export function CanonicalTextLayerControls({
  payload,
  update,
}: {
  payload: Payload;
  update: (patch: Payload) => void;
}) {
  const background = payload.background && typeof payload.background === "object" ? payload.background : null;
  const stroke = payload.stroke && typeof payload.stroke === "object" ? payload.stroke : null;
  const shadow = payload.shadow && typeof payload.shadow === "object" ? payload.shadow : null;
  const strokeColor = stroke?.color;
  const shadowColor = shadow?.color;
  const inputColor = typeof payload.textColor === "string" ? payload.textColor : "#ffffff";
  return (
    <div className="mt-3 space-y-3">
      <label className="block text-meta">
        Text
        <textarea
          value={typeof payload.text === "string" ? payload.text : ""}
          maxLength={500}
          onChange={(event) => update({ text: event.target.value })}
          className="mt-1 w-full rounded border border-border bg-input px-2 py-2 text-caption"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-meta">Style
          <select value={String(payload.textStyle ?? "clean")} onChange={(event) => {
            const style = CREATOR_TEXT_STYLE_CATALOG.find((item) => item.id === event.target.value);
            if (!style) return;
            const metrics = TEXT_STYLES[style.id];
            update({ textStyle: style.id, fontReferenceWidth: 360, fontFamilyId: metrics.fontId, fontSize: metrics.size, lineHeight: metrics.lineHeight, letterSpacing: metrics.spacing });
          }} className={INPUT}>
            {CREATOR_TEXT_STYLE_CATALOG.map((style) => <option key={style.id} value={style.id}>{style.name}</option>)}
          </select>
        </label>
        <label className="text-meta">Alignment
          <select value={String(payload.alignment ?? "center")} onChange={(event) => {
            const alignment = CREATOR_TEXT_ALIGNMENTS.find((id) => id === event.target.value);
            if (alignment) update({ alignment });
          }} className={INPUT}>
            <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="justify">Justified</option>
          </select>
        </label>
        <label className="text-meta">Text color
          <input type="color" value={inputColor} onChange={(event) => update({ textColor: event.target.value, fill: toColor(event.target.value) })} className="mt-1 block h-8 w-full rounded border border-border bg-input p-1" />
        </label>
        <label className="text-meta">Font size
          <input type="number" min={8} max={200} value={typeof payload.fontSize === "number" ? payload.fontSize : 24} onChange={(event) => update({ fontSize: Math.min(200, Math.max(8, Number(event.target.value))), fontReferenceWidth: 360 })} className={INPUT} />
        </label>
        <label className="text-meta">Text treatment
          <select value={String(payload.textTreatment ?? "")} onChange={(event) => {
            // "" clears the treatment; anything else must be a declared id.
            const treatment = TEXT_TREATMENT_IDS.find((id) => id === event.target.value);
            update({ textTreatment: treatment });
          }} className={INPUT}>
            <option value="">None</option>{TEXT_TREATMENT_IDS.map((id) => <option key={id} value={id}>{TEXT_TREATMENT_LABELS[id]}</option>)}
          </select>
        </label>
        <label className="text-meta">Text animation
          <select value={String(payload.textAnimation ?? "none")} onChange={(event) => {
            const animation = TEXT_ANIMATION_IDS.find((id) => id === event.target.value);
            if (animation) update({ textAnimation: animation });
          }} className={INPUT}>
            {TEXT_ANIMATION_IDS.map((id) => <option key={id} value={id}>{TEXT_ANIMATION_LABELS[id]}</option>)}
          </select>
        </label>
        <label className="text-meta">Legacy text effect
          <select value={String(payload.textEffect ?? "none")} onChange={(event) => {
            const effect = CREATOR_TEXT_EFFECT_IDS.find((id) => id === event.target.value);
            if (effect) update({ textEffect: effect });
          }} className={INPUT}>
            <option value="none">None</option><option value="shadow">Shadow</option><option value="neon">Neon</option><option value="outline">Outline</option><option value="glow">Glow</option>
          </select>
        </label>
        {(["bold", "italic", "underline"] as const).map((property) => (
          <label key={property} className="inline-flex items-center gap-2 text-meta capitalize">
            <input type="checkbox" checked={payload[property] === true} onChange={(event) => {
              // Indexed write against the three boolean payload fields.
              const patch: Payload = { fontReferenceWidth: 360 };
              patch[property] = event.target.checked;
              update(patch);
            }} />{property}
          </label>
        ))}
      </div>
      <CanonicalTextAnimationPreview payload={payload} />
      <fieldset className="space-y-2 rounded border border-border-subtle p-3">
        <legend className="px-1 text-meta font-medium">Text background</legend>
        <label className="inline-flex items-center gap-2 text-meta"><input type="checkbox" checked={background !== null} onChange={(event) => update({ background: event.target.checked ? { color: toColor("#1a1a1a"), radius: 8, paddingX: 12, paddingY: 6, style: "block" } : undefined })} />Show a background</label>
        {background ? <div className="grid grid-cols-2 gap-2">
          <label className="text-meta">Fill<input type="color" value={toHex(background.color, "#1a1a1a")} onChange={(event) => update({ background: { ...background, color: toColor(event.target.value) } })} className="mt-1 block h-8 w-full rounded border border-border p-1" /></label>
          <label className="text-meta">Shape<select value={String(background.style ?? "block")} onChange={(event) => {
            const style = CREATOR_TEXT_BACKGROUND_STYLES.find((id) => id === event.target.value);
            if (style) update({ background: { ...background, style } });
          }} className={INPUT}><option value="block">Block</option><option value="highlight">Per-line highlight</option></select></label>
          <label className="text-meta">Corner radius<input type="range" min={0} max={30} value={Number(background.radius ?? 4)} onChange={(event) => update({ background: { ...background, radius: Number(event.target.value) } })} className="mt-2 w-full" /></label>
          <label className="text-meta">Horizontal padding<input type="range" min={0} max={40} value={Number(background.paddingX ?? 8)} onChange={(event) => update({ background: { ...background, paddingX: Number(event.target.value) } })} className="mt-2 w-full" /></label>
          <label className="text-meta">Vertical padding<input type="range" min={0} max={24} value={Number(background.paddingY ?? 4)} onChange={(event) => update({ background: { ...background, paddingY: Number(event.target.value) } })} className="mt-2 w-full" /></label>
        </div> : null}
      </fieldset>
      <fieldset className="space-y-2 rounded border border-border-subtle p-3">
        <legend className="px-1 text-meta font-medium">Text outline</legend>
        <label className="inline-flex items-center gap-2 text-meta"><input type="checkbox" checked={stroke !== null} onChange={(event) => update({ stroke: event.target.checked ? { color: toColor("#000000"), width: 2 } : undefined })} />Add an outline</label>
        {stroke ? <div className="grid grid-cols-2 gap-2"><label className="text-meta">Outline color<input type="color" value={toHex(strokeColor, "#000000")} onChange={(event) => update({ stroke: { ...stroke, color: toColor(event.target.value) } })} className="mt-1 block h-8 w-full rounded border border-border p-1" /></label><label className="text-meta">Outline width<input type="range" min={0} max={20} value={Number(stroke.width ?? 2)} onChange={(event) => update({ stroke: { ...stroke, width: Number(event.target.value) } })} className="mt-2 w-full" /></label></div> : null}
      </fieldset>
      <fieldset className="space-y-2 rounded border border-border-subtle p-3">
        <legend className="px-1 text-meta font-medium">Text shadow</legend>
        <label className="inline-flex items-center gap-2 text-meta"><input type="checkbox" checked={shadow !== null} onChange={(event) => update({ shadow: event.target.checked ? { color: toColor("#000000"), blur: 4, offsetX: 0, offsetY: 2 } : undefined })} />Add a shadow</label>
        {shadow ? <div className="grid grid-cols-2 gap-2"><label className="text-meta">Shadow color<input type="color" value={toHex(shadowColor, "#000000")} onChange={(event) => update({ shadow: { ...shadow, color: toColor(event.target.value) } })} className="mt-1 block h-8 w-full rounded border border-border p-1" /></label><label className="text-meta">Blur<input type="range" min={0} max={30} value={Number(shadow.blur ?? 4)} onChange={(event) => update({ shadow: { ...shadow, blur: Number(event.target.value) } })} className="mt-2 w-full" /></label><label className="text-meta">Horizontal offset<input type="range" min={-30} max={30} value={Number(shadow.offsetX ?? 0)} onChange={(event) => update({ shadow: { ...shadow, offsetX: Number(event.target.value) } })} className="mt-2 w-full" /></label><label className="text-meta">Vertical offset<input type="range" min={-30} max={30} value={Number(shadow.offsetY ?? 2)} onChange={(event) => update({ shadow: { ...shadow, offsetY: Number(event.target.value) } })} className="mt-2 w-full" /></label></div> : null}
      </fieldset>
    </div>
  );
}
