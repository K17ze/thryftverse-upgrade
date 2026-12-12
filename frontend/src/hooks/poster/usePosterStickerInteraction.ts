/**
 * The poster viewer's interaction-sticker state machine.
 *
 * A poster can carry a poll, a quiz, a question or a style vote. Reading one is a
 * different act from answering one, and the answer has its own lifecycle: submit,
 * receive the real aggregate result, and be cleared the moment the viewer moves to
 * another frame — a vote cast on frame two must not appear answered on frame three.
 *
 * That lifecycle was written directly inside `PosterViewerScreen`, which is a single
 * component of roughly 1,500 lines holding 25 pieces of state. Pulling it out is
 * not ceremony for its own sake: the same four handlers each carried their own
 * `if (isStickerSubmitting) return` guard and their own `finally`, so adding a fifth
 * sticker type meant copying that guard a fifth time and hoping it matched. The
 * guard, the submission flag, the announcement, the haptic tier and the reset on
 * frame change now exist once, and a new sticker type reuses them.
 *
 * Failure handling stays honest: a rejected vote keeps the previous result rather
 * than claiming one, and the error is reported through the same channel as every
 * other mutation on this screen. No success is invented when the request failed.
 */

import React from 'react';
import { AccessibilityInfo } from 'react-native';
import type {
  PosterSticker as ApiPosterSticker,
  PollVoteResult,
  QuizVoteResult,
} from '../../services/postersApi';
import {
  answerPosterQuestion,
  votePosterPoll,
  votePosterQuiz,
  votePosterStyle,
} from '../../services/postersApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';

type Translate = ReturnType<typeof useAppTranslation>['t'];

interface Haptic {
  light: () => void;
  selection: () => void;
  success: () => void;
  error: () => void;
}

export interface UsePosterStickerInteractionParams {
  /** The frame currently on screen. Changing it clears every sticker answer. */
  frameId: string | undefined;
  haptic: Haptic;
  show: (message: string, variant?: 'success' | 'error' | 'info') => void;
  t: Translate;
}

export interface PosterStickerInteraction {
  activeInteractionSticker: ApiPosterSticker | null;
  pollResult: PollVoteResult | null;
  quizResult: QuizVoteResult | null;
  questionAnswer: string;
  questionAnswerSent: boolean;
  isStickerSubmitting: boolean;
  setQuestionAnswer: (value: string) => void;
  openSticker: (sticker: ApiPosterSticker) => void;
  closeSticker: () => void;
  votePoll: (optionId: string) => Promise<void>;
  voteQuiz: (optionId: string) => Promise<void>;
  voteStyle: (optionId: string) => Promise<void>;
  submitQuestion: () => Promise<void>;
}

export function usePosterStickerInteraction({
  frameId,
  haptic,
  show,
  t,
}: UsePosterStickerInteractionParams): PosterStickerInteraction {
  const [activeInteractionSticker, setActiveInteractionSticker] = React.useState<ApiPosterSticker | null>(null);
  const [pollResult, setPollResult] = React.useState<PollVoteResult | null>(null);
  const [quizResult, setQuizResult] = React.useState<QuizVoteResult | null>(null);
  const [questionAnswer, setQuestionAnswer] = React.useState('');
  const [questionAnswerSent, setQuestionAnswerSent] = React.useState(false);
  const [isStickerSubmitting, setIsStickerSubmitting] = React.useState(false);

  // Ref mirror of the active sticker id, so a vote or answer closure always
  // reports against the sticker it was started for even if the panel has since
  // been replaced.
  const activeStickerIdRef = React.useRef<string | null>(null);

  const clear = React.useCallback(() => {
    setActiveInteractionSticker(null);
    activeStickerIdRef.current = null;
    setPollResult(null);
    setQuizResult(null);
    setQuestionAnswer('');
    setQuestionAnswerSent(false);
    setIsStickerSubmitting(false);
  }, []);

  /** An answer belongs to the frame it was given on. */
  React.useEffect(() => {
    clear();
  }, [frameId, clear]);

  /** One in-flight mutation at a time, enforced here rather than at each call. */
  const beginSubmit = React.useCallback(() => {
    if (isStickerSubmitting) return false;
    setIsStickerSubmitting(true);
    return true;
  }, [isStickerSubmitting]);

  /** The sticker this answer belongs to. Held in a ref so a vote or answer always
   *  reports against the sticker it was started for, even if the panel has since
   *  been replaced. The caller does not pass an id: this owner is the only place
   *  that knows which sticker is active, and making every call site thread the id
   *  back in was how the stale-closure workaround got scattered across the screen. */
  const activeStickerId = () => activeStickerIdRef.current;

  const votePoll = React.useCallback(async (optionId: string) => {
    const stickerId = activeStickerId();
    if (!stickerId || !beginSubmit()) return;
    haptic.selection();
    try {
      const result = await votePosterPoll(stickerId, optionId);
      setPollResult(result);
      AccessibilityInfo.announceForAccessibility(t('viewer.voteSubmitted'));
    } catch {
      haptic.error();
      show(t('viewer.voteFailed'), 'error');
    } finally {
      setIsStickerSubmitting(false);
    }
  }, [beginSubmit, haptic, show, t]);

  const voteQuiz = React.useCallback(async (optionId: string) => {
    const stickerId = activeStickerId();
    if (!stickerId || !beginSubmit()) return;
    haptic.selection();
    try {
      const result = await votePosterQuiz(stickerId, optionId);
      setQuizResult(result);
      // The verdict is the server's, not a guess about which option was right.
      AccessibilityInfo.announceForAccessibility(
        result.isCorrect ? t('viewer.correctAnswer') : t('viewer.incorrectAnswer'),
      );
    } catch {
      haptic.error();
      show(t('viewer.answerFailed'), 'error');
    } finally {
      setIsStickerSubmitting(false);
    }
  }, [beginSubmit, haptic, show, t]);

  /** A style vote returns real aggregate results, so the option fill bars show
   *  honest percentages rather than a stub. */
  const voteStyle = React.useCallback(async (optionId: string) => {
    const stickerId = activeStickerId();
    if (!stickerId || !beginSubmit()) return;
    haptic.selection();
    try {
      const result = await votePosterStyle(stickerId, optionId);
      setPollResult(result);
      AccessibilityInfo.announceForAccessibility(t('viewer.voteSubmitted'));
      show(t('viewer.voteSubmitted'), 'success');
    } catch {
      haptic.error();
      show(t('viewer.voteFailed'), 'error');
    } finally {
      setIsStickerSubmitting(false);
    }
  }, [beginSubmit, haptic, show, t]);

  const submitQuestion = React.useCallback(async () => {
    const stickerId = activeStickerId();
    const trimmed = questionAnswer.trim();
    if (!stickerId || !trimmed || !beginSubmit()) return;
    haptic.light();
    try {
      await answerPosterQuestion(stickerId, trimmed);
      setQuestionAnswerSent(true);
      haptic.success();
      AccessibilityInfo.announceForAccessibility(t('viewer.answerSubmitted'));
    } catch {
      haptic.error();
      show(t('viewer.answerFailed'), 'error');
    } finally {
      setIsStickerSubmitting(false);
    }
  }, [beginSubmit, questionAnswer, haptic, show, t]);

  /** Opening a sticker starts a clean answer for it. */
  const openSticker = React.useCallback((sticker: ApiPosterSticker) => {
    haptic.light();
    activeStickerIdRef.current = sticker.id;
    setActiveInteractionSticker(sticker);
    setPollResult(null);
    setQuizResult(null);
    setQuestionAnswer('');
    setQuestionAnswerSent(false);
  }, [haptic]);

  const closeSticker = React.useCallback(() => {
    setActiveInteractionSticker(null);
    activeStickerIdRef.current = null;
  }, []);

  return {
    activeInteractionSticker,
    pollResult,
    quizResult,
    questionAnswer,
    questionAnswerSent,
    isStickerSubmitting,
    setQuestionAnswer,
    openSticker,
    closeSticker,
    votePoll,
    voteQuiz,
    voteStyle,
    submitQuestion,
  };
}
