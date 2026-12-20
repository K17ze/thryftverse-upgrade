import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { parseApiError } from '../lib/apiClient';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  runSecurityCheck,
  type SecurityCheck,
  type SecurityCheckId,
} from '../services/accountSecurityApi';

type Props = NativeStackScreenProps<RootStackParamList, 'AccountSecurityCheck'>;

type SecurityTranslate = (key: string, options?: Record<string, unknown>) => string;

/**
 * The remediation vocabulary the backend is allowed to emit. Every entry is
 * a screen that exists and performs the fix — a route outside this set
 * renders its finding WITHOUT a link rather than a control that cannot
 * perform (AGENTS.md §11). '/account-security' resolves to goBack: this
 * surface is presented over the security screen, whose sessions and
 * passkey rows are the fix.
 */
const REMEDIATION_TARGETS = new Set(['/security/two-factor', '/verification', '/account-security']);

/** One rendered row of the findings list — resolved from a check + catalogue. */
interface CheckRow {
  id: SecurityCheckId;
  title: string;
  /** Quiet trailing word on a pass row (e.g. "On", "4 remaining"). */
  statusText: string | null;
  /** The honest sentence on a finding or unknown row. */
  description: string | null;
  fixLabel: string | null;
  /** Set only when the backend's remediation route is a known target. */
  fixRoute: string | null;
  /** The surface's grammar: amber for an unresolved check, neutral for a
   *  fact that could not be verified, no description at all on a pass. */
  tone: 'pass' | 'finding' | 'unknown';
}

/**
 * Map one check to its row. The backend ships the verdict and the evidenced
 * facts; the catalogue owns every sentence. Unknowns never render as a pass
 * — an unknown row states that it could not be verified (§37.5).
 */
function toCheckRow(check: SecurityCheck, t: SecurityTranslate): CheckRow {
  const base = `security.check.checks.${check.id}`;
  const title = t(`${base}.title`);
  const tone = check.status;
  const fixRoute = check.remediation && REMEDIATION_TARGETS.has(check.remediation.route)
    ? check.remediation.route
    : null;

  if (check.status === 'pass') {
    switch (check.id) {
      case 'two_factor':
        return { id: check.id, title, tone, statusText: t(`${base}.on`), description: null, fixLabel: null, fixRoute: null };
      case 'backup_codes': {
        const unused = Number(check.evidence?.unusedCodes ?? 0);
        return { id: check.id, title, tone, statusText: t(`${base}.remaining`, { count: unused }), description: null, fixLabel: null, fixRoute: null };
      }
      case 'email':
        return { id: check.id, title, tone, statusText: t(`${base}.verified`), description: null, fixLabel: null, fixRoute: null };
      case 'phone':
        return { id: check.id, title, tone, statusText: t(`${base}.onFile`), description: null, fixLabel: null, fixRoute: null };
      case 'passkeys': {
        const enrolled = Number(check.evidence?.enrolled ?? 0);
        return { id: check.id, title, tone, statusText: t(`${base}.registered`, { count: enrolled }), description: null, fixLabel: null, fixRoute: null };
      }
      case 'sign_in_devices':
        return { id: check.id, title, tone, statusText: t(`${base}.allRecognised`), description: null, fixLabel: null, fixRoute: null };
      case 'recent_security_events':
        return { id: check.id, title, tone, statusText: t(`${base}.noneDetected`), description: null, fixLabel: null, fixRoute: null };
      default:
        return { id: check.id, title, tone, statusText: null, description: null, fixLabel: null, fixRoute: null };
    }
  }

  if (check.status === 'finding') {
    switch (check.id) {
      case 'two_factor':
        return { id: check.id, title, tone, statusText: null, description: t(`${base}.finding`), fixLabel: t(`${base}.fix`), fixRoute };
      case 'backup_codes':
        return { id: check.id, title, tone, statusText: null, description: t(`${base}.finding`), fixLabel: t(`${base}.fix`), fixRoute };
      case 'email': {
        // An account with no address on file has no in-app way to add one —
        // the sentence differs and the link is withheld, not dead.
        const absent = check.evidence?.present === false;
        return {
          id: check.id,
          title,
          tone,
          statusText: null,
          description: t(absent ? `${base}.findingAbsent` : `${base}.findingUnverified`),
          fixLabel: absent ? null : t(`${base}.fix`),
          fixRoute: absent ? null : fixRoute,
        };
      }
      case 'phone':
        // No native screen sets a phone — honest fact, no link.
        return { id: check.id, title, tone, statusText: null, description: t(`${base}.finding`), fixLabel: null, fixRoute: null };
      case 'passkeys':
        return { id: check.id, title, tone, statusText: null, description: t(`${base}.finding`), fixLabel: t(`${base}.fix`), fixRoute };
      case 'sign_in_devices':
        return { id: check.id, title, tone, statusText: null, description: t(`${base}.finding`), fixLabel: t(`${base}.fix`), fixRoute };
      case 'recent_security_events':
        return { id: check.id, title, tone, statusText: null, description: t(`${base}.finding`), fixLabel: t(`${base}.fix`), fixRoute };
      default:
        return { id: check.id, title, tone, statusText: null, description: t('security.check.checks.unknownGeneric'), fixLabel: null, fixRoute: null };
    }
  }

  // unknown — the reason decides the sentence; anything unrecognised gets
  // the generic honest one. Never a pass, never a fix link.
  const reasonCopy = check.unknownReason === 'not_visible_to_server'
    ? t(`${base}.unknown`)
    : check.unknownReason === 'not_applicable'
      ? t('security.check.checks.unknownNotApplicable')
      : t('security.check.checks.unknownGeneric');
  return { id: check.id, title, tone, statusText: null, description: reasonCopy, fixLabel: null, fixRoute: null };
}

/**
 * AccountSecurityCheckScreen — the result surface of the guided security
 * check (the security screen's "Run a check" action).
 *
 * Design (AGENTS.md §4 — Anti-AI design policy):
 * - One surface, one action: the findings, and a way to run again. No
 *   score, no shield meter, no streak, no celebration (§27.9 — this is
 *   S1/S2 feedback at most).
 * - Pass rows are quiet: a title and a muted word. Findings carry the
 *   honest sentence and a link to the real screen that fixes it. Unknowns
 *   state that they could not be verified — the backend evidences rows
 *   only, and a fact with no row is not a pass (§37.5).
 * - The findings list is flat rows with hairlines on the canvas — the
 *   default utility structure. No card-on-card, no per-row chrome.
 * - Amber is reserved for unresolved checks; nothing here is red — a
 *   security check finding is not a destructive consequence.
 */
export default function AccountSecurityCheckScreen({ navigation }: Props) {
  const { show } = useToast();
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('settings');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [checks, setChecks] = useState<SecurityCheck[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [rerunning, setRerunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (mode: 'initial' | 'rerun') => {
    if (mode === 'initial') setLoading(true);
    else setRerunning(true);
    setError(null);
    // One honest failure path for both a dropped request and a response
    // that evaluated nothing: an empty check list is NOT a clean result —
    // showing "everything looks good" off zero evaluated rows would
    // fabricate it. The catalogue sentence, never an internal marker.
    const fail = (message: string) => {
      setError(message);
      if (mode === 'initial') {
        setChecks(null);
      } else {
        // A failed refresh keeps the previous results on screen and says so
        // — silently leaving stale findings labelled as current would lie.
        show(message, 'error');
      }
    };
    try {
      const result = await runSecurityCheck();
      if (!result.checks || result.checks.length === 0) {
        fail(t('security.check.error'));
        return;
      }
      setChecks(result.checks);
    } catch (err) {
      const parsed = parseApiError(err, t('security.check.error'));
      fail(parsed.message);
    } finally {
      setLoading(false);
      setRerunning(false);
    }
  }, [t, show]);

  // The check runs ONCE when the surface opens; re-runs are the explicit
  // button. The mount effect deliberately does not depend on `run`: its
  // identity changes whenever the translation callback does, and a
  // re-fire would toggle the loading flag and re-fetch in a loop. The ref
  // keeps the effect mount-scoped while always calling the latest run.
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    void runRef.current('initial');
  }, []);

  const handleRerun = useCallback(() => {
    haptic.light();
    void run('rerun');
  }, [haptic, run]);

  const openRemediation = useCallback((route: string) => {
    haptic.light();
    if (route === '/security/two-factor') {
      navigation.navigate('TwoFactorSetup');
    } else if (route === '/verification') {
      navigation.navigate('Verification');
    } else if (route === '/account-security') {
      // The check surface is presented over the security screen — its
      // sessions and passkey rows are the fix.
      navigation.goBack();
    }
  }, [navigation, haptic]);

  // ── Loading state ────────────────────────────────────────────────────
  if (loading) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('security.check.title')}
            onClose={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState variant="loading" title={t('security.check.loading')} />
      </FlagshipScreen>
    );
  }

  // ── Error state (no results to keep) ─────────────────────────────────
  if (error && !checks) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('security.check.title')}
            onClose={() => navigation.goBack()}
          />
        }
      >
        <FlagshipState
          variant="error"
          title={error}
          actionLabel={t('security.retry')}
          onAction={() => {
            setLoading(true);
            void run('initial');
          }}
        />
      </FlagshipScreen>
    );
  }

  const rows = (checks ?? []).map((check) => toCheckRow(check, t));
  const hasFindings = (checks ?? []).some((check) => check.status === 'finding');

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={
        <FlagshipHeader
          title={t('security.check.title')}
          onClose={() => navigation.goBack()}
        />
      }
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: Space.sm, paddingBottom: Space.xl }}
        showsVerticalScrollIndicator={false}
      >
        {/* One honest sentence — not a score. Findings lead; when there are
            none, the surface says so without celebrating. */}
        <Text style={[styles.summary, { color: colors.textSecondary }]}>
          {hasFindings ? t('security.check.summaryFindings') : t('security.check.summaryClean')}
        </Text>

        <View style={styles.list}>
          {rows.map((row, index) => (
            <CheckResultRow
              key={row.id}
              row={row}
              isLast={index === rows.length - 1}
              onFix={row.fixRoute ? () => openRemediation(row.fixRoute as string) : undefined}
              styles={styles}
            />
          ))}
        </View>

        {/* Re-run — the only action on the surface. */}
        <AppButton
          title={rerunning ? '…' : t('security.check.rerun')}
          variant="ghost"
          size="md"
          disabled={rerunning}
          onPress={handleRerun}
          style={styles.rerunBtn}
        />
      </ScrollView>
    </FlagshipScreen>
  );
}

// ── Findings row ────────────────────────────────────────────────────────

function CheckResultRow({
  row,
  isLast,
  onFix,
  styles }: {
  row: CheckRow;
  isLast: boolean;
  onFix?: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const { colors } = useAppTheme();
  const label = [row.title, row.statusText ?? row.description].filter(Boolean).join(', ');

  return (
    <View
      style={[styles.row, !isLast && { borderBottomColor: colors.borderSubtle }]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
    >
      <View style={styles.rowMain}>
        <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{row.title}</Text>
        {row.statusText ? (
          <Text style={[styles.rowStatus, { color: colors.textMuted }]}>{row.statusText}</Text>
        ) : null}
      </View>
      {row.description ? (
        // The surface family's grammar: amber for an unresolved check,
        // neutral for a fact that could not be verified (§4 — red stays
        // for confirmed destructive consequence, and none of this is).
        <Text
          style={[
            styles.rowDescription,
            { color: row.tone === 'finding' ? colors.warning : colors.textSecondary },
          ]}
        >
          {row.description}
        </Text>
      ) : null}
      {row.fixLabel && onFix ? (
        <AppButton
          title={row.fixLabel}
          variant="ghost"
          size="sm"
          onPress={onFix}
          style={styles.fixBtn}
        />
      ) : null}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    summary: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      paddingHorizontal: Space.md,
      marginBottom: Space.sm },
    list: {
      marginHorizontal: Space.md,
      borderRadius: Radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.surface },
    row: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      borderBottomWidth: Stroke.hairline,
      gap: Space.xs },
    rowMain: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Space.md },
    rowTitle: {
      flexShrink: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    rowStatus: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    rowDescription: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing },
    fixBtn: {
      alignSelf: 'flex-start' },
    rerunBtn: {
      alignSelf: 'flex-start',
      marginLeft: Space.md,
      marginTop: Space.lg } });
}