/**
 * Conversation-agents service — mirrors mobile botsApi/chatApi chat-bot
 * routes: the deployable catalog (GET /chat/bots), a conversation's
 * deployments (GET /chat/conversations/:id/bots), and the deploy/undeploy
 * edges (POST .../bots/:botId/deploy, DELETE .../bots/:botId).
 */

import { fetchJson } from '../http';
import type {
  ConversationAgent,
  ConversationBotDeployment,
} from '@/lib/contracts/conversationAgents';

/** Raw /chat/bots row — the ApiBotPayload the mobile mapper consumes. */
interface ApiBotPayload {
  id: string;
  slug?: string;
  name: string;
  description?: string;
  commandHint?: string;
  category?: ConversationAgent['category'];
  status?: ConversationAgent['status'];
  permissions?: string[];
  type?: 'system' | 'custom';
  ownerId?: string;
  isDraft?: boolean;
  isDisabled?: boolean;
  runtimeMode?: string;
  icon?: string;
  agentConfig?: ConversationAgent['agentConfig'];
  runtimeReady?: boolean;
  runtimeReadinessReason?: string;
}

function mapApiBot(payload: ApiBotPayload): ConversationAgent {
  return {
    id: payload.id,
    slug: payload.slug ?? payload.id,
    name: payload.name,
    description: payload.description ?? '',
    commandHint: payload.commandHint ?? '',
    category: payload.category ?? 'assistant',
    status: payload.status ?? 'backend-required',
    permissions: payload.permissions ?? ['read_messages', 'send_messages'],
    type: payload.type ?? 'system',
    ownerId: payload.ownerId ?? undefined,
    isDraft: payload.isDraft ?? false,
    isDisabled: payload.isDisabled ?? false,
    runtimeMode: payload.runtimeMode ?? 'backend',
    icon: payload.icon ?? undefined,
    agentConfig: payload.agentConfig ?? undefined,
    // Mirrors mobile: only non-AI runtimes are assumed executable when the
    // flag is absent.
    runtimeReady: payload.runtimeReady ?? payload.runtimeMode !== 'ai',
    runtimeReadinessReason: payload.runtimeReadinessReason ?? undefined,
  };
}

/** Deployable catalog — GET /chat/bots (system + viewer's custom agents). */
export async function fetchChatAgents(
  signal?: AbortSignal,
): Promise<ConversationAgent[]> {
  const payload = await fetchJson<{ ok?: boolean; items?: ApiBotPayload[] }>(
    '/chat/bots',
    undefined,
    { signal },
  );
  return (payload.items ?? []).map(mapApiBot);
}

/** Installed agents — GET /chat/conversations/:id/bots. */
export async function fetchConversationAgentDeployments(
  conversationId: string,
  signal?: AbortSignal,
): Promise<ConversationBotDeployment[]> {
  const payload = await fetchJson<{
    ok?: boolean;
    items?: ConversationBotDeployment[];
  }>(`/chat/conversations/${encodeURIComponent(conversationId)}/bots`, undefined, {
    signal,
  });
  return payload.items ?? [];
}

/** Install an agent — POST .../bots/:botId/deploy. */
export async function deployConversationAgent(
  conversationId: string,
  botId: string,
): Promise<void> {
  const payload = await fetchJson<{ ok?: boolean; installed?: boolean }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/bots/${encodeURIComponent(botId)}/deploy`,
    { method: 'POST' },
  );
  if (payload.ok === false) throw new Error('Failed to deploy agent');
}

/** Remove an agent — DELETE .../bots/:botId. */
export async function undeployConversationAgent(
  conversationId: string,
  botId: string,
): Promise<void> {
  const payload = await fetchJson<{ ok?: boolean; removed?: boolean }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/bots/${encodeURIComponent(botId)}`,
    { method: 'DELETE' },
  );
  if (payload.ok === false) throw new Error('Failed to remove agent');
}

// ── Suggested replies ─────────────────────────────────────────────────
// Port of mobile chatAgentsApi getAgentSuggestions(conversationId,
// lastMessage): deterministic suggestion grammar derived from the
// deployed agents — the same pills the SuggestedRepliesBar renders. The
// native function reads an in-memory registry; the web port reads the
// deployment rows the bots API (or fixtures) already returned — same
// data, no second fetch. Suggestions are fillable drafts, never sent,
// and moderation/command agents contribute nothing (they answer slash
// commands, not chat context).

export type SuggestedReplyType = 'question' | 'answer' | 'offer' | 'info';

export interface SuggestedReply {
  text: string;
  type: SuggestedReplyType;
  /** 0..1 — how confident the agent is in this suggestion. */
  confidence: number;
}

export function getAgentSuggestions(
  deployments: ConversationBotDeployment[],
  lastMessage: string,
): SuggestedReply[] {
  if (deployments.length === 0) return [];

  const lower = lastMessage.toLowerCase();
  const replies: SuggestedReply[] = [];

  for (const deployment of deployments) {
    // Custom agents suggest their own declared starter prompts — the
    // agent-authored grammar, not a client invention.
    if (deployment.botType === 'custom') {
      const starters = deployment.agentConfig?.starterPrompts ?? [];
      for (const text of starters) {
        if (text) replies.push({ text, type: 'question', confidence: 0.7 });
      }
      if (starters.every((s) => !s)) {
        replies.push({
          text: 'Tell me more about what you need.',
          type: 'question',
          confidence: 0.6,
        });
      }
      continue;
    }

    switch (deployment.botCategory) {
      case 'assistant':
        // Native shopping_assistant grammar.
        if (lower.includes('size') || lower.includes('available')) {
          replies.push({
            text: 'Is this still available in a size M?',
            type: 'question',
            confidence: 0.82,
          });
        }
        replies.push({
          text: 'Can you show me similar items under £40?',
          type: 'question',
          confidence: 0.74,
        });
        break;
      case 'commerce':
        // Native negotiator grammar.
        replies.push({
          text: 'Would you accept £30 including postage?',
          type: 'offer',
          confidence: 0.78,
        });
        replies.push({
          text: 'Is there any flexibility on the price?',
          type: 'question',
          confidence: 0.69,
        });
        break;
      case 'styling':
        // Native style_advisor grammar.
        replies.push({
          text: 'What would this pair well with?',
          type: 'question',
          confidence: 0.71,
        });
        break;
      case 'automation':
        // Native listing_helper grammar.
        replies.push({
          text: 'Want tips to make your listing stand out?',
          type: 'info',
          confidence: 0.66,
        });
        break;
      case 'safety':
        // Safety agents flag risk instead of chatting — the suggestion
        // only surfaces on off-platform payment vocabulary.
        if (
          lower.includes('cash') ||
          lower.includes('paypal') ||
          lower.includes('wire')
        ) {
          replies.push({
            text: 'Keep payments in Thryftverse to stay protected.',
            type: 'info',
            confidence: 0.91,
          });
        }
        break;
      case 'moderation':
      default:
        break;
    }
  }

  // De-duplicate by text and cap at 4 for the horizontal bar.
  const seen = new Set<string>();
  return replies
    .filter((reply) => {
      if (seen.has(reply.text)) return false;
      seen.add(reply.text);
      return true;
    })
    .slice(0, 4);
}
