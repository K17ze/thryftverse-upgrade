/** Runs timeline context actions only when inline text does not own the canvas. */
export function runTimelineContextAction(
  editingText: boolean,
  action: () => void,
  onBlocked?: () => void,
): boolean {
  if (editingText) {
    onBlocked?.();
    return false;
  }
  action();
  return true;
}
