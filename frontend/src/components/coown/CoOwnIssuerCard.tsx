import React from 'react';
import { View, Text, StyleSheet, Pressable, Linking } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space, Stroke, AvatarSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

/** Vehicle document — tap to open. */
export interface CoOwnVehicleDocument {
  label: string;
  uri: string;
}

/** Vehicle props — the issuance vehicle structure (§01 §B, §04 §A6). */
export interface CoOwnVehicleFields {
  vehicleName?: string;
  legalForm?: string;
  jurisdiction?: string;
  operator?: string;
  custodian?: string;
  documents?: CoOwnVehicleDocument[];
}

export interface CoOwnIssuerCardProps extends CoOwnVehicleFields {
  username: string;
  avatarUri?: string | null;
  verified?: boolean;
  rating?: number | null;
  reviewCount?: number | null;
  location?: string | null;
  memberSince?: string | null;
  isFollowing?: boolean;
  onPress?: () => void;
  onMessage?: () => void;
  canMessage?: boolean;
}

export function CoOwnIssuerCard({
  username,
  avatarUri,
  verified,
  rating,
  reviewCount,
  location,
  memberSince,
  isFollowing,
  onPress,
  onMessage,
  canMessage,
  vehicleName,
  legalForm,
  jurisdiction,
  operator,
  custodian,
  documents,
}: CoOwnIssuerCardProps) {
  const { colors } = useAppTheme();
  const hasVehicle = vehicleName || legalForm || jurisdiction || operator || custodian || (documents && documents.length > 0);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Issuer ${username}${verified ? ', verified' : ''}${rating ? `, rating ${rating} stars` : ''}${vehicleName ? `, vehicle ${vehicleName}` : ''}`}
    >
      <View style={[styles.root, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.avatarWrap}>
          {avatarUri ? (
            <CachedImage uri={avatarUri} style={styles.avatar} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon name="profile" size={IconSize.lg} color="textMuted" opticalCenter accessible={false} />
            </View>
          )}
        </View>

        <View style={styles.identity}>
          <View style={styles.nameRow}>
            <Text style={[styles.username, { color: colors.textPrimary }]} numberOfLines={1}>{username}</Text>
            {verified ? (
              <AppIcon name="verified" focused size={IconSize.sm} color="brand" opticalCenter accessible={false} />
            ) : null}
          </View>
          <Text style={[styles.role, { color: colors.textSecondary }]}>
            {hasVehicle && vehicleName ? vehicleName : 'Co-Own issuer'}
          </Text>

          <View style={styles.statsRow}>
            {rating != null ? (
              <View style={styles.statItem}>
                <AppIcon name="star" focused size={IconSize.xs} color="ratingStar" opticalCenter accessible={false} />
                <Text style={[styles.statText, { color: colors.textSecondary }]}>
                  {rating.toFixed(1)}{reviewCount != null ? ` (${reviewCount})` : ''}
                </Text>
              </View>
            ) : null}
            {location ? (
              <View style={styles.statItem}>
                <AppIcon name="location" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
                <Text style={[styles.statText, { color: colors.textSecondary }]} numberOfLines={1}>{location}</Text>
              </View>
            ) : null}
            {memberSince ? (
              <View style={styles.statItem}>
                <AppIcon name="clock" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
                <Text style={[styles.statText, { color: colors.textSecondary }]}>Since {memberSince}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {onMessage && canMessage ? (
          <Pressable
            onPress={(e) => { e.stopPropagation(); onMessage(); }}
            style={[styles.msgBtn, { borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel={`Message ${username}`}
          >
            <AppIcon name="chat" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
          </Pressable>
        ) : null}

        {/* Vehicle section — new. Rendered when any vehicle field is present. */}
        {hasVehicle && (
          <View style={[styles.vehicleSection, { borderColor: colors.border }]}>
            {legalForm && (
              <VehicleRow icon="business" label="Legal form" value={legalForm} colors={colors} />
            )}
            {jurisdiction && (
              <VehicleRow icon="globe" label="Jurisdiction" value={jurisdiction} colors={colors} />
            )}
            {operator && (
              <VehicleRow icon="profile" label="Operator" value={operator} colors={colors} />
            )}
            {custodian && (
              <VehicleRow icon="protection" label="Custodian" value={custodian} colors={colors} />
            )}
            {documents && documents.length > 0 && (
              <View style={styles.documentsSection}>
                <Text style={[styles.documentsHeader, { color: colors.textMuted }]}>Documents</Text>
                {documents.map((doc, i) => (
                  <Pressable
                    key={i}
                    onPress={(e) => { e.stopPropagation(); Linking.openURL(doc.uri); }}
                    style={styles.documentRow}
                    accessibilityRole="link"
                    accessibilityLabel={`Open document: ${doc.label}`}
                  >
                    <AppIcon name="document" size={IconSize.xs} color="textSecondary" opticalCenter accessible={false} />
                    <Text style={[styles.documentLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                      {doc.label}
                    </Text>
                    <AppIcon name="link" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}
      </View>
    </Pressable>
  );
}

/** A vehicle info row — icon + label + value. */
function VehicleRow({
  icon,
  label,
  value,
  colors,
}: {
  icon: string;
  label: string;
  value: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View style={styles.vehicleRow}>
      <AppIcon name={icon} size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
      <Text style={[styles.vehicleRowLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.vehicleRowValue, { color: colors.textSecondary }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

/** Alias for the upgraded component — the spec calls it CoOwnVehicleCard. */
export const CoOwnVehicleCard = CoOwnIssuerCard;

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
  },
  avatarWrap: {
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  avatar: {
    width: AvatarSize.thread,
    height: AvatarSize.thread,
    borderRadius: Radius.xxl,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: {
    flex: 1,
    gap: Space.xxsXs,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  username: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  role: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs,
    flexWrap: 'wrap',
  },
  statItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  statText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  msgBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  // ── Vehicle section ──
  vehicleSection: {
    width: '100%',
    marginTop: Space.sm,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Space.xs,
  },
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xxs,
  },
  vehicleRowLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    width: 80,
  },
  vehicleRowValue: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  documentsSection: {
    gap: Space.xs,
    marginTop: Space.xs,
  },
  documentsHeader: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  documentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xxs,
  },
  documentLabel: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
});
