import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class ApiRequestError extends Error {
    constructor(message: string, readonly status: number) {
      super(message);
    }
  },
}));

import { updateAgentBot } from '@/lib/api/services/agents';
import type { AgentBot } from '@/lib/contracts/agents';

/**
 * The browser could create, publish, version and roll back an agent but could
 * not change one (AGENT-01). These assertions pin the two things `PATCH
 * /bots/:botId` makes easy to get wrong: the instructions must be rewritten from
 * the new name/description, and the request must restate the current status so
 * the route's "sending agentConfig implies available" default cannot silently
 * enable a draft.
 */
function bot(overrides: Partial<AgentBot> = {}): AgentBot {
  return {
    id: 'bot_1',
    name: 'Sneaker Scout',
    purpose: 'Finds rare sneakers',
    description: 'Finds rare sneakers',
    category: 'automation',
    permissions: ['reply_in_chat'],
    status: 'available',
    enabled: true,
    isDraft: true,
    canToggle: true,
    runtimeReady: true,
    runtimeReadinessReason: null,
    createdAt: '2026-11-01T00:00:00Z',
    agentConfig: {
      instructions: 'You are Sneaker Scout, a Thryftverse agent. Finds rare sneakers',
      model: 'gpt-4.1-mini',
      triggerMode: 'mention',
    },
    ...overrides,
  } as AgentBot;
}

describe('updateAgentBot', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  it('rewrites the instructions and command hint from the new name', async () => {
    await updateAgentBot('bot_1', bot(), { name: 'Grail Hunter', description: 'Hunts grails' });

    expect(transport.fetchJson).toHaveBeenCalledTimes(1);
    const [path, init] = transport.fetchJson.mock.calls[0];
    expect(path).toBe('/bots/bot_1');
    expect(init.method).toBe('PATCH');
    const body = JSON.parse(init.body);
    expect(body.name).toBe('Grail Hunter');
    expect(body.commandHint).toBe('/grail-hunter');
    expect(body.description).toBe('Hunts grails');
    expect(body.agentConfig.instructions).toContain('You are Grail Hunter');
    expect(body.agentConfig.instructions).toContain('Hunts grails');
  });

  it('restates the current status so a draft is never silently enabled', async () => {
    const draft = bot({ status: 'disabled', enabled: false });

    await updateAgentBot('bot_1', draft, { description: 'Now with better photos' });

    const body = JSON.parse(transport.fetchJson.mock.calls[0][1].body);
    expect(body.status).toBe('disabled');
    expect(body.agentConfig).toBeDefined();
  });

  it('sends only permissions when the identity has not changed', async () => {
    await updateAgentBot('bot_1', bot(), { permissions: ['reply_in_chat', 'read_listings'] });

    const body = JSON.parse(transport.fetchJson.mock.calls[0][1].body);
    expect(body).toEqual({ permissions: ['reply_in_chat', 'read_listings'] });
    expect(body.agentConfig).toBeUndefined();
  });

  it('maps a display category back to its wire key', async () => {
    await updateAgentBot('bot_1', bot(), { category: 'safety' });

    const body = JSON.parse(transport.fetchJson.mock.calls[0][1].body);
    expect(body.category).toBe('safety');
  });

  it('does nothing when the edit changes nothing', async () => {
    await updateAgentBot('bot_1', bot(), { name: 'Sneaker Scout', description: 'Finds rare sneakers' });

    expect(transport.fetchJson).not.toHaveBeenCalled();
  });
});
