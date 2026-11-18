// ── Presence session registry ──────────────────────────────────────
// `CreatorPublicationTools` mounts in two places at once: inside the
// publish sheet's review scroll AND inside the editor's sharing modal.
// Both instances heartbeat the same document for the same user — with a
// per-mount socketId the server records two presence rows and "Editing
// now" lists the same person twice.
//
// A presence session is one logical editing presence per document: every
// mounted tools panel shares the socketId, and the row is cleared only
// when the LAST panel releases it. Heartbeats from surviving mounts keep
// the row alive — releasing one mount never ends presence the other still
// needs.
import { clearPresence } from '../../services/creatorPublicationsApi';

interface PresenceSession {
  socketId: string;
  refs: number;
}

const sessions = new Map<string, PresenceSession>();

function newSocketId(): string {
  return `native_${Math.random().toString(36).slice(2)}`;
}

export interface PresenceSessionHandle {
  /** The shared socket id to heartbeat/clear under. */
  socketId: string;
  /** Decrement the mount count; clears server presence at zero. */
  release: () => void;
}

/**
 * Acquire (or join) the presence session for a document. Returns a
 * handle whose `release` must be called exactly once — typically from
 * the mounting effect's cleanup.
 */
export function acquirePresenceSession(documentId: string): PresenceSessionHandle {
  let session = sessions.get(documentId);
  if (!session) {
    session = { socketId: newSocketId(), refs: 0 };
    sessions.set(documentId, session);
  }
  const owned = session;
  owned.refs += 1;
  let released = false;
  return {
    socketId: owned.socketId,
    release: () => {
      // Idempotent — a double cleanup must not drive refs negative or
      // clear presence a later mount just acquired.
      if (released) return;
      released = true;
      owned.refs -= 1;
      if (owned.refs <= 0) {
        sessions.delete(documentId);
        void clearPresence(documentId, owned.socketId).catch(() => {});
      }
    },
  };
}

/** Test hook — drops every session without touching the server. */
export function resetPresenceSessions(): void {
  sessions.clear();
}
