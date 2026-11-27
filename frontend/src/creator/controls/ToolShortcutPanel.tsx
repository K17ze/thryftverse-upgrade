import React, { useState, useRef } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../../components/common/AppIcon';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from './CreatorGlyph';
import type { ContextToolRailModel } from './ContextToolRail';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const styles = StyleSheet.create({
  header: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
  },
  row: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent', // overridden inline or via theme if needed, but kept structure consistent
  },
  listContainer: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  centerContent: {
    minHeight: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export function ToolShortcutPanel({ model }: { model: ContextToolRailModel['shortcuts'] }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const { t: tc } = useAppTranslation('common');
  const [expanded, setExpanded] = useState(false);

  // State for pending ID and save failure as requested
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  // Ref to reserve a pin write before awaiting (boolean ref)
  const isWritingRef = useRef<boolean>(false);

  const pinnedCount = model.pinnedIds.size;
  const atCap = pinnedCount >= model.maxPinned;

  const handleToggle = async (id: string, checked: boolean) => {
    if (isWritingRef.current) return;

    const choice = model.choices.find(c => c.id === id);
    if (!checked && (atCap || !choice?.canPin)) return;
    // Reserve the write
    isWritingRef.current = true;
    setPendingId(id);
    setSaveFailed(false);

    try {
      await model.setPinned(id, !checked);
    } catch (e) {
      setSaveFailed(true);
    } finally {
      isWritingRef.current = false;
      setPendingId(null);
    }
  };

  const handleRetry = () => {
    void model.reload();
  };

  return (
    <View>
      <AnimatedPressable
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        style={styles.header}
      >
        <AppIcon name={expanded ? 'chevron-down' : 'chevron-forward'} size="sm" decorative />
        <Text
          style={[
            {
              color: colors.textPrimary,
              flex: 1,
              marginLeft: Space.sm,
              fontSize: TypographyV2.body.size,
              lineHeight: TypographyV2.body.lineHeight,
              fontFamily: TypographyV2.body.fontFamily
            }
          ]}
        >
          {t('shortcuts.title')}
        </Text>
      </AnimatedPressable>

      {expanded && (
        <View style={[styles.listContainer, { borderColor: colors.border }]}>
          {model.loading ? (
            <View style={styles.centerContent}>
              <ActivityIndicator size="small" color={colors.brand} />
              <Text
                style={[
                  {
                    color: colors.textMuted,
                    marginTop: Space.xs,
                    fontSize: TypographyV2.meta.size,
                    lineHeight: TypographyV2.meta.lineHeight,
                    fontFamily: TypographyV2.meta.fontFamily
                  }
                ]}
              >
                {tc('states.loading')}
              </Text>
            </View>
          ) : model.loadFailed ? (
            <View style={styles.centerContent}>
              <Text
                style={[
                  {
                    color: colors.dangerText,
                    fontSize: TypographyV2.meta.size,
                    lineHeight: TypographyV2.meta.lineHeight,
                    fontFamily: TypographyV2.meta.fontFamily
                  }
                ]}
              >
                {t('shortcuts.loadError')}
              </Text>
              <AnimatedPressable
                onPress={handleRetry}
                accessibilityRole="button"
                style={{ marginTop: Space.sm, minHeight: Control.row }}
              >
                <Text
                  style={[
                    {
                      color: colors.brand,
                      fontSize: TypographyV2.body.size,
                      lineHeight: TypographyV2.body.lineHeight,
                      fontFamily: TypographyV2.body.fontFamily
                    }
                  ]}
                >
                  {tc('buttons.retry')}
                </Text>
              </AnimatedPressable>
            </View>
          ) : model.choices.length === 0 ? (
            <View style={styles.centerContent}>
              <Text
                style={[
                  {
                    color: colors.textMuted,
                    fontSize: TypographyV2.meta.size,
                    lineHeight: TypographyV2.meta.lineHeight,
                    fontFamily: TypographyV2.meta.fontFamily
                  }
                ]}
              >
                {t('shortcuts.empty')}
              </Text>
            </View>
          ) : (
            <>
              <Text
                style={[
                  {
                    color: colors.textMuted,
                    paddingVertical: Space.sm,
                    paddingHorizontal: Space.md,
                    fontSize: TypographyV2.meta.size,
                    lineHeight: TypographyV2.meta.lineHeight,
                    fontFamily: TypographyV2.meta.fontFamily
                  }
                ]}
              >
                {t('shortcuts.summary', { count: pinnedCount, limit: model.maxPinned })}
              </Text>

              {atCap && (
                <Text
                  style={[
                    {
                      color: colors.textMuted,
                      paddingVertical: Space.sm,
                      paddingHorizontal: Space.md,
                      fontSize: TypographyV2.meta.size,
                      lineHeight: TypographyV2.meta.lineHeight,
                      fontFamily: TypographyV2.meta.fontFamily
                    }
                  ]}
                >
                  {t('shortcuts.limit')}
                </Text>
              )}

              {model.choices.map((choice) => {
                const checked = model.pinnedIds.has(choice.id);
                const isPending = pendingId === choice.id;
                const disabled = pendingId !== null || (!checked && (!choice.canPin || atCap));

                return (
                  <AnimatedPressable
                    key={choice.id}
                    onPress={() => handleToggle(choice.id, checked)}
                    accessibilityRole="switch"
                    accessibilityState={{
                      checked,
                      disabled,
                      busy: isPending
                    }}
                    disabled={disabled}
                    style={[styles.row, { borderColor: colors.border }]}
                  >
                    {choice.glyph ? (
                      <CreatorGlyph name={choice.glyph} size={20} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
                    ) : choice.icon ? (
                      <AppIcon name={choice.icon} size="standard" decorative />
                    ) : null}

                    <Text
                      style={[
                        {
                          color: colors.textPrimary,
                          flex: 1,
                          marginLeft: Space.sm,
                          fontSize: TypographyV2.body.size,
                          lineHeight: TypographyV2.body.lineHeight,
                          fontFamily: TypographyV2.body.fontFamily
                        }
                      ]}
                    >
                      {choice.label ?? t('shortcuts.unavailable', { position: [...model.pinnedIds].indexOf(choice.id) + 1 })}
                    </Text>

                    <AppIcon name={checked ? 'pin' : 'pin-outline'} size="sm" decorative />
                  </AnimatedPressable>
                );
              })}

              {saveFailed && (
                <View
                  accessibilityLiveRegion="polite"
                  style={{ paddingVertical: Space.sm, paddingHorizontal: Space.md }}
                >
                  <Text
                    style={[
                      {
                        color: colors.dangerText,
                        fontSize: TypographyV2.meta.size,
                        lineHeight: TypographyV2.meta.lineHeight,
                        fontFamily: TypographyV2.meta.fontFamily
                      }
                    ]}
                  >
                    {t('shortcuts.saveError')}
                  </Text>
                </View>
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}
