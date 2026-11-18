/**
 * ChatBlockedBanner — blocked-partner banner, shown in DMs when the current
 * user has blocked the other participant. Offers an inline unblock action.
 *
 * GAP-CMP-04: this is a thin consumer of the shared AppInlineBanner ('edge'
 * placement, info severity — emphasis stays in the lock glyph and the action
 * text, as before). The strip's severity rendering, geometry and announcement
 * belong to the primitive; the copy and the unblock action belong here.
 * Appearance is unchanged by the extraction.
 */
import React from 'react';
import { AppInlineBanner } from '../ui/AppInlineBanner';

export interface ChatBlockedBannerProps {
  onUnblock: () => void;
}

export function ChatBlockedBanner({ onUnblock }: ChatBlockedBannerProps) {
  return (
    <AppInlineBanner
      placement="edge"
      severity="info"
      iconConcept="lock"
      message="You blocked this user."
      action={{
        label: 'Unblock to continue.',
        onPress: onUnblock,
        kind: 'link',
      }}
    />
  );
}
