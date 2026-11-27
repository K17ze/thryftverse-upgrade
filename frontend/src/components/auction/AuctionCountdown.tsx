import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import {
  TypographyV2,
  TABULAR_FIGURE_FEATURES,
  type TabularTextStyle,
} from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

type CountdownStage = 'upcoming' | 'plenty' | 'moderate' | 'urgent' | 'final' | 'ended';

const STAGE_LABELS: Record<CountdownStage, string | null> = {
  upcoming: 'Scheduled',
  plenty: null,
  moderate: 'Ending soon',
  urgent: 'Closing now',
  final: 'Final moments',
  ended: null,
};

// Shape, not just colour, distinguishes the stages. Each glyph is a different
// silhouette at thumbnail size; the word beside it carries the same fact.
const STAGE_ICONS: Record<CountdownStage, React.ComponentProps<typeof AppIcon>['name']> = {
  upcoming: 'calendar-outline',
  plenty: 'time-outline',
  moderate: 'hourglass-outline',
  urgent: 'alert-circle-outline',
  final: 'flash-outline',
  ended: 'checkmark-done-outline',
};

// ── Accessibility threshold labels ──
// Rate-limits screen reader announcements to meaningful thresholds only,
// not every second. Per spec 08: "Countdown should not announce every second.
// Update accessibility announcements only at meaningful thresholds and
// state changes."
function resolveA11yThreshold(text: string, stage: CountdownStage): string | null {
  if (stage === 'ended') return 'Auction ended';
  if (stage === 'upcoming') return 'Auction scheduled';
  if (stage === 'final') {
    // In final minutes, announce at 60s, 30s, 10s, and ended boundaries
    if (text === 'Ended') return 'Auction ended';
    const parts = text.split(':');
    if (parts.length === 2) {
      const mins = parseInt(parts[0], 10);
      const secs = parseInt(parts[1], 10);
      if (mins === 1 && secs === 0) return '1 minute remaining';
      if (mins === 0 && secs === 30) return '30 seconds remaining';
      if (mins === 0 && secs === 10) return '10 seconds remaining';
    }
    return null; // Don't announce every second
  }
  if (stage === 'moderate' || stage === 'urgent') {
    // Announce at hour boundaries ("3h 0m left") and the closing-minute
    // marks. The previous check compared the raw text against '60m'/'30m'
    // — the wire format is '30m left', so those comparisons could never
    // fire and no threshold was ever announced.
    const hourBoundary = text.match(/^(\d+)h\s+0m\b/);
    if (hourBoundary) {
      const hours = Number(hourBoundary[1]);
      return `${hours} ${hours === 1 ? 'hour' : 'hours'} remaining`;
    }
    const minutesOnly = text.match(/^(\d+)m\b/);
    if (minutesOnly) {
      const mins = Number(minutesOnly[1]);
      if (mins === 45 || mins === 30 || mins === 15 || mins === 10 || mins === 5) {
        return `${mins} minutes remaining`;
      }
    }
    return null;
  }
  // plenty — announce only at day/hour boundaries
  if (text.includes('d ')) return `${text} left`;
  return null;
}

interface Props {
  text: string;
  urgent?: boolean;
  compact?: boolean;
  /** 0–1 fraction of total auction duration elapsed (for progress bar) */
  progress?: number;
  /** Explicit stage override; otherwise inferred from urgent + text */
  stage?: CountdownStage;
  /** Show a thin progress bar below the countdown text */
  showProgress?: boolean;
  /** Larger time lock-up when paired with the current bid. */
  prominent?: boolean;
  /** Rendered over a media scrim (image overlay) — switch to the
   *  always-light scrim colour pair so the countdown stays AA on imagery. */
  onMedia?: boolean;
}

function resolveStage(urgent: boolean | undefined, text: string): CountdownStage {
  if (text === 'Ended' || text === 'Cancelled' || text === 'Settled') return 'ended';
  if (text.startsWith('Starts')) return 'upcoming';
  // Final minutes: MM:SS format (e.g., "02:34") from formatFinalMinutesCountdown
  if (/^\d{1,2}:\d{2}$/.test(text)) return 'final';
  // Days format (e.g., "2d 3h left") — plenty
  if (/\d+d\b/.test(text)) return 'plenty';
  // Minutes-only format (e.g., "45m left") — under 1 hour. The `urgent`
  // prop is the caller's <1h signal (endingSoon/finalMinutes); honour it so
  // the row takes the danger treatment like the detail countdown bar.
  if (/^\d{1,3}m\b/.test(text)) return urgent ? 'urgent' : 'moderate';
  // Hours format (e.g., "3h 20m left") — 1+ hours
  if (/\d+h\b/.test(text)) return 'plenty';
  // Fallback: use urgent flag for unrecognized formats
  if (urgent) return 'final';
  return 'plenty';
}

function getStageColors(
  colors: ReturnType<typeof useAppTheme>['colors'],
  onMedia: boolean,
): Record<CountdownStage, { text: string; icon: string; bar: string }> {
  // On media scrims the on-surface text/danger tokens fail worst-case AA —
  // the scrim pair (always white/light-red on dark scrim, both themes) is
  // the same rung the livestream lot dock already uses.
  return {
    upcoming: { text: onMedia ? colors.scrimTextPrimary : colors.brand, icon: onMedia ? colors.scrimTextPrimary : colors.brand, bar: colors.brand },
    plenty: { text: onMedia ? colors.scrimTextPrimary : colors.textPrimary, icon: onMedia ? colors.scrimTextSecondary : colors.textMuted, bar: onMedia ? colors.scrimTextTertiary : colors.textMuted },
    moderate: { text: onMedia ? colors.scrimTextPrimary : colors.textPrimary, icon: onMedia ? colors.scrimWarning : colors.warningText, bar: onMedia ? colors.scrimWarning : colors.warning },
    urgent: { text: onMedia ? colors.scrimDanger : colors.dangerText, icon: onMedia ? colors.scrimDanger : colors.dangerText, bar: onMedia ? colors.scrimDanger : colors.danger },
    final: { text: onMedia ? colors.scrimDanger : colors.dangerText, icon: onMedia ? colors.scrimDanger : colors.dangerText, bar: onMedia ? colors.scrimDanger : colors.danger },
    ended: { text: onMedia ? colors.scrimTextSecondary : colors.textMuted, icon: onMedia ? colors.scrimTextSecondary : colors.textMuted, bar: colors.border },
  };
}

/**
 * The one declared figure treatment for the ticking digits.
 *
 * A countdown repaints up to 60×/minute, so a size that arrives without a
 * `lineHeight` leaves the row height to the platform default and every tick is
 * a chance for the row to jitter (finance.md CO-2). Size, line box and tracking
 * are now read from a single `TypographyV2` role at render time, so no variant
 * can publish a size without its leading.
 *
 * Tabular figures are carried in both forms — `fontVariant` (the
 * cross-platform flag) and `fontFeatureSettings` (what Android's text stack
 * reads more reliably). Digits keep one advance width at rest and in the urgent
 * stage, so urgency cannot reflow the string either.
 */
const NUMERIC_TIMER_TEXT: TabularTextStyle = {
  fontFamily: TypographyV2.sectionTitle.fontFamily,
  fontVariant: ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
};

export function AuctionCountdown({ text, urgent, compact, progress, stage, showProgress, prominent, onMedia }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const resolvedStage = stage ?? resolveStage(urgent, text);
  const stageColors = getStageColors(colors, onMedia === true);
  const colors2 = stageColors[resolvedStage];
  const stageLabel = STAGE_LABELS[resolvedStage];
  const iconSize = prominent ? IconSize.sm : compact ? IconSize.micro : IconSize.xs;
  // One role per variant: the size, its line box and its tracking all come from
  // the same object, so a countdown size cannot arrive without a line height.
  const timerRole = prominent ? TypographyV2.sectionTitle : compact ? TypographyV2.meta : TypographyV2.body;

  // Rate-limited accessibility label — only meaningful thresholds, not every tick.
  // The visual text updates every second during final minutes, but the
  // accessibility label stays stable between threshold changes so VoiceOver
  // doesn't announce every second.
  const a11yLabel = React.useMemo(() => {
    const thresholdLabel = resolveA11yThreshold(text, resolvedStage);
    if (thresholdLabel) return thresholdLabel;
    // Fall back to a stable stage-level label between thresholds
    if (resolvedStage === 'final') return 'Final moments — auction ending soon';
    if (resolvedStage === 'moderate' || resolvedStage === 'urgent') return 'Auction ending soon';
    return `${text}${stageLabel ? `, ${stageLabel}` : ''}`;
  }, [text, resolvedStage, stageLabel]);

  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="timer"
      accessibilityLabel={a11yLabel}
    >
      <View style={styles.row}>
        <AppIcon
          decorative
          name={STAGE_ICONS[resolvedStage]}
          size={iconSize}
          color={colors2.icon}
        />
        <Text
          style={[
            NUMERIC_TIMER_TEXT,
            {
              color: colors2.text,
              fontSize: timerRole.size,
              lineHeight: timerRole.lineHeight,
              letterSpacing: timerRole.letterSpacing,
              flexShrink: 1,
            },
          ]}
        >
          {text}
        </Text>
        {stageLabel && !compact ? (
          <Text
            style={[
              styles.stageLabel,
              { color: onMedia ? colors.scrimTextSecondary : colors.textSecondary },
            ]}
          >
            {stageLabel}
          </Text>
        ) : null}
      </View>
      {showProgress && progress !== undefined && progress >= 0 && progress <= 1 && (
        <View style={styles.progressBar}>
          <View
            style={[
              styles.progressBarFill,
              {
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: colors2.bar,
              },
            ]}
          />
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    flexDirection: 'column',
    gap: Space.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Space.xs,
  },
  stageLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginLeft: Space.xxs,
  },
  progressBar: {
    height: 2,
    borderRadius: Radius.full,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: Radius.full,
  },
});
