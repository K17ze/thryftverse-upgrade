import { CreatorDocumentSchema } from "./document";
import type { CreatorDocument } from "../api/services/creator";

const STORAGE_PREFIX = "thryftverse.creator.local-recovery.v1";

export interface CreatorLocalDraftRecovery {
  schemaVersion: 1;
  ownerId: string;
  documentId: string;
  revision: string;
  savedAt: string;
  baseServerVersion: number;
  document: CreatorDocument;
}

type RecoveryStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function recoveryKey(ownerId: string, documentId: string): string {
  return `${STORAGE_PREFIX}:${encodeURIComponent(ownerId)}:${encodeURIComponent(documentId)}`;
}

function fingerprint(value: unknown): string | null {
  try {
    return JSON.stringify(value) ?? null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Read only an owner/document-matched record that validates as a creator document. */
export function readCreatorLocalDraftRecovery(
  storage: RecoveryStorage,
  ownerId: string,
  documentId: string,
): CreatorLocalDraftRecovery | null {
  try {
    const raw = storage.getItem(recoveryKey(ownerId, documentId));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.schemaVersion !== 1) return null;
    if (value.ownerId !== ownerId || value.documentId !== documentId) return null;
    if (typeof value.revision !== "string" || typeof value.savedAt !== "string") return null;
    if (typeof value.baseServerVersion !== "number" || !Number.isInteger(value.baseServerVersion)) return null;
    const parsed = CreatorDocumentSchema.safeParse(value.document);
    if (!parsed.success || parsed.data.id !== documentId) return null;
    // Return the original payload after validation so unknown API fields survive recovery.
    return { ...value, document: value.document as CreatorDocument } as CreatorLocalDraftRecovery;
  } catch {
    return null;
  }
}

/** Store a validated local snapshot. Storage failures never interrupt editing. */
export function writeCreatorLocalDraftRecovery(
  storage: RecoveryStorage,
  ownerId: string,
  document: CreatorDocument,
): CreatorLocalDraftRecovery | null {
  const parsed = CreatorDocumentSchema.safeParse(document);
  if (!ownerId || !parsed.success) return null;
  try {
    const key = recoveryKey(ownerId, document.id);
    const existing = readCreatorLocalDraftRecovery(storage, ownerId, document.id);
    if (existing && fingerprint(existing.document) === fingerprint(document)) return existing;
    const record: CreatorLocalDraftRecovery = {
      schemaVersion: 1,
      ownerId,
      documentId: document.id,
      revision: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
      savedAt: new Date().toISOString(),
      baseServerVersion: document.serverVersion,
      document,
    };
    storage.setItem(key, JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

/** Clear only when the persisted revision still contains the confirmed save snapshot. */
export function clearCreatorLocalDraftRecoveryIfMatches(
  storage: RecoveryStorage,
  ownerId: string,
  documentId: string,
  confirmedDocument: CreatorDocument,
): boolean {
  try {
    const current = readCreatorLocalDraftRecovery(storage, ownerId, documentId);
    if (!current || fingerprint(current.document) !== fingerprint(confirmedDocument)) return false;
    storage.removeItem(recoveryKey(ownerId, documentId));
    return true;
  } catch {
    return false;
  }
}

/** Discard only the revision the user saw in the recovery prompt. */
export function discardCreatorLocalDraftRecoveryRevision(
  storage: RecoveryStorage,
  ownerId: string,
  documentId: string,
  revision: string,
): boolean {
  try {
    const current = readCreatorLocalDraftRecovery(storage, ownerId, documentId);
    if (!current || current.revision !== revision) return false;
    storage.removeItem(recoveryKey(ownerId, documentId));
    return true;
  } catch {
    return false;
  }
}
