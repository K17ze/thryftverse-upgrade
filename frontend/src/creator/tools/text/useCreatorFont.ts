import { useEffect, useState, useCallback } from 'react';
import { isLoaded, loadAsync } from 'expo-font';
import { TEXT_FONT_MODULES } from '../../../../modules/thryft-media-export/src/textFonts';

/** A selected face must load before canvas text is shown. Expo deduplicates
 * asset loading; an old request cannot mark a newly selected face ready. */
export function useCreatorFont(fontId: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ id: string; ready: boolean; failed: boolean }>({
    id: fontId, ready: isLoaded(fontId), failed: false,
  });
  useEffect(() => {
    let active = true;
    if (isLoaded(fontId)) { setState({ id: fontId, ready: true, failed: false }); return; }
    setState({ id: fontId, ready: false, failed: false });
    void (async () => {
      try {
        const source = TEXT_FONT_MODULES[fontId];
        if (!source) throw new Error('Font not available');
        await loadAsync({ [fontId]: source() });
        if (active) setState({ id: fontId, ready: true, failed: false });
      } catch {
        if (active) setState({ id: fontId, ready: false, failed: true });
      }
    })();
    return () => { active = false; };
  }, [fontId, attempt]);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { ready: state.id === fontId && state.ready, failed: state.id === fontId && state.failed, retry };
}
