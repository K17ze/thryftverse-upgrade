/** Keep a disabled link inert even when the caller supplied activation
 * handlers. Removing href alone does not stop React handlers or ancestor
 * click listeners from responding to a synthetic click. */
export function blockDisabledLinkActivation(event: {
  preventDefault: () => void;
  stopPropagation: () => void;
}) {
  event.preventDefault();
  event.stopPropagation();
}
