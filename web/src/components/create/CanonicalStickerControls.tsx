"use client";

import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CREATOR_STICKER_CATEGORIES } from "../../../../packages/domain/creatorCatalogs";
import { searchUsers } from "@/lib/api/services/users";
import { fetchLooks, type LookWithCounts } from "@/lib/api/services/social";
import { uploadMediaFile } from "@/lib/api/services/uploads";
import { parseApiError } from "@/lib/api/http";
import { useToast } from "@/components/ui/Toast";
import type {
  CreatorLayerAdder,
  CreatorLayerGeometryPatch,
  CreatorLayerPayloadInputFor,
  LayerType,
} from "@/lib/creator/document";

type AddLayer = CreatorLayerAdder;

const QUICK_TYPES = new Set([
  "poll", "quiz", "question", "emojiSlider", "countdown", "time",
  "weather", "mention", "location", "hashtag", "link", "look",
]);

const INPUT = "mt-1 w-full rounded border border-border bg-input px-2 py-2 text-caption";

function id(prefix: string) {
  return `${prefix}_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
}

function defaultGeometry(type: LayerType): CreatorLayerGeometryPatch {
  return type === "decorative"
    ? { width: 0.16, height: 0.16 }
    : type === "text"
      ? { width: 0.5, height: 0.15 }
      : { width: 0.48, height: 0.2 };
}

export function CanonicalStickerControls({
  pageIndex,
  addLayer,
  canAddPhotoOverlay,
}: {
  pageIndex: number;
  addLayer: AddLayer;
  canAddPhotoOverlay: boolean;
}) {
  const photoInput = useRef<HTMLInputElement>(null);
  const [selectedType, setSelectedType] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [text, setText] = useState("✨");
  const [textColor, setTextColor] = useState("#ffffff");
  const [accent, setAccent] = useState("#c9a46a");
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState(["Yes", "No", "Maybe", "Later"]);
  const [correctOptionIndex, setCorrectOptionIndex] = useState(0);
  const [emoji, setEmoji] = useState("😍");
  const [label, setLabel] = useState("");
  const [dateTime, setDateTime] = useState(() => {
    const date = new Date(Date.now() + 86_400_000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  const [timeFormat, setTimeFormat] = useState<"time" | "date" | "datetime">("time");
  const [temperature, setTemperature] = useState("18");
  const [condition, setCondition] = useState("Clear");
  const [locationName, setLocationName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkCta, setLinkCta] = useState("Open link");
  const [mentionSearch, setMentionSearch] = useState("");
  const [selectedMention, setSelectedMention] = useState<{ id: string; username: string; name: string } | null>(null);
  const [selectedLook, setSelectedLook] = useState<LookWithCounts | null>(null);
  const { show } = useToast();
  const mentionQuery = useQuery({
    queryKey: ["creator-sticker-people", mentionSearch],
    queryFn: ({ signal }) => searchUsers(mentionSearch.trim(), signal),
    enabled: selectedType === "mention" && mentionSearch.trim().length >= 2 && selectedMention === null,
    staleTime: 10_000,
  });
  const looksQuery = useQuery({
    queryKey: ["creator-sticker-looks"],
    queryFn: ({ signal }) => fetchLooks({ limit: 20 }, signal),
    enabled: selectedType === "look",
    staleTime: 30_000,
  });

  const categories = useMemo(() => CREATOR_STICKER_CATEGORIES.filter((category) => category.id !== "interactive"), []);
  const interactiveStickers = CREATOR_STICKER_CATEGORIES.find((category) => category.id === "interactive")?.stickers ?? [];
  const selectType = (type: string) => {
    setSelectedType(type);
    setPrompt("");
    setLabel("");
    setSelectedMention(null);
    setSelectedLook(null);
    setMentionSearch("");
    if (type === "time") setDateTime(new Date().toISOString().slice(0, 16));
  };
  // Generic over the layer type so each payload literal is checked against
  // that type's schema input — the same contract the save route enforces.
  const commit = <T extends LayerType>(
    type: T,
    payload: CreatorLayerPayloadInputFor<T>,
    geometry?: CreatorLayerGeometryPatch,
  ) => {
    addLayer(pageIndex, type, payload, geometry ?? defaultGeometry(type));
    setSelectedType("");
  };

  const addStaticSticker = (sticker: (typeof CREATOR_STICKER_CATEGORIES)[number]["stickers"][number]) => {
    if ("emoji" in sticker && sticker.emoji) {
      commit("text", { text: sticker.emoji, textStyle: "clean", alignment: "center", isEmojiSticker: true });
      return;
    }
    if ("shape" in sticker && sticker.shape) {
      commit("decorative", {
        shape: sticker.shape,
        ...( "iconRef" in sticker && sticker.iconRef ? { icon: sticker.iconRef } : {}),
        color: accent,
        fillColor: accent,
        opacity: 1,
      });
    }
  };

  const addConfiguredSticker = () => {
    const optionRows = options.slice(0, selectedType === "vote" ? 2 : 4);
    const optionPayload = optionRows.map((value, index) => ({ id: id("option"), label: value.trim() || `Option ${index + 1}` }));
    switch (selectedType) {
      case "vote":
        if (!prompt.trim()) return;
        commit("vote", { question: prompt.trim(), options: optionPayload, backgroundColor: accent });
        break;
      case "quiz":
        if (!prompt.trim()) return;
        commit("quiz", { question: prompt.trim(), options: optionPayload, correctOptionId: optionPayload[correctOptionIndex]?.id ?? optionPayload[0]?.id ?? id("option"), emoji });
        break;
      case "question":
        if (!prompt.trim()) return;
        commit("question", { prompt: prompt.trim(), placeholder: "Type something...", backgroundColor: accent, textColor });
        break;
      case "emojiSlider":
        if (!prompt.trim()) return;
        commit("emojiSlider", { question: prompt.trim(), emoji, sliderColor: accent });
        break;
      case "countdown":
        if (!label.trim() || !dateTime) return;
        commit("countdown", { label: label.trim(), endDateTime: new Date(dateTime).toISOString(), color: accent, textColor });
        break;
      case "time":
        commit("time", { displayTime: new Date(dateTime).toISOString(), format: timeFormat, textColor, backgroundColor: accent });
        break;
      case "weather": {
        if (!condition.trim()) return;
        const degrees = Number(temperature);
        if (!Number.isFinite(degrees)) return;
        commit("weather", { temperature: degrees, condition: condition.trim(), locationName: locationName.trim(), emoji, textColor, backgroundColor: accent });
        break;
      }
      case "mention":
        if (!selectedMention) return;
        commit("mention", { userId: selectedMention.id, username: selectedMention.username });
        break;
      case "look":
        if (!selectedLook) return;
        commit("look", {
          lookId: selectedLook.id,
          snapshotCaption: selectedLook.title ?? "",
          snapshotImageUrl: selectedLook.coverImageUri || undefined,
          snapshotMediaAssetId: selectedLook.mediaAssetId ?? undefined,
        });
        break;
      case "location":
        if (!locationName.trim()) return;
        commit("location", { placeName: locationName.trim() });
        break;
      case "hashtag":
        if (!label.trim()) return;
        commit("hashtag", { tag: label.trim().replace(/^#/, ""), backgroundColor: accent, textColor });
        break;
      case "link": {
        let parsed: URL;
        try { parsed = new URL(linkUrl); } catch { return; }
        if (!new Set(["http:", "https:"]).has(parsed.protocol)) return;
        commit("link", { url: parsed.toString(), ctaText: linkCta.trim() || "Link", backgroundColor: accent, textColor });
        break;
      }
    }
  };

  const addPhotoOverlay = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      show("Choose an image for a photo sticker.", "error");
      return;
    }
    setUploadingPhoto(true);
    try {
      const receipt = await uploadMediaFile(file, "poster");
      if (!receipt.contentType.startsWith("image/")) {
        throw new Error("The upload service did not classify this file as an image.");
      }
      let aspectRatio = 1;
      if (typeof createImageBitmap === "function") {
        try {
          const bitmap = await createImageBitmap(file);
          aspectRatio = bitmap.width > 0 ? bitmap.height / bitmap.width : 1;
          bitmap.close();
        } catch {
          aspectRatio = 1;
        }
      }
      let width = 0.55;
      let height = width * 0.8 * aspectRatio;
      if (height > 0.85) {
        height = 0.85;
        width = height / (0.8 * aspectRatio);
      }
      addLayer(pageIndex, "media", {
        mediaUri: receipt.publicUrl,
        mediaFinalizationId: receipt.finalizationId,
        ...(receipt.mediaAssetId ? { mediaAssetId: receipt.mediaAssetId } : {}),
        mediaType: "image",
        contentFit: "cover",
        opacity: 1,
      }, { x: 0.5, y: 0.5, width, height });
      show("Photo sticker added", "success");
    } catch (error) {
      show(parseApiError(error, "Couldn’t upload that photo sticker.").message, "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  return (
    <div className="mt-5 space-y-4 border-t border-border-subtle pt-4">
      <div>
        <h3 className="text-caption font-semibold">Stickers</h3>
        <p className="mt-1 text-meta text-text-secondary">Choose a sticker style. Interactive stickers open their supported configuration before they are added.</p>
      </div>
      {categories.map((category) => (
        <div key={category.id}>
          <h4 className="text-meta font-medium">{category.name}</h4>
          <div className="mt-2 flex flex-wrap gap-2">
            {category.stickers.map((sticker) => (
              <button
                key={sticker.id}
                type="button"
                className="min-h-10 rounded border border-border-subtle px-3 text-caption hover:bg-surface-alt"
                onClick={() => addStaticSticker(sticker)}
                aria-label={`Add ${sticker.name} sticker`}
              >
                {"emoji" in sticker && sticker.emoji ? `${sticker.emoji} ${sticker.name}` : sticker.name}
              </button>
            ))}
          </div>
        </div>
      ))}
      <label className="block text-meta">
        Add text sticker
        <div className="mt-1 flex gap-2">
          <input value={text} maxLength={30} onChange={(event) => setText(event.target.value)} className={INPUT} />
          <button type="button" className="min-h-10 shrink-0 rounded border border-border px-3 text-caption font-semibold" onClick={() => text.trim() && commit("text", { text: text.trim(), textStyle: "clean", alignment: "center", isEmojiSticker: /\p{Extended_Pictographic}/u.test(text) })}>Add</button>
        </div>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-meta">Sticker color<input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} className={INPUT} /></label>
        <label className="text-meta">Sticker text color<input type="color" value={textColor} onChange={(event) => setTextColor(event.target.value)} className={INPUT} /></label>
      </div>
      <div>
        <h4 className="text-meta font-medium">Interactive stickers</h4>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canAddPhotoOverlay || uploadingPhoto}
            className="min-h-10 rounded border border-border-subtle px-3 text-caption enabled:hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => photoInput.current?.click()}
          >
            {uploadingPhoto ? "Uploading photo…" : "Photo sticker"}
          </button>
          <input
            ref={photoInput}
            className="sr-only"
            type="file"
            accept="image/*"
            aria-label="Choose an image for a photo sticker"
            disabled={!canAddPhotoOverlay || uploadingPhoto}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void addPhotoOverlay(file);
            }}
          />
          {!canAddPhotoOverlay ? <span className="text-meta text-text-muted">Photo stickers need an image frame; video frames do not support photo overlays.</span> : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {interactiveStickers.filter((sticker) => "layerType" in sticker && QUICK_TYPES.has(sticker.layerType)).map((sticker) => (
            <button key={sticker.id} type="button" className={`min-h-10 rounded border px-3 text-caption ${selectedType === ("layerType" in sticker ? sticker.layerType : "") ? "border-brand" : "border-border-subtle"}`} onClick={() => selectType("layerType" in sticker ? sticker.layerType : "")}>
              {sticker.name}
            </button>
          ))}
        </div>
      </div>
      {selectedType ? (
        <div className="space-y-3 rounded border border-border-subtle p-3">
          <h4 className="text-caption font-semibold">Configure {interactiveStickers.find((item) => "layerType" in item && item.layerType === selectedType)?.name ?? selectedType}</h4>
          {["vote", "quiz", "question", "emojiSlider"].includes(selectedType) ? (
            <label className="block text-meta">{selectedType === "question" ? "Prompt" : "Question"}
                    <input value={prompt} maxLength={100} onChange={(event) => setPrompt(event.target.value)} className={INPUT} />
            </label>
          ) : null}
          {["vote", "quiz"].includes(selectedType) ? (
            <div className="space-y-2">
              {(selectedType === "vote" ? options.slice(0, 2) : options).map((option, index) => (
                <label key={index} className="block text-meta">Option {index + 1}
                  <input value={option} maxLength={50} onChange={(event) => setOptions((values) => values.map((item, row) => row === index ? event.target.value : item))} className={INPUT} />
                </label>
              ))}
              {selectedType === "quiz" ? <label className="block text-meta">Correct answer<select value={correctOptionIndex} onChange={(event) => setCorrectOptionIndex(Number(event.target.value))} className={INPUT}>{options.map((_, index) => <option key={index} value={index}>Option {index + 1}</option>)}</select></label> : null}
            </div>
          ) : null}
          {selectedType === "emojiSlider" ? <label className="block text-meta">Slider emoji<input value={emoji} onChange={(event) => setEmoji(event.target.value)} maxLength={8} className={INPUT} /></label> : null}
          {selectedType === "countdown" || selectedType === "hashtag" ? <label className="block text-meta">{selectedType === "countdown" ? "Countdown label" : "Hashtag"}<input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={selectedType === "countdown" ? 40 : 100} className={INPUT} /></label> : null}
          {selectedType === "countdown" || selectedType === "time" ? <label className="block text-meta">{selectedType === "countdown" ? "End date and time" : "Time to display"}<input type="datetime-local" value={dateTime} onChange={(event) => setDateTime(event.target.value)} className={INPUT} /></label> : null}
          {selectedType === "time" ? <label className="block text-meta">Display format<select value={timeFormat} onChange={(event) => setTimeFormat(event.target.value as typeof timeFormat)} className={INPUT}><option value="time">Time</option><option value="date">Date</option><option value="datetime">Date and time</option></select></label> : null}
          {selectedType === "weather" ? <div className="grid grid-cols-2 gap-2"><label className="text-meta">Temperature<input type="number" value={temperature} onChange={(event) => setTemperature(event.target.value)} className={INPUT} /></label><label className="text-meta">Weather emoji<input value={emoji} onChange={(event) => setEmoji(event.target.value)} maxLength={8} className={INPUT} /></label><label className="col-span-2 text-meta">Condition<input value={condition} maxLength={40} onChange={(event) => setCondition(event.target.value)} className={INPUT} /></label><label className="col-span-2 text-meta">Location<input value={locationName} maxLength={80} onChange={(event) => setLocationName(event.target.value)} className={INPUT} /></label></div> : null}
          {selectedType === "location" ? <label className="block text-meta">Place name<input value={locationName} maxLength={80} onChange={(event) => setLocationName(event.target.value)} className={INPUT} /></label> : null}
          {selectedType === "link" ? <div className="grid gap-2"><label className="text-meta">URL<input type="url" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} placeholder="https://example.com" className={INPUT} /></label><label className="text-meta">Button label<input value={linkCta} maxLength={40} onChange={(event) => setLinkCta(event.target.value)} className={INPUT} /></label></div> : null}
          {selectedType === "mention" ? <div><label className="block text-meta">Search for a person<input value={selectedMention?.name ?? mentionSearch} onChange={(event) => { setMentionSearch(event.target.value); setSelectedMention(null); }} placeholder="Search username or name" className={INPUT} /></label>{selectedMention ? <button type="button" className="mt-2 underline text-caption" onClick={() => { setSelectedMention(null); setMentionSearch(""); }}>Change person</button> : <ul className="mt-1">{(mentionQuery.data ?? []).map((user) => <li key={user.id}><button type="button" className="min-h-10 w-full px-2 text-left text-caption hover:bg-surface-alt" onClick={() => setSelectedMention({ id: user.id, username: user.username, name: user.displayName || `@${user.username}` })}>{user.displayName || `@${user.username}`} · @{user.username}</button></li>)}</ul>}</div> : null}
          {selectedType === "look" ? <div><p className="text-meta">Choose a published look</p><ul className="mt-1 max-h-56 overflow-auto">{(looksQuery.data ?? []).map((look) => <li key={look.id}><button type="button" aria-pressed={selectedLook?.id === look.id} className={`min-h-10 w-full px-2 text-left text-caption hover:bg-surface-alt ${selectedLook?.id === look.id ? "font-semibold" : ""}`} onClick={() => setSelectedLook(look)}>{look.title || "Untitled look"}{look.creator?.username ? ` · @${look.creator.username}` : ""}</button></li>)}</ul></div> : null}
          <div className="flex gap-2"><button type="button" className="min-h-10 rounded bg-brand px-4 text-caption font-semibold text-white" onClick={addConfiguredSticker}>Add sticker</button><button type="button" className="min-h-10 rounded border border-border px-4 text-caption" onClick={() => setSelectedType("")}>Cancel</button></div>
        </div>
      ) : null}
    </div>
  );
}
