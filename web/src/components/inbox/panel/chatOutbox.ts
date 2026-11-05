import type { SendChatMessageInput } from '@/lib/hooks/queries';

export interface ChatOutboxRecord { ownerId: string; conversationId: string; clientMessageId: string; createdAt: string; input: SendChatMessageInput; state: 'sending' | 'failed' }
const DB = 'thryftverse-chat-outbox-v1';
const STORE = 'messages';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function dbKey(ownerId: string, conversationId: string, clientMessageId: string) { return `${ownerId}\u0000${conversationId}\u0000${clientMessageId}`; }

export async function saveChatOutbox(record: ChatOutboxRecord): Promise<void> {
  if (typeof indexedDB === 'undefined') throw new Error('Durable message retry storage is unavailable');
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ ...record, key: dbKey(record.ownerId, record.conversationId, record.clientMessageId) });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('Outbox write aborted'));
    });
  } finally { db.close(); }
}

export async function readChatOutbox(ownerId: string, conversationId: string): Promise<ChatOutboxRecord[]> {
  if (typeof indexedDB === 'undefined') throw new Error('Durable message retry storage is unavailable');
  const db = await openDb();
  try {
    return await new Promise<ChatOutboxRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve((request.result as Array<ChatOutboxRecord & { key: string }>).filter((r) => r.ownerId === ownerId && r.conversationId === conversationId));
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function removeChatOutbox(ownerId: string, conversationId: string, clientMessageId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') throw new Error('Durable message retry storage is unavailable');
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(dbKey(ownerId, conversationId, clientMessageId)); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('Outbox removal aborted')); });
  } finally { db.close(); }
}
