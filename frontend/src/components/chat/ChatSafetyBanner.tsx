/**
 * ChatSafetyBanner — conversation-level safety banner, rendered above the
 * message list as the highest-priority contextual element. Uses semantic
 * tokens only; level emphasis comes from the icon/text colour, not alpha.
 *
 * GAP-CMP-04: thin consumer of the shared AppInlineBanner ('edge' placement).
 * The safety level maps onto the banner's severity enum — danger → error,
 * caution → warning, info → info — and the severity→token table in the
 * primitive replaces this file's per-level colour ternaries. Glyphs stay the
 * subject glyphs this banner renders today (filled warning / filled
 * alert-circle / filled lock). Appearance is unchanged by the extraction.
 */
import React from 'react';
import { AppInlineBanner, type AppInlineBannerSeverity } from '../ui/AppInlineBanner';
import { type ChatSafetyWarning } from '../../utils/chatSafetyWarnings';

export interface ChatSafetyBannerProps {
  warning: ChatSafetyWarning;
}

// The three levels this banner has always drawn, mapped onto the closed
// severity family. Glyphs are the exact names this file supplied before.
const LEVEL_PRESENTATION: Record<
  ChatSafetyWarning['level'],
  { severity: AppInlineBannerSeverity; glyph: string }
> = {
  danger: { severity: 'error', glyph: 'warning' },
  caution: { severity: 'warning', glyph: 'alert-circle-outline' },
  info: { severity: 'info', glyph: 'lock-closed-outline' },
};

export function ChatSafetyBanner({ warning }: ChatSafetyBannerProps) {
  const presentation = LEVEL_PRESENTATION[warning.level];
  return (
    <AppInlineBanner
      placement="edge"
      severity={presentation.severity}
      icon={presentation.glyph}
      iconFilled
      message={warning.message}
    />
  );
}
