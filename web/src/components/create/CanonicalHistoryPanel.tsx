"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import * as creator from "@/lib/api/services/creator";

const operationLabels: Record<string, string> = {
  document_created: "Project created",
  document_saved: "Project saved",
  invitation_created: "Invitation sent",
  invitation_accepted: "Invitation accepted",
  collaborator_role_changed: "Access changed",
  collaborator_removed: "Collaborator removed",
  publication_created: "Published",
  schedule_created: "Publication scheduled",
  schedule_cancelled: "Schedule cancelled",
};

export function CanonicalHistoryPanel({
  documentId,
  pages,
  previewUrl,
  renderingPage,
  onRender,
  videoUrl,
  exportingVideo,
  onExportVideo,
}: {
  documentId: string;
  pages: Array<{
    id: string;
    layers: Array<{ type: string; payload?: Record<string, unknown> }>;
  }>;
  previewUrl: string | null;
  renderingPage: number | null;
  onRender: (pageIndex: number) => void;
  videoUrl: string | null;
  exportingVideo: boolean;
  onExportVideo: () => void;
}) {
  const history = useQuery({
    queryKey: ["creator-history", documentId],
    queryFn: ({ signal }) =>
      creator.fetchCreatorDocumentHistory(documentId, signal),
    refetchInterval: 30000,
  });
  return (
    <section className="mt-8 border-t border-border-subtle pt-5">
      <h2 className="text-body font-semibold">Preview and history</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {pages.map((page, index) => (
          <button
            key={page.id}
            type="button"
            disabled={renderingPage !== null}
            className="text-caption underline disabled:opacity-50"
            onClick={() => onRender(index)}
          >
            {renderingPage === index
              ? "Rendering…"
              : `Save and preview frame ${index + 1}`}
          </button>
        ))}
        {pages.some((page) =>
          page.layers?.some(
            (layer) =>
              layer.type === "music" ||
              (layer.type === "media" && layer.payload?.mediaType === "video"),
          ),
        ) ? (
          <button
            type="button"
            aria-label="Save and preview video"
            data-testid="creator-export-video"
            disabled={exportingVideo || renderingPage !== null}
            className="text-caption font-semibold underline disabled:opacity-50"
            onClick={onExportVideo}
          >
            {exportingVideo ? "Rendering video…" : "Save and preview video"}
          </button>
        ) : null}
      </div>
      {previewUrl ? (
        <Image
          unoptimized
          src={previewUrl}
          alt="Frame preview"
          width={640}
          height={800}
          className="mt-3 h-auto max-h-96 w-auto rounded-md border border-border-subtle"
        />
      ) : null}
      {videoUrl ? (
        <div className="mt-4">
          <h3 className="text-caption font-semibold">Rendered video</h3>
          <video
            controls
            preload="metadata"
            src={videoUrl}
            className="mt-2 max-h-[32rem] w-full rounded bg-black"
          />
          <a
            href={videoUrl}
            data-testid="creator-download-video"
            download="creator-video.mp4"
            className="mt-2 inline-block text-caption font-semibold underline"
          >
            Download video
          </a>
        </div>
      ) : null}
      <h3 className="mt-5 text-caption font-semibold">Published versions</h3>
      {history.isLoading ? (
        <p role="status" className="mt-2 text-meta">
          Loading history…
        </p>
      ) : history.isError ? (
        <p role="alert" className="mt-2 text-meta text-danger-text">
          History is unavailable.
        </p>
      ) : (
        <ul className="mt-2 space-y-1 text-meta text-text-secondary">
          {history.data?.revisions.map((revision) => (
            <li key={revision.id}>
              Version {revision.revisionNumber} ·{" "}
              {new Date(revision.publishedAt).toLocaleString('en-GB')}
            </li>
          ))}
        </ul>
      )}
      <h3 className="mt-5 text-caption font-semibold">Recent activity</h3>
      {history.data?.operations.length ? (
        <ul className="mt-2 space-y-1 text-meta text-text-secondary">
          {history.data.operations.slice(0, 12).map((entry) => (
            <li key={entry.id}>
              {operationLabels[entry.operation] ?? "Project activity"} ·{" "}
              {new Date(entry.createdAt).toLocaleString('en-GB')}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-meta text-text-muted">No recent activity.</p>
      )}
    </section>
  );
}
