/**
 * /outfits/builder — the outfit composer. All state lives in OutfitBuilder
 * (client); this route is a thin shell so the page itself can stay metadata-
 * capable if needed later.
 */

import type { Metadata } from 'next';
import { OutfitBuilder } from '@/components/outfits/OutfitBuilder';

export const metadata: Metadata = {
  title: 'Outfit builder',
  description: 'Compose an outfit from Thryftverse items and save it to your outfits.',
};

export default function OutfitBuilderPage() {
  return <OutfitBuilder />;
}
