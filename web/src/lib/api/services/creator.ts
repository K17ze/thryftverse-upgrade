/**
 * Web creator-authoring service — looks + posters.
 * Mirrors the create paths in frontend/src/services/{looksApi,postersApi}.ts.
 *
 * Drafts are real entities carrying status:'draft' — the backend owns the
 * whole lifecycle, no local fabrication:
 *  - look:   POST /looks {status:'draft'}  → PATCH /looks/:id (save/publish)
 *            → DELETE /looks/:id (discard). POST is idempotent-by-payload —
 *            resume edits go through PATCH, which re-verifies media only
 *            when media fields are sent.
 *  - poster: POST /posters {status:'draft'} (upsert by id) holds the draft
 *            row; publish mints the real story via POST /poster-stories
 *            (POST /posters rows never resolve at /poster/[id], which reads
 *            GET /poster-stories/:id) then DELETEs the draft row.
 *
 * Image/video frames always carry mediaFinalizationId — the backend checks
 * the durable upload receipt before persisting media.
 */

import { ApiRequestError, fetchJson, fetchWithAuth } from "../http";
import { isVideoUri } from "@/lib/utils/media";
import {
  commandFingerprint,
  executeRecoverableCommand,
  readAttempt,
} from "../../../../../packages/domain/attempts.js";

export interface CreatorLayer extends Record<string, unknown> {
  id: string;
  type: string;
  payload?: Record<string, unknown>;
}
export interface CreatorPage extends Record<string, unknown> {
  id: string;
  durationMs?: number;
  layers: CreatorLayer[];
}
export interface CreatorMetadata extends Record<string, unknown> {
  title?: string;
  caption?: string;
  visibility?: string;
  expiresInHours?: number;
}
export type CreatorDocument = Record<string, unknown> & {
  id: string;
  type: "look" | "poster";
  pages: CreatorPage[];
  metadata: CreatorMetadata;
  serverVersion: number;
  status: string;
  collaboratorRole: "owner" | "editor" | "viewer";
  collaboratorState?: "active" | "invited";
};
export type CreatorDocumentInput = Record<string, unknown> & {
  id: string;
  type: "look" | "poster";
  pages: CreatorPage[];
  metadata: CreatorMetadata;
};

function canonicalDocumentBody(
  document: Record<string, unknown>,
): Record<string, unknown> {
  const body: Record<string, unknown> = { ...document };
  for (const key of [
    "serverVersion",
    "serverUpdatedAt",
    "documentHash",
    "headRevision",
    "collaboratorRole",
    "collaboratorState",
    "status",
  ])
    delete body[key];
  return body;
}

export async function fetchCreatorDocuments(
  signal?: AbortSignal,
): Promise<CreatorDocument[]> {
  const [result, invitationResult] = await Promise.all([
    fetchJson<{ documents?: CreatorDocument[] }>(
      "/creator/documents",
      undefined,
      { signal },
    ),
    fetchJson<{ invitations?: CreatorDocument[] }>(
      "/creator/document-invitations",
      undefined,
      { signal },
    ),
  ]);
  return [
    ...(result.documents ?? []),
    ...(invitationResult.invitations ?? []),
  ].filter((doc) => doc.status === "draft");
}

export async function createCreatorDocument(
  document: CreatorDocumentInput,
): Promise<CreatorDocument> {
  try {
    const result = await fetchJson<{
      documentId: string;
      serverVersion: number;
      documentHash: string;
      headRevision: number;
      updatedAt: string;
    }>("/creator/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(document),
    });
    return {
      ...document,
      serverVersion: result.serverVersion,
      documentHash: result.documentHash,
      headRevision: result.headRevision,
      serverUpdatedAt: result.updatedAt,
      status: "draft",
      collaboratorRole: "owner",
    } as CreatorDocument;
  } catch (error) {
    // A create response can be lost after COMMIT. Reconcile the stable client
    // ID before surfacing the error; never turn that retry into another row.
    try {
      const stored = await fetchCreatorDocument(document.id);
      if (
        commandFingerprint(canonicalDocumentBody(stored)) ===
        commandFingerprint(document)
      )
        return stored;
    } catch {
      /* preserve the original failure */
    }
    throw error;
  }
}

export async function fetchCreatorDocument(
  id: string,
  signal?: AbortSignal,
): Promise<CreatorDocument> {
  const result = await fetchJson<{ document: CreatorDocument }>(
    `/creator/documents/${encodeURIComponent(id)}`,
    undefined,
    { signal },
  );
  return result.document;
}

export async function renderCreatorDocumentFrame(
  id: string,
  pageIndex: number,
): Promise<Response> {
  const response = await fetchWithAuth(
    `/creator/documents/${encodeURIComponent(id)}/renders?pageIndex=${pageIndex}`,
  );
  if (!response.ok) {
    let details: unknown;
    try {
      details = await response.json();
    } catch {
      details = undefined;
    }
    throw new ApiRequestError(
      `Creator frame render failed (${response.status})`,
      response.status,
      details,
    );
  }
  return response;
}

export async function renderCreatorDocumentVideoExport(
  id: string,
): Promise<Response> {
  const response = await fetchWithAuth(
    `/creator/documents/${encodeURIComponent(id)}/exports?format=video`,
    { cache: "no-store", headers: { "Cache-Control": "no-cache" } },
  );
  if (!response.ok) {
    let details: unknown;
    try {
      details = await response.json();
    } catch {
      details = undefined;
    }
    throw new ApiRequestError(
      `Creator video export failed (${response.status})`,
      response.status,
      details,
    );
  }
  return response;
}

export async function fetchCreatorDocumentHistory(
  id: string,
  signal?: AbortSignal,
): Promise<{
  revisions: Array<{ id: string; revisionNumber: number; publishedAt: string }>;
  operations: Array<{
    id: string;
    actorId: string;
    operation: string;
    targetUserId: string | null;
    detail: Record<string, unknown>;
    createdAt: string;
  }>;
}> {
  const [revisions, operations] = await Promise.all([
    fetchJson<{
      revisions?: Array<{
        id: string;
        revisionNumber: number;
        publishedAt: string;
      }>;
    }>(`/creator/documents/${encodeURIComponent(id)}/revisions`, undefined, {
      signal,
    }),
    fetchJson<{
      operations?: Array<{
        id: string;
        actorId: string;
        operation: string;
        targetUserId: string | null;
        detail: Record<string, unknown>;
        createdAt: string;
      }>;
    }>(`/creator/documents/${encodeURIComponent(id)}/operations`, undefined, {
      signal,
    }),
  ]);
  return {
    revisions: revisions.revisions ?? [],
    operations: operations.operations ?? [],
  };
}

export async function saveCreatorDocument(
  document: CreatorDocument,
  expectedVersion: number,
): Promise<{ serverVersion: number; documentHash: string }> {
  const result = await fetchJson<{
    serverVersion: number;
    documentHash: string;
  }>("/creator/documents", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "If-Match": String(expectedVersion),
    },
    body: JSON.stringify(canonicalDocumentBody(document)),
  });
  return result;
}

export async function saveCreatorDocumentRecoverably(
  document: CreatorDocument,
  expectedVersion: number,
): Promise<{ serverVersion: number; documentHash: string }> {
  try {
    return await saveCreatorDocument(document, expectedVersion);
  } catch (saveError) {
    // A committed save can lose its response. Read the canonical row and
    // accept it only when the exact authored JSON (including unknown layers)
    // is present; otherwise preserve the version conflict for the editor.
    try {
      const current = await fetchCreatorDocument(document.id);
      if (
        commandFingerprint(canonicalDocumentBody(current)) ===
          commandFingerprint(canonicalDocumentBody(document)) &&
        typeof current.documentHash === "string"
      ) {
        return {
          serverVersion: current.serverVersion,
          documentHash: current.documentHash,
        };
      }
    } catch {
      /* the save outcome remains unresolved; do not retry blindly */
    }
    throw saveError;
  }
}

/** Save the editor's snapshot before publication, including when its cached
 * hash is missing. The save returns the authoritative hash for that snapshot. */
export async function prepareCreatorDocumentForPublication(
  document: CreatorDocument,
): Promise<CreatorDocument & { documentHash: string }> {
  const saved = await saveCreatorDocumentRecoverably(document, document.serverVersion);
  return { ...document, serverVersion: saved.serverVersion, documentHash: saved.documentHash };
}

export interface CreatorPublicationResult {
  ok: boolean;
  publicationId: string;
  targetId: string;
  destination: "look" | "poster" | "moodboard";
  revisionNumber: number;
  state: string;
}
export async function publishCreatorDocument(
  document: CreatorDocument,
  documentHash: string,
  idempotencyKey: string,
): Promise<CreatorPublicationResult> {
  const expectedMedia = document.pages.flatMap((page) =>
    page.layers.flatMap((layer) => {
      const payload = layer.payload;
      if (
        layer.type !== "media" ||
        typeof payload?.mediaFinalizationId !== "string" ||
        typeof payload.mediaUri !== "string"
      )
        return [];
      return [
        {
          layerId: layer.id,
          finalizationId: payload.mediaFinalizationId,
          ...(typeof payload.mediaAssetId === "string"
            ? { assetId: payload.mediaAssetId }
            : {}),
          mediaType: payload.mediaType ?? "image",
          suppliedUrl: payload.mediaUri,
          role: "primary",
        },
      ];
    }),
  );
  return fetchJson(
    `/creator/documents/${encodeURIComponent(document.id)}/publications`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        revision: document.version,
        destination: document.type,
        audience:
          document.metadata.visibility === "private" ? "private" : "public",
        expiresInHours: document.metadata.expiresInHours ?? 24,
        expectedMedia,
        compositionDocument: canonicalDocumentBody(document),
        expectedLockVersion: document.serverVersion,
        expectedDocumentHash: documentHash,
      }),
    },
  );
}

export async function lookupCreatorPublication(
  documentId: string,
  idempotencyKey: string,
): Promise<CreatorPublicationResult | null> {
  try {
    return await fetchJson(
      `/creator/documents/${encodeURIComponent(documentId)}/publications/${encodeURIComponent(idempotencyKey)}`,
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

interface CreatorPublicationAttemptCommand {
  document: CreatorDocument;
  documentHash: string;
}
interface CreatorScheduleAttemptCommand {
  document: CreatorDocument;
  dueAt: string;
}
export async function recoverPendingCreatorPublications(
  storage: Storage,
  ownerId: string,
): Promise<CreatorPublicationResult[]> {
  const prefix = `thryft.attempt.v1:${encodeURIComponent(ownerId)}:`;
  const operations: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const operation = decodeURIComponent(key.slice(prefix.length));
      if (
        operation.startsWith("creator-publication:") ||
        operation.startsWith("creator-schedule:")
      )
        operations.push(operation);
    } catch {
      /* malformed storage keys are ignored; attempt reads fail closed */
    }
  }
  const results: CreatorPublicationResult[] = [];
  for (const operation of operations) {
    const attempt = readAttempt<
      CreatorPublicationAttemptCommand | CreatorScheduleAttemptCommand
    >(storage, ownerId, operation);
    if (!attempt) continue;
    const documentId = attempt.command.document.id;
    if (operation.startsWith("creator-schedule:")) {
      await executeRecoverableCommand({
        storage,
        owner: ownerId,
        operation,
        command: attempt.command as CreatorScheduleAttemptCommand,
        newKey: () =>
          `web-sched-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
        lookup: (key) => lookupCreatorSchedule(documentId, key),
        submit: (key, command) =>
          scheduleCreatorDocument(command.document, command.dueAt, key),
      });
    } else {
      results.push(
        await executeRecoverableCommand({
          storage,
          owner: ownerId,
          operation,
          command: attempt.command as CreatorPublicationAttemptCommand,
          newKey: () =>
            `web-pub-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
          lookup: (key) => lookupCreatorPublication(documentId, key),
          submit: (key, command) =>
            publishCreatorDocument(command.document, command.documentHash, key),
        }),
      );
    }
  }
  return results;
}

/** Resolve an in-flight publication for this document before allowing another
 *  document mutation. The stored revision/hash/command is authoritative until
 *  the server confirms its result. */
export async function recoverCreatorDocumentPublication(
  storage: Storage,
  ownerId: string,
  documentId: string,
): Promise<CreatorPublicationResult | null> {
  const operation = `creator-publication:${documentId}`;
  const attempt = readAttempt<CreatorPublicationAttemptCommand>(
    storage,
    ownerId,
    operation,
  );
  if (!attempt) return null;
  return executeRecoverableCommand({
    storage,
    owner: ownerId,
    operation,
    command: attempt.command,
    newKey: () => `web-pub-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
    lookup: (key) => lookupCreatorPublication(documentId, key),
    submit: (key, command) =>
      publishCreatorDocument(command.document, command.documentHash, key),
  });
}

/** Export saves the document first, so it must not advance the saved revision
 * while a publication of the previous revision is awaiting reconciliation. */
export function assertNoPendingCreatorPublication(
  storage: Storage,
  ownerId: string,
  documentId: string,
): void {
  if (readAttempt(storage, ownerId, `creator-publication:${documentId}`)) {
    throw new Error("A previous publication needs recovery. Select Publish now or Save document before exporting.");
  }
}

export async function recoverCreatorDocumentSchedule(
  storage: Storage,
  ownerId: string,
  documentId: string,
): Promise<unknown | null> {
  const operation = `creator-schedule:${documentId}`;
  const attempt = readAttempt<CreatorScheduleAttemptCommand>(
    storage,
    ownerId,
    operation,
  );
  if (!attempt) return null;
  return executeRecoverableCommand({
    storage,
    owner: ownerId,
    operation,
    command: attempt.command,
    newKey: () =>
      `web-sched-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
    lookup: (key) => lookupCreatorSchedule(documentId, key),
    submit: (key, command) =>
      scheduleCreatorDocument(command.document, command.dueAt, key),
  });
}

/** A schedule whose response was lost must be reconciled before another
 * document mutation can replace its saved revision or cancel a stale view. */
export function assertNoPendingCreatorSchedule(
  storage: Storage,
  ownerId: string,
  documentId: string,
): void {
  if (readAttempt(storage, ownerId, `creator-schedule:${documentId}`)) {
    throw new Error("A previous schedule needs recovery. Choose a date and select Save and schedule before continuing.");
  }
}

export async function publishCreatorDocumentRecoverably(
  storage: Storage,
  ownerId: string,
  document: CreatorDocument,
  documentHash: string,
): Promise<CreatorPublicationResult> {
  return executeRecoverableCommand<
    CreatorPublicationAttemptCommand,
    CreatorPublicationResult
  >({
    storage,
    owner: ownerId,
    operation: `creator-publication:${document.id}`,
    command: { document, documentHash },
    newKey: () => `web-pub-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
    lookup: (key) => lookupCreatorPublication(document.id, key),
    submit: (key, command) =>
      publishCreatorDocument(command.document, command.documentHash, key),
  });
}

export async function scheduleCreatorDocumentRecoverably(
  storage: Storage,
  ownerId: string,
  document: CreatorDocument,
  dueAt: string,
): Promise<unknown> {
  return executeRecoverableCommand<CreatorScheduleAttemptCommand, unknown>({
    storage,
    owner: ownerId,
    operation: `creator-schedule:${document.id}`,
    command: { document, dueAt },
    newKey: () =>
      `web-sched-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
    lookup: (key) => lookupCreatorSchedule(document.id, key),
    submit: (key, command) =>
      scheduleCreatorDocument(command.document, command.dueAt, key),
  });
}

export async function deleteCreatorDocument(id: string): Promise<void> {
  await fetchJson(`/creator/documents/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function scheduleCreatorDocument(
  document: CreatorDocument,
  dueAt: string,
  idempotencyKey: string,
): Promise<unknown> {
  const expectedMedia = document.pages.flatMap((page) =>
    page.layers.flatMap((layer) => {
      const payload = layer.payload;
      if (
        layer.type !== "media" ||
        typeof payload?.mediaFinalizationId !== "string" ||
        typeof payload.mediaUri !== "string"
      )
        return [];
      return [
        {
          layerId: layer.id,
          finalizationId: payload.mediaFinalizationId,
          ...(typeof payload.mediaAssetId === "string"
            ? { assetId: payload.mediaAssetId }
            : {}),
          mediaType: payload.mediaType ?? "image",
          suppliedUrl: payload.mediaUri,
          role: "primary",
        },
      ];
    }),
  );
  return fetchJson(
    `/creator/documents/${encodeURIComponent(document.id)}/schedule`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        dueAt,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        publishCommand: {
          revision: document.version,
          destination: document.type,
          audience:
            document.metadata.visibility === "private" ? "private" : "public",
          expiresInHours: document.metadata.expiresInHours ?? 24,
          expectedMedia,
          compositionDocument: canonicalDocumentBody(document),
          expectedLockVersion: document.serverVersion,
          ...(typeof document.documentHash === "string"
            ? { expectedDocumentHash: document.documentHash }
            : {}),
        },
      }),
    },
  );
}

export async function lookupCreatorSchedule(
  documentId: string,
  idempotencyKey: string,
): Promise<Record<string, unknown> | null> {
  try {
    return await fetchJson(
      `/creator/documents/${encodeURIComponent(documentId)}/schedule/${encodeURIComponent(idempotencyKey)}`,
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

export async function cancelCreatorDocumentSchedule(id: string): Promise<void> {
  await fetchJson(`/creator/documents/${encodeURIComponent(id)}/schedule`, {
    method: "DELETE",
  });
}

export async function fetchCreatorDocumentSchedule(
  id: string,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  const result = await fetchJson<{ schedule: Record<string, unknown> | null }>(
    `/creator/documents/${encodeURIComponent(id)}/schedule`,
    undefined,
    { signal },
  );
  return result.schedule;
}

export interface CreatorCollaborator {
  userId: string;
  username?: string | null;
  displayName?: string | null;
  avatar?: string | null;
  role: "owner" | "editor" | "viewer";
  state: string;
  joinedAt: string;
}
export async function fetchCreatorCollaborators(
  id: string,
): Promise<CreatorCollaborator[]> {
  return (
    (
      await fetchJson<{ collaborators: CreatorCollaborator[] }>(
        `/creator/documents/${encodeURIComponent(id)}/collaborators`,
      )
    ).collaborators ?? []
  );
}
export async function inviteCreatorCollaborator(
  id: string,
  userId: string,
  role: "editor" | "viewer",
): Promise<void> {
  await fetchJson(
    `/creator/documents/${encodeURIComponent(id)}/collaborators`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, role }),
    },
  );
}
export async function setCreatorCollaboratorRole(
  id: string,
  userId: string,
  role: "editor" | "viewer",
): Promise<void> {
  await fetchJson(
    `/creator/documents/${encodeURIComponent(id)}/collaborators/${encodeURIComponent(userId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    },
  );
}
export async function removeCreatorCollaborator(
  id: string,
  userId: string,
): Promise<void> {
  await fetchJson(
    `/creator/documents/${encodeURIComponent(id)}/collaborators/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
}
export async function acceptCreatorInvitation(
  id: string,
  userId: string,
): Promise<void> {
  await fetchJson(
    `/creator/documents/${encodeURIComponent(id)}/collaborators/${encodeURIComponent(userId)}/accept`,
    { method: "POST" },
  );
}
export async function fetchCreatorPresence(
  id: string,
): Promise<Array<{ userId: string; activity: string; lastSeenAt: string }>> {
  return (
    (
      await fetchJson<{
        presence: Array<{
          userId: string;
          activity: string;
          lastSeenAt: string;
        }>;
      }>(`/creator/documents/${encodeURIComponent(id)}/presence`)
    ).presence ?? []
  );
}
export async function heartbeatCreatorPresence(
  id: string,
  socketId: string,
): Promise<void> {
  await fetchJson(`/creator/documents/${encodeURIComponent(id)}/presence`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ socketId, activity: "editing" }),
  });
}
export async function clearCreatorPresence(
  id: string,
  socketId: string,
): Promise<void> {
  await fetchJson(
    `/creator/documents/${encodeURIComponent(id)}/presence?socketId=${encodeURIComponent(socketId)}`,
    { method: "DELETE" },
  );
}
export async function fetchContentCredentials(
  assetId: string,
): Promise<Array<Record<string, unknown>>> {
  return (
    (
      await fetchJson<{ credentials: Array<Record<string, unknown>> }>(
        `/media/${encodeURIComponent(assetId)}/content-credentials`,
      )
    ).credentials ?? []
  );
}
export async function attachContentCredentials(
  assetId: string,
  manifest: Record<string, unknown>,
  hasAiDisclosure: boolean,
): Promise<void> {
  await fetchJson(`/media/${encodeURIComponent(assetId)}/content-credentials`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      manifest,
      specVersion: "2.4",
      claimGenerator: "Thryftverse Web",
      source: "platform",
      assertionTypes: ["c2pa.actions"],
      hasAiDisclosure,
    }),
  });
}

// ── Shared field types (mirrors the Zod bodies in backend routes) ──────────

export type MediaKind = "image" | "video";
export type ContentStatus = "draft" | "published" | "archived";
export type LookVisibility = "public" | "followers" | "private";

/** Normalised pin on a look's media — x/y are fractions of the frame. */
export interface LookTagInput {
  /** Client tag id — the server namespaces row ids as `${lookId}_${id}`. */
  id: string;
  listingId?: string;
  label?: string;
  x: number;
  y: number;
}

/** Durable upload receipt from uploadMediaFile — what the backend verifies. */
export interface StagedMediaReceipt {
  publicUrl: string;
  finalizationId: string;
  mediaAssetId: string | null;
  mediaType: MediaKind;
}

// ── Look writes ───────────────────────────────────────────────────────────

export interface CreateLookBody {
  id: string;
  title?: string;
  caption?: string;
  mediaUrl: string;
  mediaFinalizationId?: string;
  mediaAssetId?: string;
  mediaType?: MediaKind;
  visibility?: LookVisibility;
  tags?: LookTagInput[];
  status?: ContentStatus;
}

export type UpdateLookBody = Partial<Omit<CreateLookBody, "id">>;

/** POST /looks — create; the id is the publication idempotency key. */
export async function createLook(
  body: CreateLookBody,
): Promise<{ ok: boolean; lookId: string }> {
  return fetchJson("/looks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** PATCH /looks/:id — owner edit; also the draft→publish transition. */
export async function updateLook(
  lookId: string,
  body: UpdateLookBody,
): Promise<{ ok: boolean; lookId: string }> {
  return fetchJson(`/looks/${encodeURIComponent(lookId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** DELETE /looks/:id — discard (drafts) or remove (published), owner/admin. */
export async function deleteLook(lookId: string): Promise<{ ok: boolean }> {
  return fetchJson(`/looks/${encodeURIComponent(lookId)}`, {
    method: "DELETE",
  });
}

// ── Poster/story writes ───────────────────────────────────────────────────

export interface PosterStoryFrameInput {
  id: string;
  mediaType: "image" | "video" | "text";
  mediaUrl?: string;
  mediaFinalizationId?: string;
  mediaAssetId?: string;
  caption?: string;
  durationMs?: number;
  sortOrder?: number;
}

export interface CreatePosterStoryBody {
  id: string;
  audience?: "public" | "private";
  allowReplies?: boolean;
  allowReactions?: boolean;
  expiresInHours?: number;
  frames: PosterStoryFrameInput[];
}

/** POST /poster-stories — the story entity /poster/[id] resolves. */
export async function createPosterStory(
  body: CreatePosterStoryBody,
): Promise<{ ok: boolean; storyId: string }> {
  return fetchJson("/poster-stories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface UpsertPosterBody {
  id: string;
  mediaUrl?: string;
  mediaFinalizationId?: string;
  caption?: string;
  status?: ContentStatus;
  expiryHours?: number;
}

/**
 * POST /posters — plain poster row, upserted by id. Web uses this
 * exclusively for poster *drafts* (status:'draft'); publishing goes through
 * /poster-stories so the result resolves on the story detail route.
 */
export async function upsertPoster(
  body: UpsertPosterBody,
): Promise<{ ok: boolean; posterId: string }> {
  return fetchJson("/posters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** DELETE /posters/:id — discard a poster draft row (owner/admin). */
export async function deletePoster(posterId: string): Promise<{ ok: boolean }> {
  return fetchJson(`/posters/${encodeURIComponent(posterId)}`, {
    method: "DELETE",
  });
}

// ── Drafts (status-filtered entity lists — the backend draft endpoints) ────

interface DraftBase {
  id: string;
  kind: "look" | "poster";
  mediaUrl: string;
  mediaType: MediaKind;
  createdAt?: string;
}

export interface LookDraft extends DraftBase {
  kind: "look";
  title: string;
  caption: string;
  visibility: LookVisibility;
  tags: LookTagInput[];
  mediaFinalizationId?: string;
  mediaAssetId?: string;
}

export interface PosterDraft extends DraftBase {
  kind: "poster";
  caption: string;
  expiryHours: number;
  mediaFinalizationId?: string;
  mediaAssetId?: string;
}

export type CreatorDraft = LookDraft | PosterDraft;

/** GET /looks?status=draft — the route scopes non-published status to the
 *  caller's own rows, so this is exactly "my look drafts". */
export async function fetchLookDrafts(
  signal?: AbortSignal,
): Promise<LookDraft[]> {
  const res = await fetchJson<{ items?: Array<Record<string, unknown>> }>(
    "/looks?status=draft&limit=50",
    undefined,
    { signal },
  );
  return (res.items ?? [])
    .filter((row) => row.status === "draft")
    .map((row) => ({
      kind: "look" as const,
      id: String(row.id),
      title: typeof row.title === "string" ? row.title : "",
      caption: typeof row.caption === "string" ? row.caption : "",
      mediaUrl: String(row.mediaUrl ?? ""),
      mediaFinalizationId:
        typeof row.mediaFinalizationId === "string"
          ? row.mediaFinalizationId
          : undefined,
      mediaAssetId:
        typeof row.mediaAssetId === "string" ? row.mediaAssetId : undefined,
      mediaType:
        row.mediaType === "video" ? ("video" as const) : ("image" as const),
      visibility: (row.visibility === "followers" ||
      row.visibility === "private"
        ? row.visibility
        : "public") as LookVisibility,
      tags: (Array.isArray(row.tags) ? row.tags : [])
        .map((t): LookTagInput | null => {
          const tag = t as Record<string, unknown>;
          const x = Number(tag.x);
          const y = Number(tag.y);
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
          // Server row ids are namespaced `${lookId}_${clientTagId}` —
          // strip the prefix so a resumed draft doesn't re-prefix on save.
          const rawId = String(tag.id ?? `tag_${x}_${y}`);
          const prefix = `${String(row.id)}_`;
          return {
            id: rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId,
            listingId:
              typeof tag.listingId === "string" ? tag.listingId : undefined,
            label: typeof tag.label === "string" ? tag.label : undefined,
            x: Math.min(1, Math.max(0, x)),
            y: Math.min(1, Math.max(0, y)),
          };
        })
        .filter((t): t is LookTagInput => t !== null),
      createdAt: typeof row.createdAt === "string" ? row.createdAt : undefined,
    }));
}

/** GET /posters?creatorId=&status=draft — caller's poster draft rows.
 *  (The route doesn't self-scope drafts, so creatorId must be passed.) */
export async function fetchPosterDrafts(
  creatorId: string,
  signal?: AbortSignal,
): Promise<PosterDraft[]> {
  const usp = new URLSearchParams({ creatorId, status: "draft", limit: "50" });
  const res = await fetchJson<{ items?: Array<Record<string, unknown>> }>(
    `/posters?${usp.toString()}`,
    undefined,
    { signal },
  );
  return (res.items ?? [])
    .filter((row) => row.status === "draft")
    .map((row) => {
      const mediaUrl = String(row.mediaUrl ?? "");
      return {
        kind: "poster" as const,
        id: String(row.id),
        caption: typeof row.caption === "string" ? row.caption : "",
        mediaUrl,
        mediaFinalizationId:
          typeof row.mediaFinalizationId === "string"
            ? row.mediaFinalizationId
            : undefined,
        mediaAssetId:
          typeof row.mediaAssetId === "string" ? row.mediaAssetId : undefined,
        // POST /posters recompute writes media_type only when a
        // finalization id is attached — a re-saved draft can report null,
        // so fall back to the URL extension for the video glyph.
        mediaType: (row.mediaType === "video" || isVideoUri(mediaUrl)
          ? "video"
          : "image") as MediaKind,
        expiryHours: typeof row.expiryHours === "number" ? row.expiryHours : 24,
        createdAt:
          typeof row.createdAt === "string" ? row.createdAt : undefined,
      };
    });
}

/** The merged draft tray — look + poster rows, newest first. */
export async function fetchCreatorDrafts(
  creatorId: string,
  signal?: AbortSignal,
): Promise<CreatorDraft[]> {
  const [looks, posters] = await Promise.all([
    fetchLookDrafts(signal),
    fetchPosterDrafts(creatorId, signal),
  ]);
  return [...looks, ...posters].sort((a, b) =>
    (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
  );
}
