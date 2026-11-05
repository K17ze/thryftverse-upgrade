/**
 * ListingTemplates — save/apply reusable listing detail sets.
 *
 * Restyled to the sell-form grammar (token strokes/typography, sell.*
 * i18n keys) — the previous inline `borderWidth: Stroke.standard` + hard-coded English
 * read as a bolted-on admin panel above the fold (E3 audit). The owning
 * screen now parks it behind the collapsed SellTemplatesSection row below
 * media; `showHeader={false}` drops the inner title so the disclosure row
 * alone names the feature (no duplicated heading).
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useStore } from '../../store/useStore';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { listListingTemplates, createListingTemplate, deleteListingTemplate, applyListingTemplate, type ListingTemplate, type TemplateFields } from '../../services/listingTemplatesApi';

export interface ListingTemplatesProps {
  fields: TemplateFields;
  onApply: (fields: TemplateFields) => void;
  /** Render the inner "Listing templates" title — off when a host section
   *  already names the feature (SellTemplatesSection's disclosure row). */
  showHeader?: boolean;
}

export function ListingTemplates({ fields, onApply, showHeader = true }: ListingTemplatesProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('sell');
  const owner = useStore(s => s.currentUser?.id);
  const [templates, setTemplates] = useState<ListingTemplate[]>([]);
  const [templatesOwner, setTemplatesOwner] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setTemplatesOwner(null); setTemplates([]); setName(''); setBusy(false); setError(null);
    if (owner) {
      void listListingTemplates()
        .then(rows => {
          if (current && useStore.getState().currentUser?.id === owner) {
            setTemplates(rows); setTemplatesOwner(owner);
          }
        })
        .catch(e => {
          if (current && useStore.getState().currentUser?.id === owner) setError(e.message);
        });
    }
    return () => { current = false; };
  }, [owner]);

  const run = async (action: () => Promise<void>) => {
    if (busy || !owner) return;
    const actionOwner = owner;
    setBusy(true); setError(null);
    try {
      await action();
    } catch (e) {
      if (useStore.getState().currentUser?.id === actionOwner) {
        setError(e instanceof Error ? e.message : t('templates.actionFailed'));
      }
    } finally {
      if (useStore.getState().currentUser?.id === actionOwner) setBusy(false);
    }
  };

  if (!owner) return null;

  return (
    <View style={{ gap: Space.sm, paddingVertical: Space.sm }}>
      {showHeader ? (
        <Text style={{ color: colors.textPrimary, fontSize: TypographyV2.bodyStrong.size, fontFamily: FontFamily.semibold }}>
          {t('templates.label')}
        </Text>
      ) : null}
      <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, fontFamily: FontFamily.regular, lineHeight: TypographyV2.meta.lineHeight }}>
        {t('templates.subtitle')}
      </Text>
      {(templatesOwner === owner ? templates : []).map(template => (
        <View key={template.id} style={{ flexDirection: 'row', gap: Space.sm, alignItems: 'center' }}>
          <Pressable
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t('templates.applyA11y', { name: template.name })}
            style={{ flex: 1, paddingVertical: Space.sm, minHeight: Control.hit, justifyContent: 'center' }}
            onPress={() => void run(async () => {
              const result = await applyListingTemplate(template.id);
              if (useStore.getState().currentUser?.id !== owner) return;
              onApply(result.fields);
              setTemplates(rows => rows.map(row => row.id === result.id ? result : row));
            })}
          >
            <Text style={{ color: colors.brand, fontSize: TypographyV2.body.size, fontFamily: FontFamily.medium }}>{template.name}</Text>
          </Pressable>
          <Pressable
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t('templates.deleteA11y', { name: template.name })}
            style={{ minHeight: Control.hit, justifyContent: 'center', paddingHorizontal: Space.xs }}
            onPress={() => void run(async () => {
              await deleteListingTemplate(template.id);
              if (useStore.getState().currentUser?.id === owner) {
                setTemplates(rows => rows.filter(row => row.id !== template.id));
              }
            })}
          >
            <Text style={{ color: colors.dangerText, fontSize: TypographyV2.meta.size, fontFamily: FontFamily.semibold }}>{t('templates.delete')}</Text>
          </Pressable>
        </View>
      ))}
      <TextInput
        value={name}
        onChangeText={setName}
        maxLength={80}
        editable={!busy}
        accessibilityLabel={t('templates.nameA11y')}
        placeholder={t('templates.namePlaceholder')}
        placeholderTextColor={colors.textMuted}
        style={{
          color: colors.textPrimary,
          borderColor: colors.border,
          borderWidth: Stroke.hairline,
          borderRadius: Radius.sm,
          padding: Space.sm,
          fontSize: TypographyV2.body.size,
          fontFamily: FontFamily.regular,
        }}
      />
      <Pressable
        disabled={busy || !name.trim()}
        accessibilityRole="button"
        accessibilityLabel={t('templates.save')}
        style={{ minHeight: Control.hit, justifyContent: 'center' }}
        onPress={() => void run(async () => {
          const template = await createListingTemplate(name.trim(), fields);
          if (useStore.getState().currentUser?.id === owner) {
            setTemplates(rows => [template, ...rows]); setName('');
          }
        })}
      >
        <Text style={{ color: busy || !name.trim() ? colors.textMuted : colors.brand, fontSize: TypographyV2.bodyStrong.size, fontFamily: FontFamily.semibold }}>
          {t('templates.save')}
        </Text>
      </Pressable>
      {busy ? <ActivityIndicator color={colors.brand} /> : null}
      {error ? <Text accessibilityRole="alert" style={{ color: colors.dangerText, fontSize: TypographyV2.meta.size, fontFamily: FontFamily.regular }}>{error}</Text> : null}
    </View>
  );
}
