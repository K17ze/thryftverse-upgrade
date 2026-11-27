import React from 'react';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  ListPaginationFooter,
  type ListPaginationFooterState,
} from '../ListPaginationFooter';

/**
 * The For You feed is genuinely continuous, so its last row must tell the truth
 * about its state rather than always claiming an end:
 *
 *  - `loading` — more recommendations are on their way.
 *  - `error`   — the next page failed; what is on screen stays, with a
 *                one-tap retry. The loaded feed is never blanked.
 *  - `end`     — the ranked feed honestly has nothing more.
 *
 * The geometry is the app-wide `ListPaginationFooter`; this file owns only the
 * feed's words, so the footer reads as one voice in one namespace while looking
 * and behaving like every other paged surface in the app.
 */
export type HomeFeedFooterState = ListPaginationFooterState;

export interface HomeFeedFooterProps {
  state: HomeFeedFooterState;
  onRetry: () => void;
}

export function HomeFeedFooter({ state, onRetry }: HomeFeedFooterProps) {
  const { t } = useAppTranslation('feed');

  return (
    <ListPaginationFooter
      state={state}
      onRetry={onRetry}
      labels={{
        loading: t('grid.loadingMore'),
        failed: t('grid.loadMoreFailed'),
        retry: t('grid.loadMoreRetry'),
        end: t('grid.allCaughtUp'),
      }}
    />
  );
}
