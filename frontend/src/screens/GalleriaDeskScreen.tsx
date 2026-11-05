/**
 * GalleriaDeskScreen — the member's own editorial desk (web parity:
 * /galleria/desk). Mobile was read-only for the Galleria; this is the
 * authoring surface that closes that gap.
 *
 * Two modes on one route, mirroring the web desk's single-page grammar:
 *  - list: the member's pieces (drafts + published) from
 *    `GET /galleria/editorials/mine`, newest edit first, with a status pill,
 *    the edited-at date, and Edit / Withdraw row actions.
 *  - compose: the writer — headline, standfirst, section, cover image URL,
 *    and a block editor (paragraph, subhead, checklist, credited pull
 *    quote) that maps one-to-one onto the backend's `bodyBlocks`.
 *
 * The rules are the backend's, surfaced honestly: any member can hold a
 * draft; publishing is the editorial desk's call, so a non-desk account that
 * taps Publish gets the server's 403 as written — never a smoothed-over
 * success. Guests get a sign-in gate, same as the web desk.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AspectRatio, FontFamily, Radius, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { parseApiError, ApiRequestError } from '../lib/apiClient';
import {
  createEditorial,
  deleteEditorial,
  fetchMyEditorials,
  updateEditorial,
  type GalleriaDeskPost,
  type GalleriaEditorialBlock,
} from '../services/galleriaApi';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipStickyFooter,
  FlagshipState,
} from '../components/flagship';
import { AppInput } from '../components/ui/AppInput';
import { CachedImage } from '../components/CachedImage';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { haptics } from '../utils/haptics';
import { formatLongDate } from '../utils/dateFormat';

type NavT = NativeStackNavigationProp<RootStackParamList>;

/** The limits are the API's (`createEditorialSchema`), stated once, applied
 *  where they bind. */
const LIMITS = { title: 200, dek: 600, theme: 80, heroUri: 1000, quoteCredit: 300 };

const WORDS_PER_MINUTE = 200;
const READ_MINUTES_MAX = 120;

// ---------------------------------------------------------------------------
// Draft model — a block while it is being written. A checklist holds its
// items one per line because that is how a list is typed; it becomes
// items[] on submit. A pull quote carries its source in the same shape it
// is stored in — a quote whose source cannot be named is decoration, which
// is the one thing this desk exists to avoid.
// ---------------------------------------------------------------------------
type DraftBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h2'; text: string }
  | { kind: 'list'; items: string }
  | { kind: 'quote'; text: string; credit: string };

interface DraftForm {
  title: string;
  dek: string;
  theme: string;
  heroUri: string;
  blocks: DraftBlock[];
}

const EMPTY_FORM: DraftForm = {
  title: '',
  dek: '',
  theme: '',
  heroUri: '',
  blocks: [{ kind: 'p', text: '' }],
};

function formFromPost(post: GalleriaDeskPost): DraftForm {
  return {
    title: post.title,
    dek: post.excerpt,
    theme: post.theme === 'Member post' ? '' : post.theme,
    heroUri: post.heroImageUrl,
    // Everything a story can be made of comes back into the editor. An edit
    // that quietly dropped the checklist or the pull quote it did not retype
    // would destroy part of the piece on save.
    blocks: post.blocks.length
      ? post.blocks.map((block): DraftBlock => {
          if (block.kind === 'list') return { kind: 'list', items: block.items.join('\n') };
          if (block.kind === 'quote') return { kind: 'quote', text: block.text, credit: block.credit ?? '' };
          return block.kind === 'h2'
            ? { kind: 'h2', text: block.text }
            : { kind: 'p', text: block.text };
        })
      : [{ kind: 'p', text: '' }],
  };
}

/** The one conversion used by both the arithmetic shown while writing and
 *  the story that gets submitted, so the reading time on the screen is the
 *  reading time that is stored. Empty blocks are dropped here rather than
 *  stored and tidied up somewhere else. */
function toBlocks(blocks: DraftBlock[]): GalleriaEditorialBlock[] {
  const out: GalleriaEditorialBlock[] = [];
  for (const block of blocks) {
    if (block.kind === 'p' || block.kind === 'h2') {
      const text = block.text.trim();
      if (text) out.push({ kind: block.kind, text });
    } else if (block.kind === 'list') {
      const items = block.items
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      if (items.length) out.push({ kind: 'list', items });
    } else {
      const text = block.text.trim();
      const credit = block.credit.trim();
      if (text && credit) out.push({ kind: 'quote', text, credit });
    }
  }
  return out;
}

/** A quote with words and no source is not finished yet. Saying so beats
 *  dropping it silently: a writer never told the credit matters learns it is
 *  optional. */
function unsourcedQuoteError(blocks: DraftBlock[]): string | null {
  const pending = blocks.some(
    (block) => block.kind === 'quote' && block.text.trim().length > 0 && !block.credit.trim(),
  );
  return pending
    ? 'A pull quote needs the line it came from. Name it, or make it a paragraph.'
    : null;
}

function wordCount(blocks: GalleriaEditorialBlock[]): number {
  return blocks
    .flatMap((block) => (block.kind === 'list' ? block.items : [block.text]))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

/** Identical to the backend's `readTimeMinutesFor` — the desk and the API
 *  must not compute that number differently. */
function readMinutesFor(blocks: GalleriaEditorialBlock[]): number {
  return Math.max(1, Math.min(READ_MINUTES_MAX, Math.round(wordCount(blocks) / WORDS_PER_MINUTE)));
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export default function GalleriaDeskScreen() {
  const navigation = useNavigation<NavT>();
  const { colors } = useAppTheme();
  const { show } = useToast();
  const currentUser = useStore((state) => state.currentUser);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [posts, setPosts] = useState<GalleriaDeskPost[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);

  const [composing, setComposing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<DraftForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'published' | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

  const mountedRef = React.useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(() => {
    if (!currentUser?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    fetchMyEditorials()
      .then((items) => {
        if (!mountedRef.current) return;
        setPosts(items);
        setUnauthorized(false);
      })
      .catch((err) => {
        if (!mountedRef.current) return;
        // An expired or absent session is not a load failure — it is the
        // guest gate, same as the web desk's signed-out branch.
        if (err instanceof ApiRequestError && err.status === 401) {
          setUnauthorized(true);
        } else {
          setLoadError(parseApiError(err, 'Your desk could not be loaded.').message);
        }
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });
  }, [currentUser?.id]);

  useEffect(() => {
    load();
  }, [load]);

  // ── Composer open/close ──
  const openComposer = useCallback((post?: GalleriaDeskPost) => {
    haptics.tap();
    setEditingId(post?.id ?? null);
    setForm(post ? formFromPost(post) : EMPTY_FORM);
    setComposing(true);
    setFormError(null);
    setAttempted(false);
  }, []);

  const closeComposer = useCallback(() => {
    setComposing(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setAttempted(false);
  }, []);

  const patch = useCallback(
    (next: Partial<DraftForm>) => setForm((current) => ({ ...current, ...next })),
    [],
  );

  const patchBlock = useCallback(
    (index: number, next: DraftBlock) =>
      setForm((current) => ({
        ...current,
        blocks: current.blocks.map((entry, position) => (position === index ? next : entry)),
      })),
    [],
  );

  // The same conversion the submit path uses: the words and the minutes
  // shown while writing are the words and minutes of the stored story.
  const draftBlocks = useMemo(() => toBlocks(form.blocks), [form.blocks]);
  const words = useMemo(() => wordCount(draftBlocks), [draftBlocks]);
  const readMinutes = useMemo(() => readMinutesFor(draftBlocks), [draftBlocks]);

  const counts = useMemo(() => {
    const drafts = (posts ?? []).filter((post) => post.status === 'draft').length;
    return { drafts, published: (posts ?? []).length - drafts };
  }, [posts]);

  // ── Save ──
  const save = useCallback(
    async (status: 'draft' | 'published') => {
      setAttempted(true);
      if (!form.title.trim()) {
        setFormError('A headline is required.');
        return;
      }
      // Checked before submitting, not repaired afterwards: an unattributed
      // pull quote is the one shape of sentence this desk should not print.
      const blocked = unsourcedQuoteError(form.blocks);
      if (blocked) {
        setFormError(blocked);
        return;
      }
      setFormError(null);
      const blocks = toBlocks(form.blocks);
      const base = {
        title: form.title.trim(),
        excerpt: form.dek.trim(),
        theme: form.theme.trim(),
        heroImageUrl: form.heroUri.trim(),
        blocks,
        readTimeMinutes: readMinutesFor(blocks),
        status,
      };
      setSaving(status);
      try {
        if (editingId) {
          await updateEditorial(editingId, base);
        } else {
          await createEditorial({
            ...base,
            authorName: currentUser?.displayName || currentUser?.username || '',
            authorAvatar: currentUser?.avatar || '',
          });
        }
        haptics.success();
        show(
          status === 'published'
            ? editingId
              ? 'Updated and published.'
              : 'Published to the Galleria.'
            : 'Draft saved.',
          'success',
        );
        closeComposer();
        load();
      } catch (err) {
        haptics.error();
        // A 403 from "the editorial desk publishes" is information a member
        // needs — surface the server's own words, not a softened rewrite.
        setFormError(
          parseApiError(
            err,
            status === 'published'
              ? 'Your account can save a draft; the editorial desk publishes.'
              : 'Could not save this story.',
          ).message,
        );
      } finally {
        if (mountedRef.current) setSaving(null);
      }
    },
    [form, editingId, currentUser, closeComposer, load, show],
  );

  // ── Withdraw ──
  const confirmWithdraw = useCallback(
    (post: GalleriaDeskPost) => {
      Alert.alert(
        'Withdraw this story?',
        `"${post.title || 'Untitled draft'}" will be removed from the Galleria.`,
        [
          { text: 'Keep', style: 'cancel' },
          {
            text: 'Withdraw',
            style: 'destructive',
            onPress: () => {
              setWithdrawingId(post.id);
              deleteEditorial(post.id)
                .then(() => {
                  haptics.success();
                  show('Withdrawn.', 'success');
                  load();
                })
                .catch((err) => {
                  haptics.error();
                  show(parseApiError(err, 'Could not withdraw this story.').message, 'error');
                })
                .finally(() => {
                  if (mountedRef.current) setWithdrawingId(null);
                });
            },
          },
        ],
      );
    },
    [load, show],
  );

  const handleBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('Galleria');
  }, [navigation]);

  // ── Header ──
  const header = composing ? (
    <FlagshipHeader
      title={editingId ? 'Editing' : 'New story'}
      subtitle="The desk"
      onBack={closeComposer}
      backIcon="chevron-back"
    />
  ) : (
    <FlagshipHeader
      title="The desk"
      subtitle="The Galleria"
      onBack={navigation.canGoBack() ? handleBack : undefined}
      showBackButton={navigation.canGoBack()}
    />
  );

  // ── Guest gate: members write for the Galleria; guests get the way in. ──
  if (!currentUser?.id || unauthorized) {
    return (
      <FlagshipScreen scrollEnabled={false} contentStyle={styles.stateContent} header={header}>
        <FlagshipState
          variant="empty"
          icon="newspaper-outline"
          title="Sign in to write for the Galleria"
          subtitle="Members write about the things they sell — the repair they made, the price they set and why, the piece they keep. Drafts are yours alone; the desk publishes."
          actionLabel="Sign in"
          onAction={() => navigation.navigate('AuthLanding')}
        />
      </FlagshipScreen>
    );
  }

  // ── Composer ──
  if (composing) {
    const titleError = attempted && !form.title.trim() ? 'A headline is required.' : undefined;
    return (
      <FlagshipScreen
        header={header}
        keyboardAvoiding
        contentStyle={styles.scrollContent}
        stickyFooter={
          <FlagshipStickyFooter
            layout="row"
            actions={[
              {
                label: 'Save draft',
                variant: 'secondary',
                onPress: () => void save('draft'),
                disabled: saving !== null,
                loading: saving === 'draft',
              },
              {
                label: 'Publish',
                onPress: () => void save('published'),
                disabled: saving !== null,
                loading: saving === 'published',
              },
            ]}
          />
        }
      >
        {formError ? (
          <View style={[styles.notice, { backgroundColor: colors.dangerSubtle }]} accessibilityRole="alert">
            <Text style={[styles.noticeText, { color: colors.dangerText }]}>{formError}</Text>
          </View>
        ) : null}

        <AppInput
          label="Headline"
          value={form.title}
          onChangeText={(title) => patch({ title })}
          placeholder="Two prices, one blazer"
          maxLength={LIMITS.title}
          errorText={titleError}
          helperText={titleError ? undefined : 'Name the thing the story is about — the claim, not the mood.'}
        />

        <AppInput
          label="Standfirst"
          value={form.dek}
          onChangeText={(dek) => patch({ dek })}
          placeholder="One or two sentences a reader sees before they decide to read."
          maxLength={LIMITS.dek}
          multiline
          helperText="What the contents page shows — the promise the body has to keep."
        />

        <AppInput
          label="Section (optional)"
          value={form.theme}
          onChangeText={(theme) => patch({ theme })}
          placeholder="Seller profile, The market desk, How to buy here"
          maxLength={LIMITS.theme}
          helperText="Where your piece sits. Left empty, it reads as a member post."
        />

        <AppInput
          label="Cover image URL (optional)"
          value={form.heroUri}
          onChangeText={(heroUri) => patch({ heroUri })}
          placeholder="https://…"
          maxLength={LIMITS.heroUri}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          helperText="A photo of the thing the story is about."
        />
        {form.heroUri.trim() ? (
          <CachedImage
            uri={form.heroUri.trim()}
            style={styles.coverPreview}
            contentFit="cover"
            downscaleWidth={320}
            emptyIcon="image-outline"
          />
        ) : null}

        {/* Body — the four kinds of block a real piece of writing about a
            real object actually uses: prose, a way through it, what to look
            for, and a line with its source named. */}
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Body</Text>
        {form.blocks.map((block, index) => (
          <View key={index} style={styles.blockRow}>
            <Text style={[styles.blockIndex, { color: colors.textMuted }]}>
              {String(index + 1).padStart(2, '0')}
            </Text>
            <View style={styles.blockBody}>
              {block.kind === 'quote' ? (
                <>
                  <AppInput
                    multiline
                    value={block.text}
                    onChangeText={(text) => patchBlock(index, { ...block, text })}
                    placeholder="A line worth lifting: from the listing, from a buyer, from you"
                    accessibilityLabel={`Pull quote ${index + 1}`}
                    inputStyle={styles.quoteText}
                  />
                  <AppInput
                    value={block.credit}
                    onChangeText={(credit) => patchBlock(index, { ...block, credit })}
                    placeholder="Where it came from — a listing line, a buyer's message, your own note"
                    maxLength={LIMITS.quoteCredit}
                    accessibilityLabel={`Source of pull quote ${index + 1}`}
                    helperText="The source is not optional — a line nobody can place is decoration."
                  />
                </>
              ) : block.kind === 'list' ? (
                <AppInput
                  multiline
                  value={block.items}
                  onChangeText={(items) => patchBlock(index, { ...block, items })}
                  placeholder={'The seam\nThe label\nThe lining'}
                  accessibilityLabel={`Checklist ${index + 1}`}
                  helperText="One thing per line. Each line becomes one item."
                />
              ) : (
                <AppInput
                  multiline
                  value={block.text}
                  onChangeText={(text) => patchBlock(index, { ...block, text })}
                  placeholder={
                    block.kind === 'h2'
                      ? 'A subhead a skimming reader can follow'
                      : 'Write the paragraph. Say the specific thing.'
                  }
                  maxLength={block.kind === 'h2' ? 300 : 5000}
                  accessibilityLabel={
                    block.kind === 'h2' ? `Subhead ${index + 1}` : `Paragraph ${index + 1}`
                  }
                  inputStyle={block.kind === 'h2' ? styles.subheadText : undefined}
                />
              )}
              <View style={styles.blockActions}>
                {block.kind === 'p' || block.kind === 'h2' ? (
                  <AnimatedPressable
                    onPress={() =>
                      patchBlock(
                        index,
                        block.kind === 'h2'
                          ? { kind: 'p', text: block.text }
                          : { kind: 'h2', text: block.text },
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel={
                      block.kind === 'h2' ? 'Make this a paragraph' : 'Make this a subhead'
                    }
                    scaleValue={0.97}
                  >
                    <Text style={[styles.blockActionText, { color: colors.textSecondary }]}>
                      {block.kind === 'h2' ? 'This is a subhead' : 'Make it a subhead'}
                    </Text>
                  </AnimatedPressable>
                ) : null}
                {form.blocks.length > 1 ? (
                  <AnimatedPressable
                    onPress={() =>
                      setForm((current) => ({
                        ...current,
                        blocks: current.blocks.filter((_, position) => position !== index),
                      }))
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Remove block ${index + 1}`}
                    scaleValue={0.97}
                  >
                    <Text style={[styles.blockActionText, { color: colors.dangerText }]}>Remove</Text>
                  </AnimatedPressable>
                ) : null}
              </View>
            </View>
          </View>
        ))}

        <View style={styles.addBlockRow}>
          {(
            [
              ['Add a paragraph', { kind: 'p', text: '' } as DraftBlock],
              ['Add a subhead', { kind: 'h2', text: '' } as DraftBlock],
              ['Add a checklist', { kind: 'list', items: '' } as DraftBlock],
              ['Add a pull quote', { kind: 'quote', text: '', credit: '' } as DraftBlock],
            ] as const
          ).map(([label, block]) => (
            <AnimatedPressable
              key={label}
              onPress={() => {
                haptics.tap();
                patch({ blocks: [...form.blocks, block] });
              }}
              accessibilityRole="button"
              accessibilityLabel={label}
              scaleValue={0.97}
            >
              <Text style={[styles.addBlockText, { color: colors.textSecondary }]}>{label}</Text>
            </AnimatedPressable>
          ))}
        </View>

        {/* The arithmetic, shown while writing — a derived fact about this
            text, so an empty document gets no estimate, because it has none. */}
        <Text style={[styles.wordCount, { color: colors.textMuted }]}>
          {words} {words === 1 ? 'word' : 'words'}
          {words > 0 ? ` · about ${readMinutes} ${readMinutes === 1 ? 'minute' : 'minutes'} to read` : ''}
        </Text>

        <Text style={[styles.deskNote, { color: colors.textMuted }]}>
          Any member can hold a draft. Publishing is the editorial desk's call, and it answers your
          account directly.
        </Text>
      </FlagshipScreen>
    );
  }

  // ── List states ──
  if (loading) {
    return (
      <FlagshipScreen scrollEnabled={false} contentStyle={styles.stateContent} header={header}>
        <FlagshipState variant="loading" title="Opening your desk" />
      </FlagshipScreen>
    );
  }

  if (loadError) {
    return (
      <FlagshipScreen scrollEnabled={false} contentStyle={styles.stateContent} header={header}>
        <FlagshipState
          variant="error"
          title="Your desk could not be loaded"
          subtitle={loadError}
          actionLabel="Try again"
          onAction={load}
        />
      </FlagshipScreen>
    );
  }

  const list = posts ?? [];

  return (
    <FlagshipScreen
      header={header}
      contentStyle={styles.scrollContent}
      stickyFooter={
        <FlagshipStickyFooter
          actions={[
            {
              label: 'New editorial',
              onPress: () => openComposer(),
              size: 'lg',
            },
          ]}
        />
      }
    >
      {/* Masthead — what this place is, and the count of what is in it. */}
      <Text style={[styles.masthead, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        Write for the desk
      </Text>
      <Text style={[styles.mastheadBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        A desk post is a short piece of editorial about something you actually own or sell — your own
        photographs, your own prices, your own words. Drafts are yours alone; the desk publishes.
      </Text>
      <Text style={[styles.mastheadMeta, { color: colors.textMuted }]}>
        {list.length === 0
          ? 'Nothing written yet'
          : `${counts.drafts} ${counts.drafts === 1 ? 'draft' : 'drafts'} · ${counts.published} ${
              counts.published === 1 ? 'story' : 'stories'
            } published`}
      </Text>

      {list.length === 0 ? (
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          A desk post starts from one true thing — the price you paid, the repair you made, the size
          that fits. Write that, and it is already a story.
        </Text>
      ) : (
        // Contents-page grammar: the numbered gutter and the space around
        // each entry carry the structure, not rules between every row.
        <View style={styles.list}>
          {list.map((post, index) => (
            <View key={post.id} style={styles.postRow}>
              <Text style={[styles.postIndex, { color: colors.textMuted }]}>
                {String(index + 1).padStart(2, '0')}
              </Text>
              <View style={styles.postBody}>
                <View style={styles.postMetaRow}>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor:
                          post.status === 'published' ? colors.successSubtle : colors.surfaceAlt,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        { color: post.status === 'published' ? colors.successText : colors.textSecondary },
                      ]}
                    >
                      {post.status === 'published' ? 'Published' : 'Draft'}
                    </Text>
                  </View>
                  <Text style={[styles.postMeta, { color: colors.textMuted }]} numberOfLines={1}>
                    {post.theme || 'Member post'}
                    {post.updatedAt ? ` · edited ${formatLongDate(post.updatedAt)}` : ''}
                  </Text>
                </View>
                <AnimatedPressable
                  onPress={() => openComposer(post)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${post.title || 'untitled draft'}`}
                  scaleValue={0.98}
                >
                  <Text
                    style={[styles.postTitle, { color: colors.textPrimary }]}
                    numberOfLines={2}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
                  >
                    {post.title || 'Untitled draft'}
                  </Text>
                  {post.excerpt ? (
                    <Text style={[styles.postDek, { color: colors.textSecondary }]} numberOfLines={2}>
                      {post.excerpt}
                    </Text>
                  ) : null}
                </AnimatedPressable>
                <View style={styles.postActions}>
                  <AnimatedPressable
                    onPress={() => openComposer(post)}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${post.title || 'untitled draft'}`}
                    scaleValue={0.97}
                    style={styles.postAction}
                  >
                    <Text style={[styles.postActionText, { color: colors.textSecondary }]}>Edit</Text>
                  </AnimatedPressable>
                  {post.status === 'published' ? (
                    <AnimatedPressable
                      onPress={() => navigation.navigate('GalleriaEditorial', { editorialId: post.id })}
                      accessibilityRole="button"
                      accessibilityLabel={`Read ${post.title}`}
                      scaleValue={0.97}
                      style={styles.postAction}
                    >
                      <Text style={[styles.postActionText, { color: colors.textSecondary }]}>Read</Text>
                    </AnimatedPressable>
                  ) : null}
                  <AnimatedPressable
                    onPress={() => confirmWithdraw(post)}
                    disabled={withdrawingId === post.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Withdraw ${post.title || 'untitled draft'}`}
                    scaleValue={0.97}
                    style={styles.postAction}
                  >
                    <Text style={[styles.postActionText, { color: colors.dangerText }]}>
                      {withdrawingId === post.id ? 'Withdrawing…' : 'Withdraw'}
                    </Text>
                  </AnimatedPressable>
                </View>
              </View>
              {post.heroImageUrl ? (
                <CachedImage
                  uri={post.heroImageUrl}
                  style={styles.postThumb}
                  contentFit="cover"
                  downscaleWidth={72}
                  emptyIcon="image-outline"
                />
              ) : null}
            </View>
          ))}
        </View>
      )}

      {/* The hub keeps its own contents — the desk manages, the hub reads. */}
      <AnimatedPressable
        onPress={() => navigation.navigate('Galleria')}
        accessibilityRole="button"
        accessibilityLabel="Back to the Galleria"
        scaleValue={0.97}
        style={styles.backLink}
      >
        <View style={styles.backLinkRow}>
          <AppIcon name="chevron-back" size="xs" color="textMuted" decorative />
          <Text style={[styles.postActionText, { color: colors.textMuted }]}>Back to the Galleria</Text>
        </View>
      </AnimatedPressable>
    </FlagshipScreen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    stateContent: {
      flex: 1,
      justifyContent: 'center',
    },
    scrollContent: {
      paddingTop: Space.sm,
    },
    notice: {
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      marginBottom: Space.md,
    },
    noticeText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
    },
    fieldLabel: {
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      marginTop: Space.md,
      marginBottom: Space.sm,
    },
    coverPreview: {
      width: '100%',
      aspectRatio: AspectRatio.wide,
      borderRadius: Radius.md,
      marginTop: -Space.sm,
      marginBottom: Space.md,
      backgroundColor: colors.surfaceAlt,
    },
    blockRow: {
      flexDirection: 'row',
      gap: Space.sm,
      marginBottom: Space.md,
    },
    blockIndex: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.md,
      fontVariant: ['tabular-nums'],
      width: 22,
    },
    blockBody: {
      flex: 1,
      minWidth: 0,
    },
    quoteText: {
      fontStyle: 'italic',
    },
    subheadText: {
      fontFamily: FontFamily.semibold,
    },
    blockActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.md,
      marginTop: -Space.xs,
      marginBottom: Space.xs,
    },
    blockActionText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      paddingVertical: Space.xs,
    },
    addBlockRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.md,
      marginTop: Space.xs,
      marginBottom: Space.lg,
    },
    addBlockText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      paddingVertical: Space.xs,
    },
    wordCount: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      fontVariant: ['tabular-nums'],
    },
    deskNote: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight + 2,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.md,
    },
    masthead: {
      fontSize: TypographyV2.editorialDisplay.size,
      lineHeight: TypographyV2.editorialDisplay.lineHeight,
      fontFamily: TypographyV2.editorialDisplay.fontFamily,
      letterSpacing: TypographyV2.editorialDisplay.letterSpacing,
      marginTop: Space.sm,
    },
    mastheadBody: {
      fontSize: TypographyV2.body.size + 1,
      lineHeight: TypographyV2.body.lineHeight + 6,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.md,
    },
    mastheadMeta: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.md,
      fontVariant: ['tabular-nums'],
    },
    emptyBody: {
      fontSize: TypographyV2.body.size + 1,
      lineHeight: TypographyV2.body.lineHeight + 6,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.lg,
    },
    list: {
      marginTop: Space.lg,
    },
    postRow: {
      flexDirection: 'row',
      gap: Space.smPlus,
      paddingVertical: Space.md,
    },
    postIndex: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.meta.lineHeight,
      fontVariant: ['tabular-nums'],
      width: 22,
      marginTop: Space.xxs,
    },
    postBody: {
      flex: 1,
      minWidth: 0,
    },
    postMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
    },
    statusPill: {
      borderRadius: Radius.sm,
      paddingHorizontal: Space.xsSm,
      paddingVertical: Space.xxs,
    },
    statusPillText: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.meta.lineHeight,
    },
    postMeta: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
    },
    postTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.semibold,
      marginTop: Space.xs,
    },
    postDek: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight + 3,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.xs,
    },
    postActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.md,
      marginTop: Space.sm,
    },
    postAction: {
      paddingVertical: Space.xxs,
    },
    postActionText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
    },
    postThumb: {
      width: 56,
      height: 56,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
    },
    backLink: {
      marginTop: Space.xl,
      paddingVertical: Space.sm,
    },
    backLinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
    },
  });
