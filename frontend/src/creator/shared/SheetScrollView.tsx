/**
 * SheetScrollView — the scroll container a sheet's content should use.
 *
 * Why this exists: SheetContainer's swipe-to-dismiss pan is attached to the whole
 * surface, so without arbitration it wins every downward drag inside the content
 * and the sheet closes when the user meant to scroll. The fix is not a bigger
 * threshold — it is a *native* gesture the dismiss pan must fail against
 * (`requireExternalGestureToFail`), and that gesture has to wrap the scrollable
 * itself. Only the content owner can wrap its own ScrollView, so the sheet
 * provides its gesture through context and this component consumes it.
 *
 * The same pattern already ships in `components/BottomSheet.tsx:217-225,310-323`;
 * this is that pattern for the Creator's ~28 `SheetContainer` call sites.
 *
 * It also gives the sheet keyboard handling for free: the content is a
 * `KeyboardAwareScrollView` from `platform/keyboard/KeyboardProvider`, so text
 * inputs inside a sheet are scrolled above the keyboard instead of being covered.
 *
 * Outside a sheet (no provider) it degrades to a plain scroll view, so it is safe
 * to use in any surface.
 */
import React, { createContext, useContext } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewProps,
} from '../../platform/keyboard/KeyboardProvider';

/** The sheet's dismiss-arbitration gesture, or null outside a sheet. */
export const SheetGestureContext = createContext<ReturnType<typeof Gesture.Native> | null>(null);

export function useSheetScrollGesture() {
  return useContext(SheetGestureContext);
}

export function SheetScrollView(props: KeyboardAwareScrollViewProps) {
  const gesture = useSheetScrollGesture();
  if (!gesture) {
    // Not in a sheet: nothing to arbitrate against, so no extra gesture layer.
    return <KeyboardAwareScrollView {...props} />;
  }
  return (
    <GestureDetector gesture={gesture}>
      <KeyboardAwareScrollView {...props} />
    </GestureDetector>
  );
}

/**
 * SheetGestureBoundary — arbitration for sheet content that is a *list* rather
 * than a single scroll view (FlashList / FlatList own their own scrollable root,
 * so they cannot be swapped for SheetScrollView). Wrap the list:
 *
 *   <SheetGestureBoundary><FlashList … /></SheetGestureBoundary>
 *
 * Outside a sheet it renders children unchanged.
 */
export function SheetGestureBoundary({ children }: { children: React.ReactElement }) {
  const gesture = useSheetScrollGesture();
  if (!gesture) return children;
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}
