/**
 * /category/[slug] — server shell. The valid slug set is fixture
 * departments ∪ top-level taxonomy nodes — live-only departments resolve
 * here and hydrate their real directory client-side; a miss on both is a
 * definitive 404. generateMetadata reads the same resolver.
 *
 * A department page is the highest-value organic surface a catalogue has, so
 * it carries structured data too: the page and its breadcrumb are things
 * this server actually resolved. The result rows are not — they belong to
 * the client — so no ItemList is claimed here.
 */

import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CategoryClient } from '@/components/search/CategoryClient';
import { ResultsSkeleton } from '@/components/search/ResultsSkeleton';
import { StructuredData } from '@/components/seo/StructuredData';
import { resolveCategoryForRoute } from '@/lib/api/server';
import {
  breadcrumbNode,
  categoryDescription,
  categoryPath,
  collectionPageNode,
  homeCrumb,
} from '@/lib/seo/structuredData';
import { absoluteSitePath } from '@/lib/seo/siteOrigin';

interface CategoryPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const resolution = resolveCategoryForRoute(slug);
  if (resolution.status !== 'resolved') return { title: 'Category' };

  const category = resolution.value;
  const description = categoryDescription(category.name);
  return {
    title: category.name,
    description,
    openGraph: {
      title: category.name,
      description,
      type: 'website',
      images: category.image ? [{ url: category.image, alt: category.name }] : undefined,
    },
    alternates: { canonical: absoluteSitePath(categoryPath(category.slug)) },
  };
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { slug } = await params;
  const resolution = resolveCategoryForRoute(slug);
  if (resolution.status === 'missing') notFound();
  const category = resolution.status === 'resolved' ? resolution.value : null;
  return (
    <>
      {category ? (
        <StructuredData
          nodes={[
            collectionPageNode(category),
            breadcrumbNode([
              homeCrumb(),
              {
                name: category.name,
                url: absoluteSitePath(categoryPath(category.slug)),
              },
            ]),
          ]}
        />
      ) : null}
      <Suspense fallback={<ResultsSkeleton columns={4} />}>
        <CategoryClient slug={slug} />
      </Suspense>
    </>
  );
}
