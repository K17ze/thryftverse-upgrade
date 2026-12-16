import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppInput } from '../ui/AppInput';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useStore, useIsGuest } from '../../store/useStore';
import { useHaptic } from '../../hooks/useHaptic';
import { parseApiError } from '../../lib/apiClient';
import { checkUsernameAvailability, updateMyProfile } from '../../services/profileApi';
import {
  getActiveIdentityCompletion,
  completeIdentityCompletion,
  type IdentityCompletionArm } from '../../services/identityCompletion';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * The post-passwordless-creation identity-completion moment (S1).
 *
 * A passwordless creation mints a machine-generated handle and captures no
 * display name when the provider supplies none. This sheet is the one
 * restrained chance to choose: display name + handle, both optional,
 * skippable, never blocking the feed. The seeded handle remains the
 * user's identity until they choose one — and the sheet says so
 * truthfully instead of pretending the seed is theirs.
 *
 * Self-gating: renders nothing unless the auth service armed this account
 * (services/identityCompletion) and the user is authenticated. One-shot
 * per account — skipping or saving marks it done, so a returning sign-in
 * is never re-prompted.
 *
 * Handle rules are the platform's existing ones (3–32 chars, case-
 * insensitive collision enforced at PATCH with 409 USERNAME_TAKEN); the
 * live availability check rides the same endpoint and debounce grammar
 * EditProfileScreen uses.
 */

type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken';

export function IdentityCompletionSheet() {
  const currentUser = useStore((s) => s.currentUser);
  const isGuest = useIsGuest();
  const updateUserProfile = useStore((s) => s.updateUserProfile);
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('auth');

  const [arm, setArm] = React.useState<IdentityCompletionArm | null>(null);
  const [displayName, setDisplayName] = React.useState('');
  const [handle, setHandle] = React.useState('');
  const [usernameStatus, setUsernameStatus] = React.useState<UsernameStatus>('idle');
  const [handleError, setHandleError] = React.useState('');
  const [saveError, setSaveError] = React.useState('');
  const [isSaving, setIsSaving] = React.useState(false);
  const usernameCheckSeq = React.useRef(0);
  const savingRef = React.useRef(false);

  // Read the arm when the account changes. The arm is written by the auth
  // service before the navigation that mounts this gate, so the first read
  // after login already sees it.
  React.useEffect(() => {
    if (!currentUser || isGuest) {
      setArm(null);
      return;
    }
    const active = getActiveIdentityCompletion(currentUser.id);
    setArm(active);
    if (active) {
      setDisplayName(active.providerDisplayName ?? '');
      setHandle('');
      setUsernameStatus('idle');
      setHandleError('');
      setSaveError('');
    }
  }, [currentUser?.id, isGuest]);

  // Debounced live availability check — the EditProfile grammar: latest-
  // wins (a stale response can't clobber a newer input), failure degrades
  // to idle (the PATCH still enforces with 409; a flaky availability read
  // never blocks the user).
  React.useEffect(() => {
    if (!arm) return;
    const trimmed = handle.trim();
    if (trimmed === arm.username || trimmed.length < 3) {
      usernameCheckSeq.current += 1;
      setUsernameStatus('idle');
      return;
    }
    setUsernameStatus('checking');
    const seq = ++usernameCheckSeq.current;
    const timer = setTimeout(() => {
      checkUsernameAvailability(trimmed)
        .then((available) => {
          if (seq !== usernameCheckSeq.current) return;
          setUsernameStatus(available ? 'available' : 'taken');
          if (!available) setHandleError(t('identityCompletion.handleTaken'));
        })
        .catch(() => {
          if (seq === usernameCheckSeq.current) setUsernameStatus('idle');
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [handle, arm, t]);

  const skip = React.useCallback(() => {
    if (!arm) return;
    // Skipping is a choice, not a failure: the moment is done for this
    // account and the seeded handle simply remains (the sheet said so).
    completeIdentityCompletion(arm.userId);
    setArm(null);
  }, [arm]);

  const handleSave = React.useCallback(async () => {
    if (!arm || savingRef.current) return;
    const trimmedHandle = handle.trim();
    const trimmedName = displayName.trim();
    const sendsHandle = trimmedHandle.length > 0 && trimmedHandle !== arm.username;
    // The PATCH contract cannot unset a display name (min(1)) — a cleared
    // field sends nothing and the provider's name simply stays. Sending an
    // empty value would 400; pretending the clear persisted would lie.
    const sendsName = trimmedName.length > 0 && trimmedName !== (arm.providerDisplayName ?? '');

    if (trimmedHandle.length > 0 && trimmedHandle.length < 3) {
      setHandleError(t('identityCompletion.handleTooShort'));
      return;
    }
    if (sendsHandle && usernameStatus === 'taken') {
      setHandleError(t('identityCompletion.handleTaken'));
      return;
    }
    if (!sendsName && !sendsHandle) {
      // Nothing sendable — the honest action is the skip path.
      skip();
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setSaveError('');
    try {
      await updateMyProfile({
        ...(sendsHandle ? { username: trimmedHandle } : {}),
        ...(sendsName ? { displayName: trimmedName } : {}),
      });
      updateUserProfile({
        ...(sendsHandle ? { username: trimmedHandle } : {}),
        ...(sendsName ? { displayName: trimmedName } : {}),
      });
      haptic.patterns.save();
      completeIdentityCompletion(arm.userId);
      setArm(null);
    } catch (err) {
      const parsed = parseApiError(err, t('identityCompletion.saveFailed'));
      if (parsed.code === 'USERNAME_TAKEN' || parsed.status === 409) {
        setUsernameStatus('taken');
        setHandleError(t('identityCompletion.handleTaken'));
      } else {
        setSaveError(parsed.message);
      }
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [arm, handle, displayName, usernameStatus, haptic, t, skip, updateUserProfile]);

  if (!arm || !currentUser) {
    return null;
  }

  return (
    <BottomSheet
      visible={Boolean(arm)}
      onDismiss={skip}
      snapPoint={0.52}
    >
      <View style={styles.content}>
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {t('identityCompletion.title')}
        </Text>
        {/* The truthful line: the seeded handle is the current identity
            until the user chooses. Stated, not implied. */}
        <Text style={styles.seededNote} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('identityCompletion.seededNote', { username: arm.username })}
        </Text>

        <AppInput
          appearance="outline"
          label={t('identityCompletion.displayNameLabel')}
          placeholder={t('identityCompletion.displayNamePlaceholder')}
          autoCapitalize="words"
          autoCorrect={false}
          value={displayName}
          onChangeText={(value) => setDisplayName(value.slice(0, 120))}
          containerStyle={styles.field}
        />

        <AppInput
          appearance="outline"
          label={t('identityCompletion.handleLabel')}
          placeholder={t('identityCompletion.handlePlaceholder')}
          autoCapitalize="none"
          autoCorrect={false}
          value={handle}
          onChangeText={(value) => {
            setHandle(value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32));
            if (handleError) setHandleError('');
          }}
          errorText={handleError || undefined}
          helperText={
            usernameStatus === 'checking'
              ? t('identityCompletion.handleChecking')
              : usernameStatus === 'available'
                ? t('identityCompletion.handleAvailable')
                : undefined
          }
          containerStyle={styles.field}
        />

        {saveError ? (
          <Text style={styles.saveError} accessibilityLiveRegion="assertive" maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {saveError}
          </Text>
        ) : null}

        <AnimatedPressable
          style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
          activeOpacity={0.9}
          onPress={() => void handleSave()}
          disabled={isSaving}
          accessibilityRole="button"
          accessibilityLabel={t('identityCompletion.saveA11y')}
        >
          <Text style={styles.saveBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {isSaving ? t('identityCompletion.saving') : t('identityCompletion.save')}
          </Text>
        </AnimatedPressable>

        <AnimatedPressable
          style={styles.skipBtn}
          hitSlop={HitSlop.around(12)}
          activeOpacity={0.7}
          onPress={skip}
          accessibilityRole="button"
          accessibilityLabel={t('identityCompletion.skipA11y')}
        >
          <Text style={styles.skipBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('identityCompletion.skip')}
          </Text>
        </AnimatedPressable>
      </View>
    </BottomSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    content: {
      paddingHorizontal: Space.md,
      paddingTop: Space.xs,
      paddingBottom: Space.lg,
      gap: Space.sm,
    },
    title: {
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      fontSize: TypographyV2.sectionTitle.size,
      color: colors.textPrimary,
    },
    seededNote: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary,
      marginBottom: Space.xs,
    },
    field: {
      marginBottom: 0,
    },
    saveError: {
      fontFamily: TypographyV2.caption.fontFamily,
      fontSize: TypographyV2.caption.size,
      color: colors.dangerText,
    },
    saveBtn: {
      height: Control.row + 2,
      borderRadius: Radius.md,
      backgroundColor: colors.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Space.xs,
    },
    saveBtnDisabled: {
      opacity: 0.6,
    },
    saveBtnText: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      color: colors.textInverse,
    },
    skipBtn: {
      alignItems: 'center',
      paddingVertical: Space.sm,
      justifyContent: 'center',
      // Hit area beyond the visible text: the charter's separate-hit-area
      // rule — a quiet text-tier action extends its target with hitSlop at
      // the call site, not with a declared box here.
    },
    skipBtnText: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      color: colors.textSecondary,
    },
  });
}