"use client";

import { useEffect, useState } from "react";
import { getTextAnimationPreview } from "@/lib/creator/textAnimationPreview";

type Payload = Record<string, unknown>;

export function CanonicalTextAnimationPreview({
  payload,
  variant = "editor",
}: {
  payload: Payload;
  variant?: "editor" | "overlay";
}) {
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const text = typeof payload.text === "string" && payload.text.length ? payload.text : "Your text";
  const animation = typeof payload.textAnimation === "string" ? payload.textAnimation : "none";
  const preview = getTextAnimationPreview(animation, Array.from(text).length, reducedMotion);
  const color = typeof payload.textColor === "string" ? payload.textColor : "#ffffff";
  const size = typeof payload.fontSize === "number" ? Math.min(64, Math.max(16, payload.fontSize)) : 28;
  const alignment = ["left", "center", "right"].includes(String(payload.alignment)) ? String(payload.alignment) : "center";
  const background = payload.background && typeof payload.background === "object" ? payload.background as Record<string, unknown> : null;
  const backgroundColor = background && typeof background.color === "object"
    ? colorFrom(background.color, "#1a1a1a")
    : undefined;

  const previewText = (
    <span
      key={`${animation}:${text}`}
      className={`text-animation-preview__text ${preview?.className ?? ""}`}
      style={{
        ...preview?.style,
        color,
        fontSize: `${size}px`,
        textAlign: alignment as "left" | "center" | "right",
        fontWeight: payload.bold === true ? 700 : 400,
        fontStyle: payload.italic === true ? "italic" : "normal",
        textDecoration: payload.underline === true ? "underline" : "none",
        backgroundColor,
      }}
    >
      {text}
    </span>
  );

  if (variant === "overlay") {
    return <span className="text-animation-preview__overlay" aria-label="Text layer preview">{previewText}</span>;
  }

  return (
    <section className="text-animation-preview" aria-label="Text animation preview">
      <div className="text-animation-preview__header">
        <span className="text-meta font-medium">Animation preview</span>
        <span className="text-meta text-text-muted">{preview ? "Replays when text or animation changes" : reducedMotion && animation !== "none" ? "Paused for reduced motion" : "Resting text"}</span>
      </div>
      <div className="text-animation-preview__stage" aria-live="off">
        {previewText}
      </div>
    </section>
  );
}

function colorFrom(value: unknown, fallback: string): string {
  if (!value || typeof value !== "object") return fallback;
  const color = value as { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
  if (typeof color.r !== "number" || typeof color.g !== "number" || typeof color.b !== "number") return fallback;
  const channel = (input: number) => Math.round(Math.max(0, Math.min(1, input)) * 255);
  return `rgba(${channel(color.r)}, ${channel(color.g)}, ${channel(color.b)}, ${typeof color.a === "number" ? color.a : 1})`;
}
