'use client';

/**
 * ChatTurns — the conversation thread.
 *
 * User turns are right-aligned brand bubbles. Assistant turns carry the
 * honest machinery: a text reply, the matched-keyword chips (removable →
 * the turn re-runs), a results rail of ProductTiles, an "Open these
 * results" hand-off into /search, and refinement prompts — the same turn
 * anatomy as mobile's ConversationalSearchScreen.
 */

import Link from 'next/link';
import {useQuery} from '@tanstack/react-query';
import {fetchSearchSuggestions} from '@/lib/api/services/searchSuggestions';
import { ProductTile } from '@/components/cards/ProductTile';
import { Icon } from '@/components/ui/Icon';
import { Chip } from '@/components/ui/Chip';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import type { Listing } from '@/lib/contracts/domain';
import { TYPING_DOT_STAGGER_MS } from '@/lib/motion';
import {
  buildChips,
  constraintCount,
  refinementsFor,
  searchHref,
  STARTER_PROMPTS,
  trustForAnswer,
  type ConstraintChip,
  type ParsedIntent,
} from './convSearchEngine';
import { DATA_MODE } from '@/lib/api/client';
import { AITrustSignal } from './AITrustSignal';

// ---------------------------------------------------------------------------
// Turn model — owned by ConvSearchClient, rendered here
// ---------------------------------------------------------------------------

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  /** User: the raw message. Assistant: replyFor() copy. */
  text: string;
  /** Assistant turns only. */
  intent?: ParsedIntent;
  /** Assistant turns only — the matched set (rail shows a slice). */
  results?: Listing[];
  /** The user text that produced this turn — feeds the /search hand-off. */
  rawQuery?: string;
  /**
   * Where the intent parse came from — 'backend' (POST
   * /search/conversational), 'fallback' (the local parser after a failed
   * request — live mode discloses this), 'seed' (intent reconstructed
   * from the /search params the thread was opened with). Fixture mode
   * leaves it unset — the whole surface is the local engine and the Demo
   * badge already says so.
   */
  source?: 'backend' | 'fallback' | 'seed';
  /** The backend's own disclosure string, verbatim — e.g. 'heuristic
   *  keyword matching, not AI'. */
  method?: string;
}

const RAIL_LIMIT = 8;

// ---------------------------------------------------------------------------
// Empty state — greeting + starter prompts from trending terms
// ---------------------------------------------------------------------------

export function EmptyThread({ onPick }: { onPick: (prompt: string) => void }) {
  const suggestions=useQuery({
    queryKey:['conversational-search','suggestions'],
    enabled:DATA_MODE==='live', staleTime:5*60_000,
    queryFn:({signal})=>fetchSearchSuggestions(signal),
  });
  const prompts=suggestions.data?.length?suggestions.data.map(item=>({label:item.label,query:item.query})):STARTER_PROMPTS.map(query=>({label:query,query}));
  return (
    <div className="flex h-full flex-col justify-center px-1 py-10">
      <h2 className="text-item-title font-semibold text-text-primary">
        Describe what you’re after
      </h2>
      <p className="mt-2 max-w-dialog text-body text-text-secondary">
        I pull brands, categories, sizes, colours and prices out of plain
        words and match the catalogue — you can remove any keyword I caught.
      </p>
      <p className="mt-6 text-label text-text-muted">
        Try
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {prompts.map((prompt) => (
          <Chip key={prompt.query} onClick={() => onPick(prompt.query)}>
            {prompt.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Typing indicator — the tick between turns
// ---------------------------------------------------------------------------

export function TypingBubble() {
  return (
    <div className="flex" aria-label="Searching" role="status">
      <div className="flex items-center gap-1.5 rounded-chat bg-surface px-4 py-3.5">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="motion-safe:animate-bounce h-1.5 w-1.5 rounded-full bg-text-muted"
            style={{ animationDelay: `${i * TYPING_DOT_STAGGER_MS}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Constraint chips — matched keywords, removable → turn re-runs
// ---------------------------------------------------------------------------

function ConstraintChipButton({
  chip,
  onRemove,
}: {
  chip: ConstraintChip;
  onRemove: (chip: ConstraintChip) => void;
}) {
  return (
    // Applied-constraint token — same thin-outline grammar as
    // ActiveFilterChips: hairline border on the canvas, no fill.
    <span className="inline-flex h-8 items-center gap-1 rounded-full border border-border pl-3 pr-1 text-caption font-medium text-text-primary">
      {chip.label}
      <button
        type="button"
        onClick={() => onRemove(chip)}
        aria-label={`Remove ${chip.label}`}
        className="pressable relative flex h-6 w-6 items-center justify-center rounded-full text-text-muted after:absolute after:-inset-2.5 after:content-[''] hover:text-text-primary"
      >
        <Icon name="close" size={14} />
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Assistant turn — reply, chips, results rail, hand-off, refinements
// ---------------------------------------------------------------------------

function AssistantTurn({
  turn,
  disabled,
  onRemoveChip,
  onRefine,
}: {
  turn: ChatTurn;
  disabled: boolean;
  onRemoveChip: (turnId: string, chip: ConstraintChip) => void;
  onRefine: (text: string) => void;
}) {
  const intent = turn.intent;
  const hasConstraints = !!intent && constraintCount(intent) > 0;
  const results = hasConstraints ? (turn.results ?? []) : [];
  const chips = hasConstraints ? buildChips(intent) : [];
  const refinements = hasConstraints ? refinementsFor(intent, results) : [];
  const rail = results.slice(0, RAIL_LIMIT).map(mapListingToDiscoverySummary);
  // Per-answer trust signal — confidence derived from what the parser
  // actually extracted and whether the catalogue could satisfy it.
  const trust = intent ? trustForAnswer(intent, turn.results ?? []) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="max-w-[92%] rounded-chat bg-surface px-4 py-3 sm:max-w-[80%]">
        <p className="text-body text-text-primary">{turn.text}</p>

        {trust ? (
          <div className="mt-2.5">
            <AITrustSignal
              confidence={trust.confidence}
              source={trust.source}
              expanded={trust.expanded}
              isDemo={DATA_MODE === 'fixture'}
            />
            {/* Honest engine labels — the backend's verbatim disclosure on
                server turns; a fallback note when a live request failed and
                the local parser answered instead. */}
            {turn.method ? (
              <p className="mt-1.5 text-meta text-text-muted">
                Engine: {turn.method}
              </p>
            ) : turn.source === 'fallback' && DATA_MODE === 'live' ? (
              <p className="mt-1.5 text-meta text-text-muted">
                Offline fallback — matched on this device.
              </p>
            ) : null}
          </div>
        ) : null}

        {chips.length > 0 ? (
          <div className="mt-3">
            <p className="text-meta text-text-muted">Matched keywords — tap × to remove</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <ConstraintChipButton
                  key={chip.id}
                  chip={chip}
                  onRemove={(c) => onRemoveChip(turn.id, c)}
                />
              ))}
            </div>
          </div>
        ) : null}

        {refinements.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-meta text-text-muted">Refine:</span>
            {refinements.map((r) => (
              <Chip key={r} disabled={disabled} onClick={() => onRefine(r)}>
                {r}
              </Chip>
            ))}
          </div>
        ) : null}
      </div>

      {rail.length > 0 ? (
        <div>
          <div
            className="no-scrollbar -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1"
            role="list"
            aria-label="Matching listings"
          >
            {rail.map((item) => (
              <div
                key={item.id}
                role="listitem"
                className="w-33 shrink-0 snap-start sm:w-37.5 lg:w-42"
              >
                <ProductTile item={item} />
              </div>
            ))}
          </div>

          {/* Hand-off to the full results surface — a quiet semibold
              link, not a filled button; the forward glyph + verb are
              the affordance (the ::after keeps a 44px hit area). */}
          {intent ? (
            <Link
              href={searchHref(intent, results, turn.rawQuery ?? '')}
              className="pressable relative mt-2 inline-flex shrink-0 items-center gap-1.5 py-1 text-body font-semibold text-brand underline-offset-4 after:absolute after:-inset-2 after:content-[''] hover:underline"
            >
              Open these results
              <Icon name="forward" size={16} />
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Thread
// ---------------------------------------------------------------------------

export function ChatTurns({
  turns,
  isTyping,
  onRemoveChip,
  onRefine,
}: {
  turns: ChatTurn[];
  isTyping: boolean;
  onRemoveChip: (turnId: string, chip: ConstraintChip) => void;
  onRefine: (text: string) => void;
}) {
  return (
    <ol className="flex flex-col gap-4 px-1 py-4" aria-label="Conversation">
      {turns.map((turn) => (
        <li key={turn.id} className={turn.role === 'user' ? 'flex justify-end' : 'flex'}>
          {turn.role === 'user' ? (
            <div className="max-w-[85%] rounded-chat bg-brand px-4 py-3 sm:max-w-[75%]">
              <p className="text-body text-text-inverse">{turn.text}</p>
            </div>
          ) : (
            <AssistantTurn
              turn={turn}
              disabled={isTyping}
              onRemoveChip={onRemoveChip}
              onRefine={onRefine}
            />
          )}
        </li>
      ))}
      {isTyping ? (
        <li>
          <TypingBubble />
        </li>
      ) : null}
    </ol>
  );
}
