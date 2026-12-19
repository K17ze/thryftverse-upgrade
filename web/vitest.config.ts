import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // tsconfig keeps jsx: "preserve" (the Next.js convention — Next's own
  // compiler transforms JSX at build). Rendered-behavior parity tests
  // import .tsx components and render them through react-dom/server in
  // this node environment, so the test transform must emit runtime calls
  // instead of preserving JSX. No-op for the suite's .ts-only tests.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', include: ['src/parity-tests/**/*.test.ts'], clearMocks: true, restoreMocks: true },
});
