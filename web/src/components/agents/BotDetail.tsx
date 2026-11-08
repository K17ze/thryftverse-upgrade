'use client';

/**
 * BotDetail — /agents/[id]: what the assistant does, the permissions it
 * declares, its recent ledger activity, and the state the wire actually
 * supports.
 *
 * Two honest models, picked by what the row carries:
 *  - Live rows (status field present): owned custom bots get the
 *    enable/disable status write (PATCH /bots/:id); system bots are
 *    read-only capability cards — there is no user-level install, bots
 *    deploy into conversations from chat.
 *  - Fixture rows (no status): the authored session install model.
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { triggerById, triggerModeById } from '@/lib/contracts/agents';
import { formatCount } from '@/lib/utils/format';
import { useAgentBot, useAgentLedger } from '@/lib/hooks/agents-queries';
import { AgentsSignInWall, useAgentsAccess } from './AgentsGate';
import { AgentIcon } from './AgentIcon';
import { AgentRunRow } from './AgentRunRow';
import { WireState, FixtureInstallState } from './detail/BotStateRail';
import { BotPermissionsSection } from './detail/BotPermissionsSection';
import { BotEditPanel } from './BotEditPanel';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import * as agentApi from '@/lib/api/services/agents';
import { parseApiError } from '@/lib/api/http';
import { ConfirmSheet } from '@/components/orders/ConfirmSheet';

function DetailSkeleton() {
  return (
    <div role="status" className="px-4 pt-2 sm:px-6" aria-busy aria-label="Loading agent">
      <div className="flex items-center gap-3.5">
        <Skeleton className="h-12 w-12 rounded-full" />
        <div className="flex-1">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="mt-2 h-3 w-64 max-w-full" />
        </div>
      </div>
      <Skeleton className="mt-6 h-4 w-full" />
      <Skeleton className="mt-2 h-4 w-3/4" />
      <Skeleton className="mt-10 h-4 w-32" />
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="mt-4 h-8 w-full" />
      ))}
    </div>
  );
}

function DetailHeader({ title }: { title: string }) {
  const router = useRouter();
  return (
    <div className="flex items-center gap-1 px-2 pt-1 sm:px-4 lg:col-span-2">
      <IconButton name="back" aria-label="Back to agents" onClick={() => router.push('/agents')} />
      <h1 className="clamp-1 flex-1 text-screen-title text-text-primary">
        {title}
      </h1>
    </div>
  );
}

export function BotDetail({ botId }: { botId: string }) {
  const router = useRouter();
  const { data: bot, isLoading, error } = useAgentBot(botId);
  const { data: runs } = useAgentLedger(botId);
  const qc = useQueryClient();
  const { show } = useToast();
  const [playgroundInput, setPlaygroundInput] = useState('');
  const [playgroundBusy, setPlaygroundBusy] = useState(false);
  const [playgroundResult, setPlaygroundResult] = useState<agentApi.AgentPlaygroundResult | null>(null);
  const [trace, setTrace] = useState<agentApi.AgentRunTrace | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  // Version restore arms a ConfirmSheet instead of window.confirm — the
  // same destructive-confirm grammar every other agents surface uses.
  const [restoreVersion, setRestoreVersion] = useState<{ id: string; versionNumber: number } | null>(null);
  const versionsQuery = useQuery({ queryKey: ['agent-versions', botId], queryFn: ({ signal }) => agentApi.fetchAgentVersions(botId, signal), enabled: Boolean(botId) });
  const access = useAgentsAccess(error);

  if (access === 'loading' || isLoading) {
    return (
      <>
        <DetailHeader title="" />
        <DetailSkeleton />
      </>
    );
  }

  if (access === 'blocked') {
    return (
      <>
        <DetailHeader title="Agent" />
        <AgentsSignInWall />
      </>
    );
  }

  if (!bot) {
    return (
      <>
        <DetailHeader title="Agent" />
        <EmptyState
          icon="inbox"
          title="Agent not found"
          subtitle="It may have been removed, or the link is out of date."
          actionLabel="Back to agents"
          onAction={() => router.push('/agents')}
        />
      </>
    );
  }

  // Every displayed field comes from the row — model, trigger and install
  // counts render only when present.
  const meta = [
    bot.origin === 'own' ? 'Built by you' : `By ${bot.creator}`,
    bot.isDraft === true ? 'Draft' : null,
    bot.model ?? null,
    typeof bot.installs === 'number' ? `${formatCount(bot.installs)} installs` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const triggerLine = bot.triggerId
    ? (() => {
        const t = triggerById(bot.triggerId);
        return `Trigger: ${t.label}. ${t.detail}.`;
      })()
    : bot.triggerMode
      ? (() => {
          const t = triggerModeById(bot.triggerMode);
          return `${t.label} — ${t.detail}.`;
        })()
      : null;

  const recentRuns = (runs ?? []).slice(0, 6);

  const handleRestoreVersion = async (version: { id: string; versionNumber: number }) => {
    setActionBusy(true);
    try {
      await agentApi.rollbackAgentBot(bot.id, version.id);
      setRestoreVersion(null);
      show(`Restored version ${version.versionNumber}`, 'success');
      await qc.invalidateQueries({ queryKey: ['agent-bot', botId] });
      await qc.invalidateQueries({ queryKey: ['agent-bots'] });
      await versionsQuery.refetch();
    } catch (err) {
      show(parseApiError(err, 'Couldn’t restore version').message, 'error');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="pb-16 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-x-12">
      <DetailHeader title={bot.name} />

      {/* Identity */}
      <div className="flex items-center gap-3.5 px-4 pt-2 sm:px-6 lg:col-start-1">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center text-text-primary">
          <AgentIcon category={bot.category} name={bot.name} size={24} />
        </span>
        <div className="min-w-0">
          <p className="text-body font-medium text-text-primary">{bot.purpose}</p>
          <p className="mt-0.5 text-caption text-text-muted">{meta}</p>
        </div>
      </div>

      {/* Owner edit — rename, re-describe, re-categorise. The directory and the
          stock assistants stay read-only (canToggle is owner-only). */}
      {bot.canToggle === true ? (
        <div className="mt-3 px-4 sm:px-6 lg:col-start-1">
          <BotEditPanel
            bot={bot}
            onSaved={async () => {
              await qc.invalidateQueries({ queryKey: ['agent-bot', botId] });
              await qc.invalidateQueries({ queryKey: ['agent-bots'] });
            }}
          />
        </div>
      ) : null}

      {/* What it does */}
      <section aria-label="What it does" className="mt-8 lg:col-start-1">
        <h2 className="px-4 text-label text-text-muted sm:px-6">
          What it does
        </h2>
        <p className="mt-2 px-4 text-body leading-relaxed text-text-secondary sm:px-6">
          {bot.description}
        </p>
        {triggerLine ? (
          <p className="mt-3 px-4 text-caption text-text-muted sm:px-6">
            {triggerLine}
          </p>
        ) : null}
      </section>

      {/* State — the sticky action rail at lg (top of the right column);
          in-flow between the description and permissions on mobile. */}
      <section
        aria-label="Status"
        className="mt-8 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-2 lg:row-span-3 lg:mt-0 lg:self-start"
      >
        {bot.status !== undefined ? (
          <WireState bot={bot} />
        ) : (
          <FixtureInstallState bot={bot} />
        )}
      </section>

      {/* Permissions — the granted capability set by risk tier, plus any
          wire permissions outside the taxonomy, verbatim. */}
      <BotPermissionsSection bot={bot} />

      {bot.canToggle === true ? (
        <section aria-label="Agent readiness, versions and playground" className="mt-8 px-4 sm:px-6 lg:col-start-2">
          <h2 className="text-section-title font-semibold text-text-primary">Readiness & versions</h2>
          <p className="mt-2 text-caption text-text-secondary">{bot.runtimeReady === false ? bot.runtimeReadinessReason ?? 'The runtime is unavailable.' : 'Runtime is available.'}{bot.isDraft ? ' Publishing creates a deployable version.' : ''}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {bot.isDraft ? <button type="button" disabled={actionBusy} className="rounded-md border border-border px-3 py-2 text-caption disabled:opacity-50" onClick={() => void (async () => {
              setActionBusy(true);
              try {
                const validation = await agentApi.validateAgentBot({ name: bot.name, description: bot.description, category: bot.category, permissions: bot.permissions ?? [], agentConfig: { ...bot.agentConfig, instructions: bot.agentInstructions ?? bot.description } });
                if (!validation.valid) { show(validation.validationError ?? 'Agent validation failed', 'error'); return; }
                if (!validation.runtimeReady) { show(validation.runtimeReadinessReason ?? 'Agent runtime is not ready', 'error'); return; }
                const result = await agentApi.publishAgentBot(bot.id);
                show(`Published version ${result.versionNumber}`, 'success');
                await qc.invalidateQueries({ queryKey: ['agent-bot', botId] }); await qc.invalidateQueries({ queryKey: ['agent-bots'] }); await versionsQuery.refetch();
              } catch (err) { show(parseApiError(err, 'Couldn’t publish agent').message, 'error'); }
              finally { setActionBusy(false); }
            })()}>{actionBusy ? 'Checking…' : 'Validate and publish'}</button> : null}
            {versionsQuery.data?.map((version) => <button key={version.id} type="button" disabled={actionBusy} className="rounded-md border border-border px-3 py-2 text-caption disabled:opacity-50" onClick={() => setRestoreVersion({ id: version.id, versionNumber: version.versionNumber })}>Restore v{version.versionNumber}</button>)}
          </div>
          {versionsQuery.isError ? <p role="alert" className="mt-2 text-caption text-danger-text">Version history could not be loaded.</p> : null}
          <h3 className="mt-6 text-body font-semibold text-text-primary">Playground</h3>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const text = playgroundInput.trim(); if (!text || playgroundBusy) return; setPlaygroundBusy(true); void agentApi.runAgentPlayground(bot.id, text).then(setPlaygroundResult).catch((err: unknown) => show(parseApiError(err, 'Playground run failed').message, 'error')).finally(() => setPlaygroundBusy(false)); }}>
            <input value={playgroundInput} onChange={(e) => setPlaygroundInput(e.target.value)} maxLength={2000} aria-label="Test message" placeholder="Try a message…" className="min-w-0 flex-1 rounded-md border border-border bg-input px-3 py-2 text-body" />
            <button type="submit" disabled={!playgroundInput.trim() || playgroundBusy} className="rounded-md border border-border px-3 text-caption disabled:opacity-50">{playgroundBusy ? 'Running…' : 'Run'}</button>
          </form>
          {playgroundResult ? <div className="mt-3 rounded-md border border-border-subtle p-3"><p className="whitespace-pre-wrap text-body text-text-primary">{playgroundResult.response}</p><button type="button" className="mt-2 text-caption underline" onClick={() => void agentApi.fetchAgentRunTrace(playgroundResult.runId).then(setTrace).catch((err: unknown) => show(parseApiError(err, 'Couldn’t load run trace').message, 'error'))}>Inspect run trace</button></div> : null}
          {trace ? <ol className="mt-3 space-y-2 border-l border-border pl-3">{trace.steps.map((step) => <li key={step.id} className="text-caption"><strong>{step.stepNumber}. {step.stepType}</strong> · {step.status}{step.outputSummary ? <p className="mt-1 text-text-secondary">{step.outputSummary}</p> : null}{step.errorMessage ? <p className="text-danger-text">{step.errorMessage}</p> : null}</li>)}</ol> : null}
        </section>
      ) : null}

      {/* Recent activity — runs full canvas width at lg under the rail. */}
      <section aria-label="Recent activity" className="mt-10 lg:col-span-2">
        <div className="flex items-baseline justify-between px-4 sm:px-6">
          <h2 className="text-section-title font-semibold text-text-primary">Activity</h2>
          {(runs?.length ?? 0) > 0 ? (
            <Link
              href={`/agents/ledger?bot=${bot.id}`}
              className="pressable text-caption font-medium text-text-secondary"
            >
              Full ledger
            </Link>
          ) : null}
        </div>
        {recentRuns.length > 0 ? (
          <ul className="mt-2 divide-y divide-border-subtle border-y border-border-subtle px-4 sm:px-6">
            {recentRuns.map((run) => (
              <AgentRunRow
                key={run.id}
                run={run}
                botName={bot.name}
                botCategory={bot.category}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-2 border-y border-border-subtle px-4 py-8 text-center text-body text-text-muted sm:px-6">
            {bot.enabled || bot.installed === true
              ? 'No runs yet — they appear here the first time it acts.'
              : 'Nothing on record for this agent.'}
          </p>
        )}
      </section>

      {/* Version-restore confirmation — replaces the native window.confirm
          with the shared confirm-sheet grammar (Sheet primitive, busy
          state, cancel keeps the current configuration). */}
      <ConfirmSheet
        sheet={restoreVersion ? {
          title: `Restore version ${restoreVersion.versionNumber}?`,
          message: 'This changes the agent configuration.',
          confirmLabel: 'Restore',
          onConfirm: () => void handleRestoreVersion(restoreVersion),
        } : null}
        busy={actionBusy}
        onDismiss={() => setRestoreVersion(null)}
      />
    </div>
  );
}
