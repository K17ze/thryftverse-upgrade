'use client';

/**
 * PosterStickerPanel — the interactive-sticker sheet. Web port of the
 * native StickerInteractionPanel: type header + question, tappable
 * option rows that fill with live percentages once the server (or the
 * session-local tally in fixture mode) returns an aggregate, the quiz
 * correct-answer reveal, and the question sticker's free-text input.
 */

import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import type { PosterSticker } from '@/lib/data/fixtures-posters';
import type {
  PosterQuizVoteResult,
  PosterVoteResult,
} from '@/lib/api/services/social';

/** The result state shared by live server aggregates and the fixture
 *  session tally — same render path either way. */
export type StickerVoteResult = PosterVoteResult &
  Partial<Pick<PosterQuizVoteResult, 'isCorrect' | 'correctOptionId'>>;

const TYPE_LABEL: Record<string, string> = {
  poll: 'Poll',
  quiz: 'Quiz',
  question: 'Question',
  style_vote: 'Style vote',
};

interface PosterStickerPanelProps {
  sticker: PosterSticker | null;
  result: StickerVoteResult | null;
  questionAnswer: string;
  questionAnswerSent: boolean;
  isSubmitting: boolean;
  onQuestionAnswerChange: (text: string) => void;
  onVote: (optionId: string) => void;
  onQuestionSubmit: () => void;
  onClose: () => void;
}

export function PosterStickerPanel({
  sticker,
  result,
  questionAnswer,
  questionAnswerSent,
  isSubmitting,
  onQuestionAnswerChange,
  onVote,
  onQuestionSubmit,
  onClose,
}: PosterStickerPanelProps) {
  const typeLabel = sticker ? (TYPE_LABEL[sticker.type] ?? 'Sticker') : 'Sticker';
  const hasVoted = result != null;
  const options = sticker?.payload.options ?? [];

  return (
    <Sheet open={sticker != null} onClose={onClose} title={typeLabel} maxWidth={480}>
      <div className="px-5 pb-6">
        {sticker?.payload.question ? (
          <p className="pt-1 text-section-title font-semibold text-text-primary">
            {sticker.payload.question}
          </p>
        ) : null}

        {sticker && (sticker.type === 'poll' || sticker.type === 'quiz' || sticker.type === 'style_vote') ? (
          <ul className="mt-4 flex flex-col gap-2.5">
            {options.map((opt) => {
              const optionResult = result?.options.find((o) => o.id === opt.id);
              const isSelected = result?.selectedOptionId === opt.id;
              const isCorrectQuiz =
                sticker.type === 'quiz' && result?.correctOptionId === opt.id;
              const percentage = optionResult?.percentage ?? 0;
              return (
                <li key={opt.id}>
                  <button
                    type="button"
                    onClick={() => onVote(opt.id)}
                    disabled={hasVoted || isSubmitting}
                    aria-label={
                      hasVoted ? `${opt.label} — ${percentage}%` : `Vote for ${opt.label}`
                    }
                    aria-pressed={isSelected}
                    className={[
                      'pressable relative flex min-h-12 w-full items-center overflow-hidden rounded-lg px-4 text-left',
                      'bg-surface-alt disabled:cursor-default',
                      isCorrectQuiz
                        ? 'ring-1 ring-success'
                        : isSelected
                          ? 'ring-1 ring-border'
                          : '',
                    ].join(' ')}
                  >
                    {hasVoted && percentage > 0 ? (
                      <span
                        aria-hidden
                        className="absolute inset-y-0 left-0 bg-brand/15"
                        style={{ width: `${percentage}%` }}
                      />
                    ) : null}
                    <span className="relative min-w-0 flex-1 text-body font-medium text-text-primary">
                      {opt.label}
                    </span>
                    {hasVoted ? (
                      <span className="tnum relative ml-2 text-meta text-text-secondary">
                        {percentage}%
                      </span>
                    ) : null}
                    {isCorrectQuiz ? (
                      <Icon
                        name="shieldCheck"
                        size={18}
                        filled
                        className="relative ml-2 shrink-0 text-success-text"
                      />
                    ) : null}
                    {sticker.type === 'quiz' && isSelected && !isCorrectQuiz ? (
                      <Icon
                        name="closeCircle"
                        size={18}
                        className="relative ml-2 shrink-0 text-danger-text"
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {sticker?.type === 'quiz' && result ? (
          <p
            className={[
              'mt-3 text-center text-meta',
              result.isCorrect ? 'text-success-text' : 'text-danger-text',
            ].join(' ')}
            role="status"
          >
            {result.isCorrect ? 'Correct' : 'Not quite'} · {result.totalVotes}{' '}
            {result.totalVotes === 1 ? 'vote' : 'votes'}
          </p>
        ) : null}

        {sticker && (sticker.type === 'poll' || sticker.type === 'style_vote') && result ? (
          <p className="mt-3 text-center text-meta text-text-secondary" role="status">
            {result.totalVotes} {result.totalVotes === 1 ? 'vote' : 'votes'}
          </p>
        ) : null}

        {sticker?.type === 'question' ? (
          <div className="mt-4">
            {questionAnswerSent ? (
              <p className="flex items-center gap-2 text-body text-success-text" role="status">
                <Icon name="shieldCheck" size={20} filled className="shrink-0" />
                Answer sent
              </p>
            ) : (
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  onQuestionSubmit();
                }}
              >
                <input
                  value={questionAnswer}
                  onChange={(e) => onQuestionAnswerChange(e.target.value)}
                  placeholder="Type your answer…"
                  aria-label="Your answer"
                  maxLength={200}
                  disabled={isSubmitting}
                  className="h-11 min-w-0 flex-1 rounded-full bg-input px-4 text-body text-input-text outline-none placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-text-muted"
                />
                <IconButton
                  name="send"
                  type="submit"
                  contained
                  disabled={!questionAnswer.trim() || isSubmitting}
                  aria-label={isSubmitting ? 'Sending answer' : 'Send answer'}
                  size={18}
                  className="shrink-0"
                />
              </form>
            )}
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
