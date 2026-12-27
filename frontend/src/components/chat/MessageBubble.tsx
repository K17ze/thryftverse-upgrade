import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo } from 'react-native';
import Reanimated, {
  withTiming,
  withSpring,
  type EntryExitAnimationFunction } from 'react-native-reanimated';
import { Control, Space, Radius, Stroke, AspectRatio, IconGrammar, HitSlop } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { CachedImage } from '../CachedImage';
import { VoiceMessageBubble } from './VoiceMessageBubble';
import { VoiceTranscriptionPanel } from './VoiceTranscriptionPanel';
import { useMessageTranslation } from '../../hooks/useMessageTranslation';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getI18nLocale } from '../../i18n/i18n';
import { useSettingsPreferences } from '../../context/SettingsPreferencesContext';
import { useSafeOpenURL } from '../../hooks/useSafeOpenURL';
import { SwipeReplyContext } from '../SwipeableMessage';

interface Reaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  /** The reactor set behind the count — carried so a group thread can offer
   *  a who-reacted view without re-deriving it. Optional because the chip
   *  itself never needs it; the sheet host does. */
  userIds?: string[];
}

interface ReplyInfo {
  senderName: string;
  text: string;
}

// ── Search highlight helper ───────────────────────────────────────────
// Splits the text into segments around the case-insensitive match and
// wraps the matching segment with a contrasting background style.
function highlightSearchMatch(
  text: string,
  query: string,
  baseColor: string,
  highlightColor: string,
  isDark: boolean,
): React.ReactNode[] {
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const segments: React.ReactNode[] = [];
  let cursor = 0;
  let key = 0;

  // Nested <Text> does not inherit the parent's maxFontSizeMultiplier, so
  // the content-tier ceiling is restated on every segment — a highlighted
  // body that dropped the cap would scale past the bubble's grammar.
  while (cursor < text.length) {
    const matchIdx = lowerText.indexOf(lowerQuery, cursor);
    if (matchIdx === -1) {
      segments.push(<Text key={key++} style={{ color: baseColor }} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{text.slice(cursor)}</Text>);
      break;
    }
    // Text before the match
    if (matchIdx > cursor) {
      segments.push(<Text key={key++} style={{ color: baseColor }} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{text.slice(cursor, matchIdx)}</Text>);
    }
    // The match itself — highlighted with a subtle background
    segments.push(
      <Text
        key={key++}
        style={{
          color: baseColor,
          backgroundColor: highlightColor,
          borderRadius: Radius.xs,
          paddingHorizontal: Space.xxs,
        }}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {text.slice(matchIdx, matchIdx + query.length)}
      </Text>,
    );
    cursor = matchIdx + query.length;
  }

  return segments;
}

interface MessageBubbleProps {
  id: string;
  conversationId: string;
  text?: string;
  isMe: boolean;
  senderLabel?: string;
  timestamp?: string;
  status?: 'sending' | 'sent' | 'failed' | 'draft' | 'reconciling' | 'queued';
  readStatus?: 'sending' | 'sent' | 'delivered' | 'read';
  readBy?: string[];
  /** A risk decision held this message: it was stored and stays visible to
   *  the sender only. It is never delivered, so it gets no delivery claim. */
  moderationState?: 'quarantined';
  isGroup?: boolean;
  currentUserId?: string;
  reactions?: Reaction[];
  mediaUri?: string;
  /** Still frame for video bubbles — mediaUri may be an HLS playlist. */
  posterUri?: string;
  mediaType?: 'image' | 'video';
  uploadStatus?: 'uploading' | 'failed' | 'sent';
  voiceDurationMs?: number;
  voiceWaveform?: number[];
  voiceContainer?: 'm4a' | 'ogg' | 'webm' | 'mp4';
  voiceCodec?: 'aac' | 'opus' | 'mp3';
  voiceModerationState?: 'pending' | 'allowed' | 'limited' | 'blocked';
  replyTo?: ReplyInfo | null;
  isFirstInCluster?: boolean;
  isLastInCluster?: boolean;
  showAvatar?: boolean;
  /** When true, the bubble fades in + scales up on mount (new messages only).
   *  Historical messages pass `false` so they do not re-animate on scroll or
   *  initial load (AGENTS.md §16). */
  isNew?: boolean;
  /** When true, renders a subtle AI visual distinction (neutral icon, tinted bubble, AI badge). */
  isAgent?: boolean;
  /** Ionicon name for the agent avatar glyph — used when isAgent is true. */
  agentAvatar?: string;
  /** When true, renders the message as an unconfirmed agent draft with a
   *  muted bubble, a "Draft" label, and a "Send" confirmation action. */
  isDraft?: boolean;
  /** P2-03: message body was edited — renders a small "Edited" marker. */
  isEdited?: boolean;
  /** Save in chat — negotiated persistence. Renders a small bookmark +
   *  "Saved" marker in the meta row; shared state both parties see. */
  isSaved?: boolean;
  onLongPress?: () => void;
  onReactionPress?: () => void;
  /** Group threads only: long-press (or its screen-reader action) on the
   *  reaction chips opens the who-reacted names sheet. In a 1:1 thread the
   *  reactor is always the counterparty, so no handler is passed and the
   *  chips keep their plain press-to-react behavior. */
  onReactionDetails?: () => void;
  onRetry?: () => void;
  onMediaPress?: () => void;
  onReplyPress?: () => void;
  /** Called when the user confirms an agent draft. */
  onConfirmDraft?: () => void;
  documentUri?: string;
  documentName?: string;
  documentMimeType?: string;
  /** Called when the user taps a failed agent draft to retry the send. */
  onRetryDraft?: () => void;
  /** Search query to highlight within the message text. When set, the
   *  matching substring is highlighted with a contrasting background. */
  searchHighlight?: string;
}

function MessageBubbleBase({
  id,
  conversationId,
  text,
  isMe,
  senderLabel,
  timestamp,
  status,
  readStatus,
  readBy,
  moderationState,
  isGroup,
  currentUserId,
  reactions,
  mediaUri,
  posterUri,
  mediaType,
  uploadStatus,
  documentUri,
  documentName,
  documentMimeType,
  voiceDurationMs,
  voiceWaveform,
  voiceContainer,
  voiceCodec,
  voiceModerationState,
  replyTo,
  isFirstInCluster = true,
  isLastInCluster = true,
  showAvatar = false,
  isNew = false,
  isAgent = false,
  agentAvatar,
  isDraft = false,
  isEdited = false,
  isSaved = false,
  onConfirmDraft,
  onRetryDraft,
  onLongPress,
  onReactionPress,
  onReactionDetails,
  onRetry,
  onMediaPress,
  onReplyPress,
  searchHighlight }: MessageBubbleProps) {
  const { colors, isDark } = useAppTheme();
  const { isEnabled: motionEnabled, spring } = useMotionConfig();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('messaging');
  const { autoTranslateMessages } = useSettingsPreferences();
  // Non-null when this bubble sits inside a SwipeableMessage whose swipe
  // gesture offers reply — invoking it runs the exact same callback the
  // gesture commits to (same quoted-message context).
  const swipeReplyAction = React.useContext(SwipeReplyContext);

  // Double-tap-to-react (Instagram/iMessage signature): a second tap inside
  // the window opens the react UI for this message. Scoped to the bubble
  // body's onPress, so it never competes with the inner media/reply presses
  // (those are separate Pressables and swallow their own taps).
  const lastTapAtRef = React.useRef(0);
  const handleBubblePress = () => {
    const now = Date.now();
    if (now - lastTapAtRef.current < 280) {
      lastTapAtRef.current = 0;
      onReactionPress?.();
    } else {
      lastTapAtRef.current = now;
    }
  };

  // AI-powered message translation (WhatsApp/Instagram pattern)
  // Shows a "Translate" link for messages in a foreign language
  const userLocale = getI18nLocale();
  const {
    translatedText,
    isLoading: isTranslating,
    isTranslated,
    isForeignLanguage,
    sourceLanguageName,
    error: translationError,
    translate,
    revert,
    retry,
  } = useMessageTranslation({
    messageId: id,
    text,
    userLocale,
    autoTranslate: autoTranslateMessages,
  });

  // Bubble enter animation — fade in + scale-up (spring, 250ms).
  // Only applied to genuinely new messages; historical messages pass
  // isNew=false so they never re-animate on scroll or initial mount
  // (AGENTS.md §16, WhatsApp 2026 bubble animation).
  const bubbleEntering: EntryExitAnimationFunction | undefined =
    motionEnabled && isNew
      ? () => {
          'worklet';
          return {
            animations: {
              opacity: withTiming(1, { duration: Motion.duration.normal }),
              transform: [{ scale: withSpring(1, spring.settle) }] },
            initialValues: {
              opacity: 0,
              transform: [{ scale: 0.92 }] } };
        }
      : undefined;

  // Reaction badge pop-in — spring-scale (0.8 → 1.0, 200ms).
  // Matches iMessage tapback pop. Respects reduced-motion (no animation).
  const reactionEntering: EntryExitAnimationFunction | undefined = motionEnabled
    ? () => {
        'worklet';
        return {
          animations: {
            transform: [{ scale: withSpring(1, spring.tap) }] },
          initialValues: {
            transform: [{ scale: 0.8 }] } };
      }
    : undefined;
  const hasFailed = status === 'failed' || uploadStatus === 'failed';
  const isUploading = uploadStatus === 'uploading' || status === 'sending';
  const isHeldForReview = moderationState === 'quarantined';
  const isMedia = !!mediaUri;

  const otherReaders = (readBy ?? []).filter((uid) => uid !== currentUserId);
  const readCount = otherReaders.length;
  const isRead = readCount > 0;

  const bubbleBg = isMe
    ? colors.brand
    : isAgent
      ? colors.brandSubtle
      : colors.surfaceAlt;
  const bubbleText = isMe ? colors.textInverse : colors.textPrimary;
  // On-brand bubble meta (timestamps, tick glyphs): scrimText* is the wrong
  // token family — it is white-on-scrim chrome, which renders near-invisible
  // on the light `brand` bubble in dark mode (and ~2.9:1 on the dark bubble
  // in light mode). `onBrandMuted` is the semantic muted on-brand ink
  // (reduced-alpha textInverse): ~8:1 effective on both brand fills (wave33).
  const metaColor = isMe ? colors.onBrandMuted : colors.textMuted;
  const bubbleBorder = undefined;

  const isStandalone = isFirstInCluster && isLastInCluster;
  const isTop = isFirstInCluster && !isLastInCluster;
  const isBottom = !isFirstInCluster && isLastInCluster;

  const a11yLabel = [
    isMe ? 'Your message' : senderLabel ? `${senderLabel}'s message` : 'Message',
    text ? text.slice(0, 100) : mediaUri ? (mediaType === 'video' ? 'video' : 'photo') : undefined,
    isHeldForReview
      ? 'held for review, visible only to you'
      : status === 'failed'
        ? 'failed to send'
      : status === 'sending'
        ? 'sending'
        : status === 'queued'
          ? 'waiting for connection'
          : status === 'reconciling'
            ? 'confirming delivery'
            : undefined,
  ].filter(Boolean).join(', ');

  // ── Accessible message node ─────────────────────────────────────────
  // The bubble is ONE accessibility element. Every affordance a gesture or
  // a nested control offers is mirrored as a named accessibility action
  // (TalkBack actions menu / VoiceOver custom actions) so a screen-reader
  // user never meets a "button" that cannot be activated:
  //   activate            → opens the media/document this message carries,
  //                         else the same actions menu a long-press shows
  //   reply               → the swipe-to-reply callback (when offered)
  //   longpress           → "Show message actions"
  //   openMedia / openDocument / showRepliedMessage → the nested controls
  // Activation is routed through onAccessibilityAction rather than onPress,
  // so sighted single-tap behaviour is unchanged.
  const openDocument = useSafeOpenURL();
  const openAttachedDocument = React.useCallback(() => {
    if (!documentUri) return;
    // The app's one open-a-URL boundary. A document that no handler will take
    // used to reject into `catch(() => undefined)`: the row was tapped, nothing
    // happened, and the reader was left with no way to get the file. The hook
    // names the document and copies its link instead — a failure with a recovery.
    void openDocument(documentUri, documentName);
  }, [documentUri, documentName, openDocument]);

  const bubbleActions = React.useMemo<AccessibilityActionInfo[]>(() => {
    const actions: AccessibilityActionInfo[] = [];
    if (onLongPress || swipeReplyAction || (mediaUri && onMediaPress) || documentUri) {
      actions.push({ name: 'activate' });
    }
    if (swipeReplyAction) {
      actions.push({ name: 'reply', label: t('messageActions.reply') });
    }
    if (onLongPress) {
      actions.push({ name: 'longpress', label: t('messageActions.showMessageActions') });
    }
    if (mediaUri && onMediaPress) {
      actions.push({
        name: 'openMedia',
        label: mediaType === 'video' ? t('messageActions.openVideo') : t('messageActions.openPhoto') });
    }
    if (documentUri) {
      actions.push({ name: 'openDocument', label: t('messageActions.openDocument') });
    }
    if (replyTo && onReplyPress) {
      actions.push({ name: 'showRepliedMessage', label: t('messageActions.goToRepliedMessage') });
    }
    return actions;
  }, [onLongPress, swipeReplyAction, mediaUri, mediaType, onMediaPress, documentUri, replyTo, onReplyPress, t]);

  // What a double-tap/activate announces must match what it actually does.
  const a11yActivateHint = mediaUri && onMediaPress
    ? t(mediaType === 'video' ? 'messageActions.openVideoHint' : 'messageActions.openPhotoHint')
    : documentUri
      ? t('messageActions.openDocumentHint')
      : onLongPress
        ? t('messageActions.showMessageActionsHint')
        : swipeReplyAction
          ? t('messageActions.replyHint')
          : undefined;

  const handleBubbleAccessibilityAction = React.useCallback(
    (event: AccessibilityActionEvent) => {
      switch (event.nativeEvent.actionName) {
        case 'activate':
          if (mediaUri && onMediaPress) {
            onMediaPress();
          } else if (documentUri) {
            openAttachedDocument();
          } else if (onLongPress) {
            onLongPress();
          } else {
            swipeReplyAction?.();
          }
          return;
        case 'reply':
          swipeReplyAction?.();
          return;
        case 'longpress':
          onLongPress?.();
          return;
        case 'openMedia':
          if (mediaUri) onMediaPress?.();
          return;
        case 'openDocument':
          openAttachedDocument();
          return;
        case 'showRepliedMessage':
          if (replyTo) onReplyPress?.();
          return;
        default:
          return;
      }
    },
    [mediaUri, onMediaPress, documentUri, openAttachedDocument, onLongPress, swipeReplyAction, replyTo, onReplyPress]);

  // WhatsApp 2026 style: fully-rounded 20px bubbles with asymmetric tail radius
  const meRadius = isStandalone
    ? { borderTopRightRadius: Radius.chat, borderBottomRightRadius: Radius.sm }
    : isTop
    ? { borderTopRightRadius: Radius.chat, borderBottomRightRadius: Radius.chat }
    : isBottom
    ? { borderTopRightRadius: Radius.sm, borderBottomRightRadius: Radius.sm }
    : { borderTopRightRadius: Radius.sm, borderBottomRightRadius: Radius.chat };

  const themRadius = isStandalone
    ? { borderTopLeftRadius: Radius.chat, borderBottomLeftRadius: Radius.sm }
    : isTop
    ? { borderTopLeftRadius: Radius.chat, borderBottomLeftRadius: Radius.chat }
    : isBottom
    ? { borderTopLeftRadius: Radius.sm, borderBottomLeftRadius: Radius.sm }
    : { borderTopLeftRadius: Radius.sm, borderBottomLeftRadius: Radius.chat };

  // Media radius — WhatsApp 2026: no visible frame, media IS the bubble
  const mediaRadius = isStandalone
    ? isMe
      ? { borderTopLeftRadius: Radius.chat, borderTopRightRadius: Radius.chat, borderBottomLeftRadius: Radius.chat, borderBottomRightRadius: Radius.sm }
      : { borderTopLeftRadius: Radius.chat, borderTopRightRadius: Radius.chat, borderBottomLeftRadius: Radius.sm, borderBottomRightRadius: Radius.chat }
    : { borderTopLeftRadius: Radius.chat, borderTopRightRadius: Radius.chat, borderBottomLeftRadius: Radius.chat, borderBottomRightRadius: Radius.chat };

  return (
    <Reanimated.View style={[styles.row, isMe && styles.rowRight]} entering={bubbleEntering}>
      {showAvatar && !isMe ? (
        isAgent ? (
          <View style={[styles.agentAvatar, { backgroundColor: colors.brandSubtle, borderColor: colors.borderSubtle }]}>
            <AppIcon
              name={agentAvatar ?? 'bulb-outline'}
              size={IconSize.xs}
              color={colors.brand}
              decorative
            />
          </View>
        ) : (
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(senderLabel ?? '?')[0].toUpperCase()}</Text>
          </View>
        )
      ) : (
        <View style={styles.avatarSpacer} />
      )}

      <View style={styles.bubbleColumn}>
        {senderLabel && !isMe && isFirstInCluster ? (
          <View style={styles.senderLabelRow}>
            <Text style={styles.senderName}>{senderLabel}</Text>
            {isAgent ? (
              <View style={[styles.aiChip, { backgroundColor: colors.brandSubtle, borderColor: colors.borderSubtle }]}>
                <AppIcon concept="sparkle" size={IconSize.micro} color={colors.brand} decorative />
                <Text style={[styles.aiChipText, { color: colors.brand }]}>{t('conversation.ai')}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <Pressable
          onPress={handleBubblePress}
          onLongPress={onLongPress}
          delayLongPress={350}
          accessibilityLabel={a11yLabel}
          // A "button" is only honest when activation does something: when
          // no handler exists at all the bubble is plain message content.
          accessibilityRole={bubbleActions.length ? 'button' : 'text'}
          accessibilityHint={a11yActivateHint}
          accessibilityActions={bubbleActions.length ? bubbleActions : undefined}
          onAccessibilityAction={handleBubbleAccessibilityAction}
          style={({ pressed }) => [
            styles.bubble,
            isMe ? styles.bubbleMe : isAgent ? styles.bubbleAgent : styles.bubbleThem,
            isMedia ? [styles.bubbleMedia, mediaRadius] : (isMe ? meRadius : themRadius),
            { opacity: pressed ? 0.88 : 1 },
            hasFailed && styles.bubbleFailed,
            isDraft && styles.bubbleDraft,
            !!bubbleBorder && { borderColor: bubbleBorder },
          ]}
        >
          {replyTo ? (
            <Pressable onPress={onReplyPress} style={[styles.replyBlock, { borderLeftColor: isMe ? colors.onBrandBorder : colors.border }]} accessibilityRole="button">
              <Text style={[styles.replyName, { color: metaColor }]}>
                {replyTo.senderName}
              </Text>
              <Text style={[styles.replyText, { color: metaColor }]} numberOfLines={2}>
                {replyTo.text}
              </Text>
            </Pressable>
          ) : null}

          {mediaUri ? (
            <Pressable onPress={onMediaPress} style={styles.mediaWrap} accessibilityRole="button" accessibilityLabel={mediaType === 'video' ? t('messageActions.openVideo') : t('messageActions.openPhoto')}>
              <CachedImage
                uri={mediaType === 'video' ? (posterUri ?? mediaUri) : mediaUri}
                style={[styles.mediaImage, mediaRadius]}
                contentFit="cover"
              />
              {mediaType === 'video' ? (
                <View style={styles.videoBadge}>
                  <AppIcon name="play" variant="filled" size={IconSize.sm} color={colors.textInverse} decorative />
                </View>
              ) : null}
              {isUploading ? (
                <View style={styles.uploadOverlay}>
                  <View style={styles.uploadProgressBar}>
                    <ActivityIndicator size="small" color={colors.textInverse} />
                  </View>
                  {/* Receipt copy comes from the messaging catalogue — the
                      same contract the delivery glyphs below follow. */}
                  <Text style={styles.uploadText}>{t('conversation.sending')}</Text>
                </View>
              ) : null}
            </Pressable>
          ) : null}

          {voiceDurationMs != null ? (
            <>
              <VoiceMessageBubble
                messageId={id}
                conversationId={conversationId}
                durationMs={voiceDurationMs}
                isMe={isMe}
                waveform={voiceWaveform}
                container={voiceContainer}
                codec={voiceCodec}
                moderationState={voiceModerationState}
              />
              <VoiceTranscriptionPanel
                conversationId={conversationId}
                messageId={id}
              />
            </>
          ) : null}

          {documentUri ? (
            <Pressable
              onPress={openAttachedDocument}
              style={[styles.documentRow, { borderColor: isMe ? colors.onBrandBorder : colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={documentName ? `${t('messageActions.openDocument')} ${documentName}` : t('messageActions.openDocument')}
            >
              <AppIcon name="document-outline" size={IconGrammar.standard} color={isMe ? colors.textInverse : colors.brand} decorative />
              <View style={styles.documentMeta}>
                {/* The filename is the row's title — the value a user reads
                    to decide what to open. It gets the heading ceiling and
                    a two-line wrap floor instead of one-line ellipsis: a
                    name that truncated at large text hides which document
                    this is. Short names still render on one line. */}
                <Text style={[styles.documentName, { color: bubbleText }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                  {documentName ?? 'Document'}
                </Text>
                {documentMimeType ? (
                  <Text style={[styles.documentMime, { color: metaColor }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {documentMimeType}
                  </Text>
                ) : null}
              </View>
              <AppIcon name="download" size={IconSize.sm} color={metaColor} decorative />
            </Pressable>
          ) : null}

          {text ? (
            <>
              {isDraft ? (
                <View style={styles.draftBadge}>
                  <AppIcon name="edit" size={IconSize.micro} color={colors.textMuted} decorative />
                  <Text style={[styles.draftLabel, { color: colors.textMuted }]}>{t('conversation.draft')}</Text>
                </View>
              ) : null}
              <Text style={[styles.messageText, { color: bubbleText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {searchHighlight && text
                  ? highlightSearchMatch(text, searchHighlight, bubbleText, colors.brand, isDark)
                  : text}
              </Text>

              {/* AI translation — WhatsApp/Instagram/Telegram inline pattern */}
              {isForeignLanguage && !isMe && !isDraft ? (
                <View style={styles.translationRow}>
                  {isTranslated && translatedText ? (
                    <>
                      <Text style={[styles.translatedText, { color: bubbleText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                        {translatedText}
                      </Text>
                      <View style={styles.translationMetaRow}>
                        <Text style={[styles.translationSourceLabel, { color: metaColor }]}>
                          {t('translation.translatedFrom', { language: sourceLanguageName })}
                        </Text>
                        <Text style={[styles.translationDot, { color: metaColor }]}>·</Text>
                        <Pressable
                          onPress={revert}
                          hitSlop={HitSlop.around(IconSize.sm)}
                          accessibilityRole="button"
                          accessibilityLabel={t('translation.showOriginal')}
                        >
                          <Text style={[styles.translationLink, { color: metaColor }]}>
                            {t('translation.showOriginal')}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  ) : isTranslating ? (
                    <View style={styles.translationLoadingRow}>
                      <ActivityIndicator size={10} color={metaColor} />
                      <Text style={[styles.translationLink, { color: metaColor }]}>
                        {t('translation.translating')}
                      </Text>
                    </View>
                  ) : translationError ? (
                    <Pressable
                      onPress={retry}
                      hitSlop={HitSlop.around(IconSize.sm)}
                      accessibilityRole="button"
                      accessibilityLabel={t('translation.translate')}
                    >
                      <Text style={[styles.translationLink, { color: metaColor }]}>
                        {t('translation.translationFailed')} · {t('translation.translate')}
                      </Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={translate}
                      hitSlop={HitSlop.around(IconSize.sm)}
                      accessibilityRole="button"
                      accessibilityLabel={t('translation.translate')}
                    >
                      <Text style={[styles.translationLink, { color: metaColor }]}>
                        {t('translation.translate')}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
            </>
          ) : null}

          <View style={[styles.metaRow, isMe && styles.metaRowMe]}>
            {isSaved ? (
              <View
                style={styles.savedMark}
                accessibilityLabel={t('conversation.savedInChat')}
              >
                <AppIcon name="bookmark" variant="filled" size={IconSize.micro} color={metaColor} decorative />
                <Text style={[styles.timestamp, { color: metaColor }]}>
                  {t('conversation.savedInChat')}
                </Text>
              </View>
            ) : null}
            {isEdited ? (
              <Text style={[styles.timestamp, { color: metaColor, fontStyle: 'italic' }]}>
                {t('conversation.edited')}
              </Text>
            ) : null}
            {timestamp ? <Text style={[styles.timestamp, { color: metaColor }]}>{timestamp}</Text> : null}
            {isMe && (readStatus || status) ? (
              <View style={styles.statusWrap}>
                {isHeldForReview ? (
                  // The row exists and this person can read it. Nobody else
                  // ever received it, so a checkmark would claim a delivery
                  // that never happened.
                  <>
                    <AppIcon
                      name="case"
                      size={IconSize.micro}
                      color={metaColor}
                      accessibilityLabel={t('conversation.heldForReview')}
                    />
                    <Text
                      style={[styles.readReceiptText, { color: colors.onBrandMuted }]}
                      accessibilityLabel={t('conversation.heldForReviewA11y')}
                    >
                      {t('conversation.heldForReview')}
                    </Text>
                  </>
                ) : isUploading || readStatus === 'sending' ? (
                  <AppIcon name="clock" size={IconSize.micro} color={metaColor} decorative />
                ) : hasFailed ? (
                  <>
                    <AppIcon name="alert" variant="filled" size={IconSize.micro} color={isMe ? colors.textInverse : colors.dangerText} decorative />
                    {status === 'failed' ? (
                      // The send itself failed — a terminal refusal or
                      // retries that ran out. Name the outcome beside the
                      // glyph instead of leaving it to imply a failure the
                      // reader cannot see words for. Upload-only failures
                      // keep the bare glyph: their recovery copy belongs to
                      // the media-upload contract, not this line.
                      <Text
                        style={[styles.readReceiptText, { color: colors.dangerText }]}
                        accessibilityLabel={t('conversation.couldntDeliver')}
                      >
                        {t('conversation.couldntDeliver')}
                      </Text>
                    ) : null}
                  </>
                ) : status === 'queued' ? (
                  // The device is offline: the send never left (or its
                  // reply was lost to the dropped link). There is nothing
                  // to confirm until the connection returns and the
                  // outbox drains — "waiting for connection", not
                  // "confirming delivery".
                  <AppIcon
                    name="offline"
                    size={IconSize.micro}
                    color={metaColor}
                    accessibilityLabel={t('conversation.waitingForConnection')}
                  />
                ) : status === 'reconciling' ? (
                  // The HTTP send failed but the server may have created
                  // the message — a muted sync glyph is the honest state:
                  // not "sent" (checkmark) and not a hard failure.
                  <AppIcon
                    name="sync-outline"
                    size={IconSize.micro}
                    color={metaColor}
                    accessibilityLabel={t('conversation.confirmingDelivery')}
                  />
                ) : readStatus ? (
                  <>
                    <AppIcon
                      name={isRead || readStatus === 'read' ? 'checkmark-done' : 'checkmark'}
                      size={IconSize.micro}
                      color={isRead || readStatus === 'read' ? (isMe ? colors.textInverse : colors.brand) : metaColor}
                      accessibilityLabel={
                        isRead || readStatus === 'read'
                          ? t('conversation.messageRead')
                          : readStatus === 'delivered'
                            ? t('conversation.messageDelivered')
                            : t('conversation.messageSent')
                      }
                    />
                    {isRead && isLastInCluster ? (
                      // Receipt words resolve through the messaging catalogue
                      // like every other receipt glyph on this bubble — a
                      // hardcoded "Seen" in a thirteen-language app is the
                      // one untranslated claim in the receipt grammar.
                      <Text
                        style={[styles.readReceiptText, { color: isMe ? colors.onBrandMuted : colors.brand }]}
                        accessibilityLabel={isGroup ? t('conversation.readByCount', { count: readCount }) : t('conversation.seen')}
                      >
                        {isGroup ? t('conversation.readByCount', { count: readCount }) : t('conversation.seen')}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <AppIcon concept="check" size={IconSize.xs} color={metaColor} accessibilityLabel={t('conversation.messageSent')} />
                )}
              </View>
            ) : null}
          </View>
        </Pressable>

        {hasFailed && onRetry ? (
          <Pressable onPress={onRetry} style={styles.retryBadge} accessibilityRole="button" accessibilityLabel={t('conversation.retrySending')}>
            <AppIcon name="refresh" variant="filled" size={IconSize.micro} color={colors.dangerText} decorative />
            <Text style={styles.retryText}>{t('conversation.tapToRetry')}</Text>
          </Pressable>
        ) : null}

        {isAgent && status === 'failed' && onRetryDraft ? (
          <Pressable
            onPress={onRetryDraft}
            style={({ pressed }) => [
              styles.retryBadge,
              { opacity: pressed ? 0.7 : 1 },
            ]}
            hitSlop={HitSlop.around(IconSize.micro)}
            accessibilityRole="button"
            accessibilityLabel={t('agentPicker.retryDraft')}
          >
            <AppIcon name="refresh" variant="filled" size={IconSize.micro} color={colors.dangerText} decorative />
            <Text style={styles.retryText}>{t('conversation.retryDraft')}</Text>
          </Pressable>
        ) : null}

        {isDraft && onConfirmDraft ? (
          <Pressable
            onPress={onConfirmDraft}
            style={({ pressed }) => [
              styles.draftConfirmBadge,
              { opacity: pressed ? 0.7 : 1 },
            ]}
            hitSlop={HitSlop.around(IconSize.micro)}
            accessibilityRole="button"
            accessibilityLabel={t('agentPicker.sendDraft')}
          >
            <AppIcon name="send" variant="filled" size={IconSize.micro} color={colors.brand} decorative />
            <Text style={[styles.draftConfirmText, { color: colors.brand }]}>{t('conversation.sendDraft')}</Text>
          </Pressable>
        ) : null}

        {reactions && reactions.length > 0 ? (
          <Pressable
            onPress={onReactionPress}
            // Group threads offer the who-reacted view on long-press; the
            // press itself stays the reaction picker (existing behavior,
            // unchanged in 1:1 threads where no handler is passed).
            onLongPress={onReactionDetails}
            style={[styles.reactions, isMe && styles.reactionsRight]}
            accessibilityRole="button"
            accessibilityLabel={t('conversation.messageReactions')}
            // The long-press is mirrored as a named accessibility action —
            // the same grammar the bubble's own affordances use — so a
            // screen-reader user is not the one who cannot discover it.
            accessibilityActions={
              onReactionDetails
                ? [{ name: 'showReactors', label: t('conversation.seeWhoReacted') }]
                : undefined
            }
            onAccessibilityAction={
              onReactionDetails
                ? (event: AccessibilityActionEvent) => {
                    if (event.nativeEvent.actionName === 'showReactors') {
                      onReactionDetails();
                    }
                  }
                : undefined
            }
            hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          >
            {reactions.slice(0, 3).map((r, i) => (
              <Reanimated.View key={i} entering={reactionEntering} style={[styles.reactionChip, r.reactedByMe && styles.reactionChipActive]}>
                <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                {r.count > 1 ? <Text style={styles.reactionCount}>{r.count}</Text> : null}
              </Reanimated.View>
            ))}
          </Pressable>
        ) : null}
      </View>
    </Reanimated.View>
  );
}

export const MessageBubble = React.memo(MessageBubbleBase);

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Space.sm,
    paddingHorizontal: Space.md },
  rowRight: {
    flexDirection: 'row-reverse' },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Space.xs },
  agentAvatar: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Space.xs,
    borderWidth: StyleSheet.hairlineWidth },
  avatarText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary },
  avatarSpacer: {
    width: 28 },
  bubbleColumn: {
    maxWidth: '75%',
    gap: Space.xxsXs },
  senderLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xxs,
    marginLeft: Space.xs },
  senderName: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  aiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth },
  aiChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  bubble: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.sm - 1,
    gap: Space.xxs },
  bubbleMedia: {
    padding: 0,
    overflow: 'hidden',
    backgroundColor: 'transparent' },
  bubbleMe: {
    backgroundColor: colors.brand,
    alignSelf: 'flex-end' },
  bubbleAgent: {
    alignSelf: 'flex-start' },
  bubbleThem: {
    backgroundColor: colors.surfaceAlt,
    alignSelf: 'flex-start' },
  bubbleFailed: {
    backgroundColor: colors.dangerSubtle,
    borderWidth: Stroke.standard,
    borderColor: colors.dangerBorder },
  bubbleDraft: {
    // Agent drafts sit on the incoming side: `surface` is the canonical card
    // surface — one step recessed from the `surfaceAlt` message bubble, which
    // is exactly the muted read a draft needs (replaces the old 50%-alpha
    // surfaceAlt wash; no surfaceAltSubtle token exists or is needed).
    backgroundColor: colors.surface,
    borderWidth: Stroke.standard,
    borderColor: colors.borderSubtle },
  draftBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xs },
  draftLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  draftConfirmBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
    marginLeft: Space.xs,
    paddingHorizontal: Space.sm - 1,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    backgroundColor: colors.brandSubtle,
    alignSelf: 'flex-start',
    minHeight: Control.chromeCompact },
  draftConfirmText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  replyBlock: {
    borderLeftWidth: Stroke.emphasis,
    paddingLeft: Space.sm - 1,
    marginBottom: Space.xs,
    gap: Space.xxs },
  replyName: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  replyText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  messageText: {
    fontSize: TypographyV2.bodyCopy.size,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    letterSpacing: TypographyV2.bodyCopy.letterSpacing },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Space.xs,
    marginTop: Space.xxs,
    minHeight: 14 },
  savedMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  metaRowMe: {
    opacity: 0.7 },
  timestamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.body.fontFamily },
  statusWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  readReceiptText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  documentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xsSm,
    minWidth: 180,
    marginBottom: Space.xxs },
  documentMeta: {
    flex: 1,
    gap: Space.xxs },
  documentName: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  documentMime: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  mediaWrap: {
    backgroundColor: 'transparent',
    position: 'relative' },
  mediaImage: {
    width: '100%',
    minWidth: 200,
    maxWidth: 280,
    aspectRatio: AspectRatio.portrait },
  videoBadge: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -Space.md,
    marginLeft: -Space.md,
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center' },
  uploadOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.xs },
  uploadProgressBar: {
    marginBottom: Space.xxs },
  uploadText: {
    color: colors.textInverse,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  retryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
    marginLeft: Space.xs,
    paddingHorizontal: Space.sm - 1,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    backgroundColor: colors.dangerSubtle,
    alignSelf: 'flex-start' },
  retryText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText },
  reactions: {
    flexDirection: 'row',
    gap: Space.xs,
    marginTop: Space.xxs,
    marginLeft: Space.xs },
  reactionsRight: {
    marginLeft: 0,
    marginRight: Space.xs,
    alignSelf: 'flex-end' },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    backgroundColor: colors.surface,
    borderRadius: Radius.full,
    paddingHorizontal: Space.sm - 1,
    paddingVertical: Space.xs,
    minHeight: 26 },
  reactionChipActive: {
    backgroundColor: colors.brandSubtle },
  reactionEmoji: {
    fontSize: TypographyV2.meta.size },
  reactionCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  // ── AI translation UI ────────────────────────────────────────────
  translationRow: {
    marginTop: Space.xs,
    gap: Space.xs,
  },
  translationLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  translationMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flexWrap: 'wrap',
  },
  translatedText: {
    fontSize: TypographyV2.body.size - 1,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight + 1,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontStyle: 'italic',
  },
  translationSourceLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    opacity: 0.8,
  },
  translationDot: {
    fontSize: TypographyV2.meta.size,
    opacity: 0.5,
  },
  translationLink: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textDecorationLine: 'underline',
  } });