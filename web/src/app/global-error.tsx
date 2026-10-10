'use client';

/**
 * Global error boundary — catches render faults the route-level error.tsx
 * can't (layout/provider failures). Renders its own document, so the
 * stylesheet and script below are self-contained: the same theme
 * resolution as the root layout's bootstrap (stored 'thryftverse.theme'
 * key wins, else the OS scheme), inlined so the failure page lands in the
 * product's theme instead of an unthemed browser default.
 */

const THEME_SCRIPT =
  "try{var t=localStorage.getItem('thryftverse.theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}document.documentElement.dataset.theme=t}catch(e){}";

/* Minimal token slice from globals.css — just what this page paints. */
const CRITICAL_CSS = `
  [data-theme="dark"] {
    color-scheme: dark;
    --background: #0A0A0A;
    --text-primary: #FFFFFF;
    --text-secondary: #A3A3A3;
    --border: #262626;
  }
  [data-theme="light"] {
    color-scheme: light;
    --background: #FFFFFF;
    --text-primary: #000000;
    /* Copied literals, not imports — this page has to render when the
     * app's own stylesheet is what failed. Keep them equal to
     * packages/tokens/tokens.json; text-secondary is #595959 there. */
    --text-secondary: #595959;
    --border: #E5E5E5;
  }
  body {
    margin: 0;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    background: var(--background);
    color: var(--text-primary);
  }
  .ge-title { font-size: 20px; font-weight: 600; margin: 0; }
  .ge-body {
    margin-top: 8px;
    max-width: 340px;
    font-size: 14px;
    color: var(--text-secondary);
  }
  .ge-retry {
    margin-top: 20px;
    padding: 10px 18px;
    font-size: 14px;
    font-weight: 600;
    font-family: inherit;
    color: var(--text-primary);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: 8px;
    cursor: pointer;
  }
`;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: CRITICAL_CSS }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <div
          role="alert"
          style={{
            minHeight: '60vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 24px',
            textAlign: 'center',
          }}
        >
          <h1 className="ge-title">Something went wrong</h1>
          <p className="ge-body">
            An unexpected error occurred{error?.digest ? ` (${error.digest})` : ''}.
          </p>
          <button type="button" className="ge-retry" onClick={reset}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
