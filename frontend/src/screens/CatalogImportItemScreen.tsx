/**
 * CatalogImportItemScreen — the focused item editor for the Concierge
 * Catalogue Importer (blueprint §5.4).
 *
 * The dominant objects are the listing media and the field diff — not metric
 * cards or decorative chrome. Composition is flat: a title, a horizontal
 * media rail, a hairline-separated field diff list, a two-state seller
 * decision, and — only when present — a compact blocking-issues list with a
 * pinned issue navigator at the bottom. One radius grammar, one stroke
 * grammar, one press feedback, full state coverage.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import {
  Space,
  Radius,
  FontFamily,
  Stroke,
  Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { ImportedFieldDiff } from '../components/catalogImport/ImportedFieldDiff';
import { ImportIssueNavigator } from '../components/catalogImport/ImportIssueNavigator';
import { ExtractionCandidateRow } from '../components/catalogImport/ExtractionCandidateRow';
import { ExtractionStatusBanner } from '../components/catalogImport/ExtractionStatusBanner';
import {
  fetchImportItem,
  patchImportItem,
  CatalogImportError,
  type ImportItemDTO,
  type ImportMediaDTO,
  type BlockingIssue,
  type SellerDecision,
  type FieldCandidateDTO } from '../services/catalogImportApi';
import { useExtractionCandidates } from '../hooks/useExtractionCandidates';
import type { CatalogImportStackParamList } from '../navigation/types';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { useTaxonomy } from '../context/TaxonomyContext';
import { sizesForCategoryRoute } from '../contracts/taxonomy';
// The taxonomy id grammar (id → display name) — the same pure resolvers the
// sell draft uses, so a stored node id never renders raw on this surface.
import { resolveTaxonomyName } from '../hooks/sell/listingDraftModel';

type Nav = NativeStackNavigationProp<CatalogImportStackParamList, 'CatalogImportItem'>;
type ItemRoute = RouteProp<CatalogImportStackParamList, 'CatalogImportItem'>;

// ── Material fields shown in the diff list, in reading order ─────────────────
// Each entry maps a human-readable label to the normalisedFields key used by
// the backend patch endpoint (`fields: Record<string, unknown>`).
interface FieldSpec {
  key: string;
  label: string;
}

const FIELD_SPECS: readonly FieldSpec[] = [
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'price_gbp', label: 'Price' },
  { key: 'currency', label: 'Currency' },
  { key: 'category', label: 'Category' },
  { key: 'brand', label: 'Brand' },
  { key: 'size', label: 'Size' },
  { key: 'condition', label: 'Condition' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'sku', label: 'SKU' },
];

/**
 * Fields whose values live in the taxonomy vocabulary (wave 81). Editing one
 * opens the taxonomy picker instead of the free-text modal — the same
 * grammar the composer and Bulk List use — while the write still carries the
 * canonical form the write path expects (node id for category, canonical
 * display name for brand/size/condition). Brand and size are the vocabulary's
 * OPEN fields (the write path accepts off-taxonomy values), so their pickers
 * keep the free-text escape row; category and condition are closed
 * vocabularies and offer vocabulary only.
 */
const TAXONOMY_FIELD_KEYS: ReadonlySet<string> = new Set([
  'category',
  'brand',
  'size',
  'condition',
]);

const THUMB_SIZE = 100;
const WARNING_GLYPH_SIZE = 14;

type Confidence = 'high' | 'medium' | 'low';

interface NormalisedField {
  value: unknown;
  sourceKind?: string;
  sourceValue?: unknown;
  confidence?: Confidence;
  mappingVersion?: number;
  reasonCode?: string;
}

function stringify(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.length > 0 ? value : null;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    const json = JSON.stringify(value);
    return json && json !== 'null' ? json : null;
  } catch {
    return null;
  }
}

function normaliseConfidence(raw: unknown): Confidence {
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw;
  // Numeric confidence 0–1 → band. Conservative thresholds.
  if (typeof raw === 'number') {
    if (raw >= 0.85) return 'high';
    if (raw >= 0.5) return 'medium';
    return 'low';
  }
  return 'medium';
}

export default function CatalogImportItemScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<ItemRoute>();
  const { itemId } = route.params;
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [item, setItem] = useState<ImportItemDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patching, setPatching] = useState(false);
  const [issueIndex, setIssueIndex] = useState(0);

  // Inline edit modal state. When fromExtraction is set, the edit modal
  // was opened from an extraction candidate — saving routes through the
  // extraction decision path ('edited'), not the normal patch endpoint.
  const [editing, setEditing] = useState<{
    fieldKey: string;
    label: string;
    current: string;
    fromExtraction?: { candidateId: string };
  } | null>(null);
  const [draftValue, setDraftValue] = useState('');

  // Extraction intelligence — advisory candidates from the item's photo.
  // Not auto-triggered; the seller explicitly requests extraction.
  const extraction = useExtractionCandidates(item?.id ?? null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchImportItem(itemId);
      if (!isMountedRef.current) return;
      setItem(data);
      setIssueIndex(0);
    } catch (cause) {
      if (!isMountedRef.current) return;
      const message =
        cause instanceof CatalogImportError ? cause.message : 'Couldn’t load item.';
      setError(message);
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    void load();
  }, [load]);

  // ── Derived state ──────────────────────────────────────────────────────────
  const verifiedMedia = useMemo<ImportMediaDTO[]>(() => {
    if (!item?.media) return [];
    return item.media
      .filter((m) => m.fetchStatus === 'verified' && m.previewUrl)
      .sort((a, b) => a.position - b.position);
  }, [item]);

  const fields = useMemo<Record<string, NormalisedField>>(() => {
    const raw = item?.normalisedFields;
    if (!raw || typeof raw !== 'object') return {};
    return raw as Record<string, NormalisedField>;
  }, [item]);

  const titleText = useMemo(() => {
    const titleField = fields['title'];
    return stringify(titleField?.value) ?? 'Untitled item';
  }, [fields]);

  const blockingIssues = useMemo<BlockingIssue[]>(() => {
    if (!item?.blockingIssues) return [];
    return item.blockingIssues;
  }, [item]);

  const sellerDecision = useMemo<SellerDecision>(
    () => item?.sellerDecision ?? 'undecided',
    [item]
  );

  // ── Handlers ───────────────────────────────────────────────────────────────
  const applyPatch = useCallback(
    async (patch: { fields: Record<string, unknown>; sellerDecision?: 'selected' | 'excluded' }) => {
      if (!item) return;
      setPatching(true);
      try {
        const updated = await patchImportItem(item.id, item.fieldRevision, patch);
        if (!isMountedRef.current) return;
        setItem(updated);
      } catch (cause) {
        if (!isMountedRef.current) return;
        // Stale revision or network failure — reload to resync and surface a
        // minimal inline error rather than silently swallowing it.
        const message =
          cause instanceof CatalogImportError ? cause.message : 'Couldn’t save the change.';
        setError(message);
        void load();
      } finally {
        if (isMountedRef.current) setPatching(false);
      }
    },
    [item, load]
  );

  // ── Taxonomy vocabulary (wave 81) — the pickers for the taxonomy-typed
  // field edits, and the id→name resolution the diff rows render through. ──
  const { categories, brands, sizes, conditions } = useTaxonomy();

  // Category picker options: every node — roots by name, leaves
  // parent-prefixed ('Women · Clothing') so duplicate leaf names ('Clothing'
  // sits under four roots) stay unambiguous in one flat list. The map is the
  // write grammar: a pick writes the node id, the canonical category form the
  // importer emits and the listing write path converges on.
  const categoryPicker = useMemo(() => {
    const options: string[] = [];
    const labelToId = new Map<string, string>();
    for (const node of categories) {
      const parent = node.parentId
        ? categories.find((n) => n.id === node.parentId)
        : undefined;
      const label = parent ? `${parent.name} · ${node.name}` : node.name;
      if (labelToId.has(label)) continue;
      labelToId.set(label, node.id);
      options.push(label);
    }
    return { options, labelToId };
  }, [categories]);

  /**
   * The picker spec for the field being edited — null when the field is
   * free-text (title/description/price/…) and the text modal owns it.
   */
  const taxonomyPicker = useMemo(() => {
    if (!editing || !TAXONOMY_FIELD_KEYS.has(editing.fieldKey)) return null;
    const current = editing.current;
    const customBrandOrSize = (query: string) => `Use "${query}"`;
    switch (editing.fieldKey) {
      case 'category': {
        // Highlight the current value: node id → its label; a legacy display
        // name → the first node carrying that name; anything else stays raw
        // (no highlight — honest, the value is off-vocabulary).
        const node =
          categories.find((n) => n.id === current) ??
          categories.find((n) => n.name === current);
        const parent = node?.parentId
          ? categories.find((n) => n.id === node.parentId)
          : undefined;
        const selectedValue = node
          ? parent
            ? `${parent.name} · ${node.name}`
            : node.name
          : current;
        return {
          options: categoryPicker.options,
          selectedValue,
          searchable: true,
          customEntryLabel: undefined,
          onPick: (label: string) => categoryPicker.labelToId.get(label) ?? label,
        };
      }
      case 'brand':
        return {
          options: brands.map((n) => n.name),
          selectedValue: current,
          searchable: true,
          customEntryLabel: customBrandOrSize,
          onPick: (value: string) => value,
        };
      case 'size': {
        // Routed by the item's current category — the same family routing the
        // composer uses; an item without a resolvable category keeps the full
        // list (honest: the family can't be resolved yet).
        const categoryValue = stringify(fields.category?.value);
        return {
          options: sizesForCategoryRoute(
            sizes,
            categories,
            categoryValue || undefined,
          ).map((n) => n.name),
          selectedValue: current,
          searchable: false,
          customEntryLabel: customBrandOrSize,
          onPick: (value: string) => value,
        };
      }
      case 'condition':
        return {
          options: conditions.map((n) => n.name),
          selectedValue: current,
          searchable: false,
          customEntryLabel: undefined,
          onPick: (value: string) => value,
        };
      default:
        return null;
    }
  }, [editing, fields, categories, brands, sizes, conditions, categoryPicker]);

  // ── Taxonomy picker save ─────────────────────────────────────────────────
  // Mirrors handleSaveEdit's write grammar: an unchanged pick just closes;
  // an extraction-opened edit routes through the decision path as 'edited'
  // (provenance chain + revision bump); a normal edit patches the field with
  // the canonical value the picker offered (or the typed custom value).
  const handleTaxonomyPick = useCallback(
    (value: string) => {
      if (!editing || !taxonomyPicker) return;
      const { fieldKey, current, fromExtraction } = editing;
      const next = taxonomyPicker.onPick(value);
      setEditing(null);
      if (!next || next === current) return;
      if (fromExtraction && item) {
        void extraction
          .decide(fieldKey, 'edited', item.fieldRevision, next, fromExtraction.candidateId)
          .then(() => {
            if (isMountedRef.current) void load();
          });
      } else {
        void applyPatch({ fields: { [fieldKey]: next } });
      }
    },
    [editing, taxonomyPicker, item, extraction, load, applyPatch],
  );

  const handleStartEdit = useCallback(
    (fieldKey: string, label: string) => {
      const field = fields[fieldKey];
      const current = stringify(field?.value) ?? '';
      setEditing({ fieldKey, label, current });
      setDraftValue(current);
    },
    [fields]
  );

  const handleCancelEdit = useCallback(() => {
    setEditing(null);
    setDraftValue('');
  }, []);

  const handleSaveEdit = useCallback(() => {
    if (!editing) return;
    const { fieldKey, current, fromExtraction } = editing;
    const next = draftValue.trim();
    if (next === current) {
      handleCancelEdit();
      return;
    }
    if (fromExtraction && item) {
      // The edit modal was opened from an extraction candidate. Route the
      // save through the extraction decision path as 'edited' so the
      // decision is recorded against the candidate with provenance.
      void extraction
        .decide(fieldKey, 'edited', item.fieldRevision, next, fromExtraction.candidateId)
        .then(() => {
          // Reload the item to get the fresh field_revision — the
          // extraction decision bumped it. Without this, the next
          // decision would send a stale revision and fail with 409.
          if (isMountedRef.current) void load();
        });
    } else {
      const fieldsPatch: Record<string, unknown> = { [fieldKey]: next };
      void applyPatch({ fields: fieldsPatch });
    }
    handleCancelEdit();
  }, [editing, draftValue, applyPatch, handleCancelEdit, item, extraction, load]);

  // ── Extraction decision handlers ───────────────────────────────────────
  const handleExtractionDecide = useCallback(
    (fieldName: string, decision: 'accepted' | 'rejected' | 'edited', candidateId: string, value: unknown) => {
      if (!item) return;
      void extraction
        .decide(fieldName, decision, item.fieldRevision, value, candidateId)
        .then(() => {
          // Reload the item to get the fresh field_revision after an
          // accepted/edited decision (which bumps the revision).
          if (isMountedRef.current) void load();
        });
    },
    [item, extraction, load],
  );

  const handleExtractionEdit = useCallback(
    (fieldName: string, label: string, candidateId: string, currentValue: string) => {
      // Open the edit modal pre-filled with the candidate value. The
      // fromExtraction flag routes the save through the extraction decision
      // path as 'edited', preserving the provenance chain.
      setEditing({ fieldKey: fieldName, label, current: currentValue, fromExtraction: { candidateId } });
      setDraftValue(currentValue);
    },
    [],
  );

  const handleExtractionTrigger = useCallback(() => {
    void extraction.triggerExtraction();
  }, [extraction]);

  const handleShowEvidence = useCallback((_candidate: FieldCandidateDTO) => {
    // Evidence sheet opens on demand — not implemented in this pass.
    // The candidate row shows an info icon when evidence exists; tapping it
    // would open a bottom sheet with OCR regions, barcode rects, etc.
  }, []);

  const handleInclude = useCallback(() => {
    if (sellerDecision === 'selected') return;
    void applyPatch({ fields: {}, sellerDecision: 'selected' });
  }, [sellerDecision, applyPatch]);

  const handleExclude = useCallback(() => {
    if (sellerDecision === 'excluded') return;
    void applyPatch({ fields: {}, sellerDecision: 'excluded' });
  }, [sellerDecision, applyPatch]);

  const handlePreviousIssue = useCallback(() => {
    setIssueIndex((i) => Math.max(0, i - 1));
  }, []);

  const handleNextIssue = useCallback(() => {
    setIssueIndex((i) => Math.min(blockingIssues.length - 1, i + 1));
  }, [blockingIssues.length]);

  const handleBack = useCallback(() => navigation.goBack(), [navigation]);
  const handleRetry = useCallback(() => {
    setLoading(true);
    void load();
  }, [load]);

  // ── Loading ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <View style={[styles.topBar, { paddingTop: insets.top }]}>
          <BackButton colors={colors} onPress={handleBack} />
        </View>
        <View style={styles.stateWrap}>
          <ActivityIndicator size="small" color={colors.brand} />
          <Text style={styles.stateText}>Loading item…</Text>
        </View>
      </View>
    );
  }

  // ── Error ──────────────────────────────────────────────────────────────────
  if (error || !item) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <View style={[styles.topBar, { paddingTop: insets.top }]}>
          <BackButton colors={colors} onPress={handleBack} />
        </View>
        <View style={styles.stateWrap}>
          <Text style={styles.stateTitle}>Couldn’t load item</Text>
          <AnimatedPressable
            style={styles.retryHit}
            onPress={handleRetry}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.retryText}>Try again</Text>
          </AnimatedPressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { paddingTop: insets.top }]}>
        <BackButton colors={colors} onPress={handleBack} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom:
              insets.bottom +
              (blockingIssues.length > 0 ? Space.lg + 72 : Space.lg) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Title — the screen identity, no duplicate heading ── */}
        <Text style={styles.title} numberOfLines={2}>
          {titleText}
        </Text>

        {/* ── Media rail — the dominant visual object ── */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.mediaRail}
        >
          {verifiedMedia.length > 0 ? (
            verifiedMedia.map((media) => (
              <ExpoImage
                key={media.id}
                source={{ uri: media.previewUrl as string }}
                style={styles.thumb}
                contentFit="cover"
                transition={Motion.duration.fast}
                recyclingKey={media.id}
                cachePolicy="memory-disk"
              />
            ))
          ) : (
            <View style={styles.mediaPlaceholder}>
              <AppIcon concept="image" size={Control.icon} color="textMuted" accessible={false} />
            </View>
          )}
        </ScrollView>

        {/* ── Extraction status — honest state, not auto-triggered ── */}
        <ExtractionStatusBanner
          run={extraction.run}
          loading={extraction.loading}
          triggering={extraction.triggering}
          isRunning={extraction.isRunning}
          onTrigger={handleExtractionTrigger}
        />

        {/* ── Extraction error — compact inline, no toast ── */}
        {extraction.error ? (
          <View style={styles.extractionErrorRow}>
            <AppIcon name="alert-circle" size={IconSize.xs} color="warningText" accessible={false} />
            <Text style={styles.extractionErrorText} numberOfLines={2}>
              {extraction.error}
            </Text>
          </View>
        ) : null}

        {/* ── Seller decision — two-state, no decorative chrome ── */}
        <View style={styles.decisionRow}>
          <DecisionButton
            label="Include"
            selected={sellerDecision === 'selected'}
            onPress={handleInclude}
            disabled={patching}
            colors={colors}
            styles={styles}
          />
          <DecisionButton
            label="Exclude"
            selected={sellerDecision === 'excluded'}
            onPress={handleExclude}
            disabled={patching}
            colors={colors}
            styles={styles}
          />
        </View>

        {/* ── Blocking issues — compact list, glyph + text only ── */}
        {blockingIssues.length > 0 ? (
          <View style={styles.issuesBlock}>
            {blockingIssues.map((issue, i) => (
              <View
                key={`${issue.code}-${i}`}
                style={i > 0 ? styles.issueSeparator : undefined}
              >
                <View style={styles.issueRow}>
                  <AppIcon name="alert-circle" size={WARNING_GLYPH_SIZE} color="warningText" style={styles.issueGlyph} accessible={false} />
                  <View style={styles.issueText}>
                    <Text style={styles.issueMessage}>{issue.message}</Text>
                    {issue.recoveryHint ? (
                      <Text style={styles.issueHint} numberOfLines={2}>
                        {issue.recoveryHint}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {/* ── Field diffs — the material content, hairline-separated ── */}
        <View style={styles.diffList}>
          {FIELD_SPECS.map((spec) => {
            const field = fields[spec.key];
            const imported = stringify(field?.sourceValue);
            const rawResolved = stringify(field?.value);
            // Wave 80 left the category row rendering the raw canonical node
            // id ('women-clothing'). Resolve it to the display name through
            // the taxonomy contract so the row reads as the seller's
            // category; brand/size canonical forms are already display names,
            // and the imported side stays the source truth verbatim.
            const resolved =
              spec.key === 'category' && rawResolved
                ? resolveTaxonomyName(rawResolved, categories)
                : rawResolved;
            const hasFieldData = imported !== null || resolved !== null;
            // Extraction candidate for this field (top-ranked, non-abstained).
            const candidate = extraction.topCandidateFor(spec.key);

            // Skip fields with no data AND no candidate — they add noise.
            if (!hasFieldData && !candidate) return null;
            return (
              <React.Fragment key={spec.key}>
                {hasFieldData ? (
                  <ImportedFieldDiff
                    fieldName={spec.key}
                    label={spec.label}
                    importedValue={imported}
                    resolvedValue={resolved}
                    confidence={normaliseConfidence(field?.confidence)}
                    onEdit={() => handleStartEdit(spec.key, spec.label)}
                  />
                ) : null}
                {candidate ? (
                  <ExtractionCandidateRow
                    candidate={candidate}
                    fieldName={spec.key}
                    label={spec.label}
                    deciding={extraction.deciding}
                    onDecide={handleExtractionDecide}
                    onEdit={handleExtractionEdit}
                    onShowEvidence={handleShowEvidence}
                  />
                ) : null}
              </React.Fragment>
            );
          })}
        </View>
      </ScrollView>

      {/* ── Issue navigator — pinned, only when issues exist ── */}
      {blockingIssues.length > 0 ? (
        <View style={styles.navigatorWrap}>
          <ImportIssueNavigator
            issues={blockingIssues}
            currentIndex={Math.min(issueIndex, blockingIssues.length - 1)}
            total={blockingIssues.length}
            onPrevious={handlePreviousIssue}
            onNext={handleNextIssue}
          />
        </View>
      ) : null}

      {/* ── Inline edit modal — minimal, single field. Taxonomy-typed
          fields (category/brand/size/condition) never reach it: they open
          the taxonomy picker below instead (wave 81). ── */}
      <Modal
        visible={editing !== null && taxonomyPicker === null}
        transparent
        animationType="fade"
        onRequestClose={handleCancelEdit}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={styles.modalTitle}>
              {editing?.label ?? 'Edit field'}
            </Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.input, color: colors.inputText, borderColor: colors.border }]}
              value={draftValue}
              onChangeText={setDraftValue}
              autoFocus
              multiline
              maxLength={2000}
              placeholder={editing?.current || 'Enter a value'}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={`${editing?.label ?? 'Field'} value`}
            />
            <View style={styles.modalActions}>
              <AnimatedPressable
                style={styles.modalActionHit}
                onPress={handleCancelEdit}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel="Cancel edit"
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </AnimatedPressable>
              <AnimatedPressable
                style={styles.modalActionHit}
                onPress={handleSaveEdit}
                disabled={patching}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel="Save field"
              >
                <Text style={styles.modalSaveText}>
                  {patching ? 'Saving…' : 'Save'}
                </Text>
              </AnimatedPressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── Taxonomy picker — category/brand/size/condition edits (wave 81).
          The same BottomSheetPicker grammar the composer and Bulk List use;
          a pick writes the canonical form (node id for category, canonical
          display name otherwise) through the same patch/decision paths the
          text modal wrote through. ── */}
      <BottomSheetPicker
        visible={editing !== null && taxonomyPicker !== null}
        onClose={() => setEditing(null)}
        title={editing?.label ?? ''}
        options={taxonomyPicker?.options ?? []}
        selectedValue={taxonomyPicker?.selectedValue}
        searchable={taxonomyPicker?.searchable}
        customEntryLabel={taxonomyPicker?.customEntryLabel}
        onSelect={handleTaxonomyPick}
      />
    </View>
  );
}

// ── Back button — transparent 44pt hit, 22pt glyph, no chrome ────────────────
function BackButton({
  colors,
  onPress }: {
  colors: ThemeColors;
  onPress: () => void;
}) {
  return (
    <AnimatedPressable
      onPress={onPress}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={stylesShared.backHit}
    >
      <AppIcon concept="back" size={Control.icon} color="textPrimary" accessible={false} />
    </AnimatedPressable>
  );
}

// ── Seller decision button — pill, two-state, 44pt hit ───────────────────────
function DecisionButton({
  label,
  selected,
  onPress,
  disabled,
  colors,
  styles }: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <AnimatedPressable
      style={[
        styles.decisionButton,
        selected
          ? { backgroundColor: colors.brandSubtle }
          : { backgroundColor: 'transparent' },
      ]}
      onPress={onPress}
      disabled={disabled}
      hapticFeedback="selection"
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={`${label} item`}
    >
      <Text
        style={[
          styles.decisionLabel,
          { color: selected ? colors.brand : colors.textMuted },
        ]}
      >
        {label}
      </Text>
    </AnimatedPressable>
  );
}

// Shared static styles referenced by subcomponents before the themed factory
// is available. Kept minimal — only the back hit target.
const stylesShared = StyleSheet.create({
  backHit: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' } });

// ── Styles ───────────────────────────────────────────────────────────────────
const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: {
      flex: 1 },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.xs,
      minHeight: Control.row },
    scroll: {
      flex: 1 },
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      flexGrow: 1 },
    stateWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.smMd },
    stateText: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary },
    stateTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary },
    retryHit: {
      minHeight: Control.row,
      paddingHorizontal: Space.lg,
      alignItems: 'center',
      justifyContent: 'center' },
    retryText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.brand },
    title: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary },
    mediaRail: {
      paddingVertical: Space.md,
      gap: Space.sm },
    extractionErrorRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs },
    extractionErrorText: {
      flex: 1,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.warningText },
    thumb: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: Radius.md },
    mediaPlaceholder: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center' },
    decisionRow: {
      flexDirection: 'row',
      gap: Space.sm,
      paddingVertical: Space.sm },
    decisionButton: {
      minHeight: Control.row,
      borderRadius: Radius.full,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.smMd,
      alignItems: 'center',
      justifyContent: 'center' },
    decisionLabel: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.label.size,
      lineHeight: TypographyV2.label.lineHeight,
      letterSpacing: TypographyV2.label.letterSpacing,
      textTransform: 'uppercase' },
    issuesBlock: {
      marginTop: Space.sm,
      marginBottom: Space.sm },
    issueSeparator: {
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.borderSubtle,
      marginTop: Space.sm,
      paddingTop: Space.sm },
    issueRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.xs },
    issueGlyph: {
      flexShrink: 0,
      marginTop: Space.xxs },
    issueText: {
      flex: 1,
      gap: Space.xxs },
    issueMessage: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textPrimary },
    issueHint: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted },
    diffList: {
      marginTop: Space.sm,
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.border },
    navigatorWrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0 },
    // ── Modal ──
    modalOverlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.lg },
    modalCard: {
      width: '100%',
      borderRadius: Radius.lg,
      padding: Space.md,
      gap: Space.md },
    modalTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary },
    modalInput: {
      borderWidth: Stroke.standard,
      borderRadius: Radius.md,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      minHeight: 96,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      textAlignVertical: 'top' },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: Space.xs },
    modalActionHit: {
      minHeight: Control.row,
      paddingHorizontal: Space.md,
      alignItems: 'center',
      justifyContent: 'center' },
    modalCancelText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textMuted },
    modalSaveText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.brand } });
