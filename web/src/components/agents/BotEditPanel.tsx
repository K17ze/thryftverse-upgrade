'use client';

/**
 * BotEditPanel — the owner-side editor for an existing agent.
 *
 * The browser could create, publish, version, roll back and playground an
 * agent, but not change one: the only way to rename it or fix its job
 * description was to delete it and start again. `PATCH /bots/:botId` has always
 * supported the edit; this is the affordance.
 *
 * Only rendered for `bot.canToggle === true` (the owner's own custom bots) —
 * the directory and the stock assistants stay read-only.
 */

import { useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import * as agentApi from '@/lib/api/services/agents';
import { parseApiError } from '@/lib/api/http';
import type { AgentBot } from '@/lib/contracts/agents';

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 500;

const CATEGORY_OPTIONS: Array<{ value: AgentBot['category']; label: string }> = [
  { value: 'automation', label: 'Automation' },
  { value: 'assistant', label: 'Assistant' },
  { value: 'commerce', label: 'Commerce' },
  { value: 'safety', label: 'Safety' },
  { value: 'styling', label: 'Styling' },
];

export function BotEditPanel({
  bot,
  onSaved,
}: {
  bot: AgentBot;
  onSaved: () => void | Promise<void>;
}) {
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(bot.name);
  const [description, setDescription] = useState(bot.description);
  const [category, setCategory] = useState<AgentBot['category']>(bot.category);
  const [busy, setBusy] = useState(false);

  const dirty =
    name.trim() !== bot.name ||
    description.trim() !== bot.description ||
    category !== bot.category;
  const valid =
    name.trim().length >= 2 &&
    description.trim().length >= 2 &&
    name.trim().length <= TITLE_MAX &&
    description.trim().length <= DESCRIPTION_MAX;

  const close = () => {
    setOpen(false);
    setName(bot.name);
    setDescription(bot.description);
    setCategory(bot.category);
  };

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await agentApi.updateAgentBot(bot.id, bot, {
        name: name.trim(),
        description: description.trim(),
        category,
      });
      await onSaved();
      show('Agent updated', 'success');
      setOpen(false);
    } catch (err) {
      show(parseApiError(err, 'Couldn’t update this agent').message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className="mt-3 rounded-md border border-border px-3 py-2 text-caption"
        onClick={() => setOpen(true)}
      >
        Edit agent
      </button>
    );
  }

  return (
    <form
      className="mt-3 space-y-3 rounded-md border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div>
        <label htmlFor="bot-edit-name" className="block text-caption text-text-muted">
          Name
        </label>
        <input
          id="bot-edit-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={TITLE_MAX}
          disabled={busy}
          className="mt-1 h-10 w-full rounded-md bg-input px-3 text-body text-input-text outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
      </div>

      <div>
        <label htmlFor="bot-edit-description" className="block text-caption text-text-muted">
          What it does
        </label>
        <textarea
          id="bot-edit-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={DESCRIPTION_MAX}
          rows={3}
          disabled={busy}
          className="mt-1 w-full rounded-md bg-input px-3 py-2 text-body text-input-text outline-none"
        />
        <p className="mt-1 text-caption text-text-muted">
          Changing this rewrites the agent&apos;s instructions.
        </p>
      </div>

      <div>
        <label htmlFor="bot-edit-category" className="block text-caption text-text-muted">
          Category
        </label>
        <select
          id="bot-edit-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as AgentBot['category'])}
          disabled={busy}
          className="mt-1 h-10 w-full rounded-md bg-input px-3 text-body text-input-text outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {CATEGORY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={busy || !dirty || !valid}
          className="rounded-md bg-brand px-3 py-2 text-caption text-background disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Save changes'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={close}
          className="rounded-md border border-border px-3 py-2 text-caption disabled:opacity-50"
        >
          Cancel
        </button>
        {!valid ? (
          <span className="text-caption text-text-muted">
            Name and description need at least 2 characters.
          </span>
        ) : null}
      </div>
    </form>
  );
}
