'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';

/** Only URL-backed sheet selection needs a client-rendering boundary. */
export function SettingsRouteSync({ onChange }: {
  onChange: (sheetParam: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const sheetParam = searchParams.get('sheet');
  useEffect(() => { onChange(sheetParam); }, [sheetParam, onChange]);
  useEffect(() => {
    // Browser history can also contain native entries without router state.
    // Keep the dialog aligned with the address bar when those entries return.
    const syncHistory = () => onChange(new URLSearchParams(window.location.search).get('sheet'));
    window.addEventListener('popstate', syncHistory);
    return () => window.removeEventListener('popstate', syncHistory);
  }, [onChange]);
  return null;
}
