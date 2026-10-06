import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DATA_MODE } from '@/lib/api/client';
import { ComponentCatalogue } from './ComponentCatalogue';
import { CATALOGUE_SECTIONS, type CatalogueSectionId } from './sections';

/**
 * Component catalogue — the per-primitive visual surface the component-tier
 * VRT gate shoots (web/scripts/_visual-surfaces.mjs → COMPONENT_SURFACES,
 * `npm run visual:components`).
 *
 * Production gating: the catalogue exists only in fixture mode. Live builds
 * (`NEXT_PUBLIC_DATA_MODE=live`) 404 the route — a dev instrument never
 * ships to production, the same DATA_MODE split every other surface uses.
 * The AppShell declares /dev chromeless, so captures measure primitives on
 * a bare canvas — a header/footer change can never produce a component diff.
 */
export const metadata: Metadata = {
  title: 'Component catalogue',
  robots: { index: false, follow: false },
};

export default async function ComponentCataloguePage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  if (DATA_MODE === 'live') notFound();

  const { section } = await searchParams;
  const only = CATALOGUE_SECTIONS.includes(section as CatalogueSectionId)
    ? (section as CatalogueSectionId)
    : null;

  return <ComponentCatalogue only={only} />;
}
