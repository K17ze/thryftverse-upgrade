/**
 * useA11yAudit — dev-only accessibility audit hook.
 *
 * Wraps `auditAccessibility` in a useEffect so screens can opt-in with a
 * single line. In production the hook is a complete no-op — the import
 * is tree-shaken because `auditAccessibility` returns early when
 * `__DEV__` is false.
 *
 * Usage:
 *   const viewRef = useRef<View>(null);
 *   useA11yAudit(viewRef, 'HomeScreen');
 *
 * The audit logs warnings to console.warn in __DEV__ only. It does not
 * throw or fail the render — it is a diagnostic tool for developers.
 *
 * Static a11y measurement lives in `scripts/a11y-audit.mjs` (WCAG
 * contrast, hit-area, and label-coverage legs — `npm run a11y:audit`,
 * CI-gated by `a11y:gate`), device VoiceOver/TalkBack coverage lives in
 * `.maestro/flows/accessibility/`, and touch-target / control-box
 * grammar is contract-tested. The eslint `react-native-a11y` rule set
 * was removed at the product owner's direction (2026-12-23) — automated
 * a11y enforcement no longer runs in lint. This hook is the opt-in
 * runtime diagnostic: it walks the React element tree from the given
 * ref and reports missing labels, roles, and hit-targets to the dev
 * console.
 */

import { useEffect, RefObject } from 'react';
import { auditAccessibility } from '../utils/accessibilityAudit';

export function useA11yAudit(
  _ref: RefObject<unknown>,
  _screenName: string
): void {
  useEffect(() => {
    if (!__DEV__) return;
    if (!_ref.current) return;
    const result = auditAccessibility(_ref.current, _screenName);
    if (result.issues.length > 0) {
      // eslint-disable-next-line no-console
      console.warn(
        `[a11y-audit] ${_screenName}: ${result.issues.length} issue(s) found`,
        result.issues
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
