/**
 * The primitives this app actually uses. Each one has at least one production consumer.
 *
 * Five were removed on 2026-11-21 after measuring every import path in the app
 * (.flagship/ops/wave69UnsizedGlyphOwners.cjs and the import-path scan behind
 * .flagship/metrics/screen-chrome-inventory-wave69.json): `AppRadio` (118 lines), `AppStoryProgress` (133),
 * `AppTooltip` (250), `AppPopover` (210) and `ThumbHash` (250, with `decodeThumbHash`) were reachable
 * only from this file's own re-exports — no screen, component or test imported them. `AppHeader` went the
 * same way for the same reason plus a second one: it was a third implementation of a role the app already
 * had an owner for (see Design.md `components.screen-chrome`). A component nothing imports is not
 * capability in reserve; it is a second answer to a question nobody asked, and it is what makes a system
 * read as unowned.
 */
export { AppSwitch } from './AppSwitch';
export type { AppSwitchProps } from './AppSwitch';

export { AppCheckbox } from './AppCheckbox';
export type { AppCheckboxProps } from './AppCheckbox';

export { AppEmptyState } from './AppEmptyState';
export type { AppEmptyStateProps, AppEmptyStateVariant } from './AppEmptyState';

export { AppDatePicker } from './AppDatePicker';
export type { AppDatePickerProps, AppDatePickerMode } from './AppDatePicker';
