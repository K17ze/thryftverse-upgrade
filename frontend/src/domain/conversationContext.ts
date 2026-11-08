// The chat transaction-context wire shape is canonical in
// packages/contracts/chat — re-exported under the domain name so existing
// imports keep working while the contract stays the single source of truth
// (backend routes/chat.ts context projection).
export type { ChatConversationContext as ConversationContext } from '../../../packages/contracts/chat';
