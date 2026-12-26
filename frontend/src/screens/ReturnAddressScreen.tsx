/**
 * ReturnAddressScreen — the seller's declared return destination (eBay
 * addresses_primary_return_address / addresses_set_as_primary_return grammar,
 * OBSERVED via REA; migration 436).
 *
 * One address per seller: the form is pre-filled when a declaration exists and
 * starts empty when it does not — the honest undeclared state. Saving upserts
 * (the server's owner-unique key), removing clears it. Nothing is ever
 * fabricated: a buyer sees the address only through their approved return's
 * case read, and says nothing when the seller declared none (§11).
 *
 * Field bounds mirror the server schema and the migration's CHECKs; the client
 * bounds shape the UX, the server's are the authority.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import {
  getMyReturnAddress,
  saveMyReturnAddress,
  deleteMyReturnAddress,
  type SellerReturnAddress,
} from '../services/returnsApi';
import { Space, Radius } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Props = NativeStackScreenProps<RootStackParamList, 'ReturnAddress'>;

type LoadState = 'loading' | 'ready' | 'error';

// Field bounds mirror the server schema (returnAddressBodySchema in
// backend routes/returns.ts) and migration 436's CHECK constraints — the
// durable floor. Client bounds only shape the UX; the server's are the authority.
const FIELD_BOUNDS: Record<keyof SellerReturnAddress, { min: number; max: number }> = {
  name: { min: 1, max: 120 },
  street: { min: 1, max: 240 },
  city: { min: 1, max: 120 },
  postcode: { min: 2, max: 16 },
};

const EMPTY_FORM: SellerReturnAddress = { name: '', street: '', city: '', postcode: '' };

export default function ReturnAddressScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('returns');
  const { show } = useToast();
  const haptic = useHaptic();

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [address, setAddress] = useState<SellerReturnAddress | null>(null);
  const [form, setForm] = useState<SellerReturnAddress>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    setLoadState('loading');
    try {
      const res = await getMyReturnAddress();
      const next = res.ok ? res.address : null;
      setAddress(next);
      setForm(next ?? EMPTY_FORM);
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setField = (field: keyof SellerReturnAddress, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    if (saving) return;
    // Client-side honesty gate: every field trimmed and within bounds before
    // the wire — the server re-validates regardless.
    const trimmed: SellerReturnAddress = {
      name: form.name.trim(),
      street: form.street.trim(),
      city: form.city.trim(),
      postcode: form.postcode.trim(),
    };
    const invalid = (Object.keys(FIELD_BOUNDS) as Array<keyof SellerReturnAddress>).find((field) => {
      const { min, max } = FIELD_BOUNDS[field];
      const len = trimmed[field].length;
      return len < min || len > max;
    });
    if (invalid) {
      show(t('returnAddress.fieldInvalid', { field: t(`returnAddress.fields.${invalid}`) }), 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await saveMyReturnAddress(trimmed);
      if (res.ok) {
        setAddress(res.address);
        setForm(res.address);
        haptic.medium();
        show(t('returnAddress.saved'), 'success');
      }
    } catch {
      show(t('returnAddress.saveFailed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setConfirmDelete(false);
    try {
      await deleteMyReturnAddress();
      setAddress(null);
      setForm(EMPTY_FORM);
      haptic.medium();
      show(t('returnAddress.removed'), 'info');
    } catch {
      show(t('returnAddress.removeFailed'), 'error');
    }
  };

  const styles = React.useMemo(
    () => createStyles(colors),
    [colors],
  );

  const renderField = (field: keyof SellerReturnAddress, multiline = false) => (
    <View style={styles.fieldGroup} key={field}>
      <Text style={styles.fieldLabel}>{t(`returnAddress.fields.${field}`)}</Text>
      <TextInput
        style={[styles.fieldInput, multiline && styles.fieldInputMultiline]}
        value={form[field]}
        onChangeText={(value) => setField(field, value)}
        placeholder={t(`returnAddress.placeholders.${field}`)}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        editable={!saving}
        accessibilityLabel={t(`returnAddress.fields.${field}`)}
      />
    </View>
  );

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('returnAddress.title')}
          subtitle={t('returnAddress.subtitle')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {loadState === 'loading' && (
        <FlagshipState variant="loading" title={t('returnAddress.loading')} />
      )}
      {loadState === 'error' && (
        <FlagshipState
          variant="error"
          title={t('returnAddress.loadFailed')}
          actionLabel={t('returnAddress.retry')}
          onAction={() => { void load(); }}
        />
      )}
      {loadState === 'ready' && (
        <View style={styles.container}>
          <Text style={styles.helper}>{t('returnAddress.helper')}</Text>
          {renderField('name')}
          {renderField('street', true)}
          {renderField('city')}
          {renderField('postcode')}
          <AppButton
            title={t('returnAddress.save')}
            variant="primary"
            onPress={() => { void handleSave(); }}
            disabled={saving}
            loading={saving}
            style={styles.saveButton}
          />
          {address !== null && (
            <AppButton
              title={t('returnAddress.remove')}
              variant="ghost"
              onPress={() => { haptic.selection(); setConfirmDelete(true); }}
              disabled={saving}
              style={styles.removeButton}
            />
          )}
        </View>
      )}
      <ConfirmationSheet
        visible={confirmDelete}
        title={t('returnAddress.removeTitle')}
        message={t('returnAddress.removeBody')}
        confirmLabel={t('returnAddress.removeConfirm')}
        cancelLabel={t('returnAddress.removeCancel')}
        variant="danger"
        onConfirm={() => { void handleDelete(); }}
        onDismiss={() => setConfirmDelete(false)}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: Space.lg,
      paddingTop: Space.md,
      paddingBottom: Space.xxl,
    },
    helper: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      marginBottom: Space.lg,
    },
    fieldGroup: {
      marginBottom: Space.md,
    },
    fieldLabel: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.caption.fontFamily,
      color: colors.textMuted,
      marginBottom: Space.xs,
    },
    fieldInput: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
    },
    fieldInputMultiline: {
      minHeight: 72,
      textAlignVertical: 'top',
    },
    saveButton: {
      marginTop: Space.md,
    },
    removeButton: {
      marginTop: Space.sm,
    },
  });
}