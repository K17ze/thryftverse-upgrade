#!/usr/bin/env node
/**
 * Animated scroll usage checker.
 *
 * Validates that every source file using `useAnimatedScrollHandler` from
 * react-native-reanimated also uses a Reanimated-animated scroll container
 * (Reanimated.ScrollView, Reanimated.FlatList, Animated.ScrollView, or
 * Animated.FlatList) rather than a plain React Native ScrollView/FlatList.
 *
 * This is required because Reanimated scroll handlers only work with
 * Reanimated's animated scroll components — plain RN scroll components
 * do not emit the native scroll events that the worklet handler expects.
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve, extname } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');

const SCAN_EXTENSIONS = new Set(['.tsx', '.ts']);
const EXCLUDE_DIRS = new Set(['__tests__', 'node_modules']);

function walk(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    if (EXCLUDE_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walk(full));
    } else if (SCAN_EXTENSIONS.has(extname(full))) {
      results.push(full);
    }
  }
  return results;
}

const files = walk(SRC);
const violations = [];

for (const file of files) {
  const src = readFileSync(file, 'utf-8');

  // Skip files that don't CALL useAnimatedScrollHandler — a doc comment that
  // names the hook (e.g. ClipThumb's scrollRef contract) is not usage.
  if (!/useAnimatedScrollHandler\s*[<(]/.test(src)) continue;

  // Check for Reanimated animated scroll container usage
  const hasReanimatedScrollView =
    src.includes('Reanimated.ScrollView') ||
    src.includes('Animated.ScrollView');
  const hasReanimatedFlatList =
    src.includes('Reanimated.FlatList') ||
    src.includes('Animated.FlatList');
  const hasCreatedAnimatedComponent =
    src.includes('createAnimatedComponent(FlashList)') ||
    src.includes('createAnimatedComponent(ScrollView)') ||
    src.includes('createAnimatedComponent(FlatList)');
  // Forwarded-handler pattern: the file builds an animated scroll handler and
  // passes it to a child component (onScroll={scrollHandler}) that owns the
  // animated scroll container. This is the established HomeScreen /
  // DiscoverScene pattern — the handler is valid even though the animated
  // FlashList/ScrollView lives in the child, not this file. Only recognized
  // when the file does NOT directly render a scroll container that would
  // receive the handler (a direct scroll container must be the animated one).
  const forwardsHandlerToChild =
    (/onScroll=\{?\s*[A-Za-z_$][\w$]*\s*\}?/.test(src) ||
      // Named-prop forwarding: the handler reaches a child component via a
      // *crollHandler={…} prop (PosterComposerScreen → PosterTimelineDock,
      // ClosetScreen/CollectionDetailScreen → ClosetMediaGrid), which owns the
      // animated scroll container itself. The prop name is lowercase at these
      // call sites, so the name match must not depend on its first letter.
      /\w*scrollhandler\s*=\s*\{/i.test(src)) &&
    !/<\s*(ScrollView|FlatList|FlashList)\b[^>]*onScroll/.test(src);
  // Hook-returns-handler pattern: a custom hook creates the scroll handler
  // and returns it for the consumer to wire onto its own animated scroll
  // container (the useItemDetailDismiss → ItemDetailScreen pattern). The
  // animated-container obligation transfers to the consumer, whose own
  // file is covered by the checks above.
  const returnsHandlerFromHook =
    /\bexport\s+function\s+use[A-Z]/.test(src) &&
    /return\s*\{[\s\S]*?\b\w*[Ss]crollHandler\w*\b/.test(src);

  if (
    !hasReanimatedScrollView &&
    !hasReanimatedFlatList &&
    !hasCreatedAnimatedComponent &&
    !forwardsHandlerToChild &&
    !returnsHandlerFromHook
  ) {
    const rel = file.replace(ROOT + '\\', '').replace(ROOT + '/', '');
    violations.push(
      `${rel}: uses useAnimatedScrollHandler but has no Reanimated.ScrollView or Reanimated.FlatList`
    );
  }
}

if (violations.length > 0) {
  console.error('animated-scroll check FAILED — violations found:');
  for (const v of violations) {
    console.error(`  ${v}`);
  }
  process.exit(1);
} else {
  console.log('animated-scroll check passed — no violations');
}
