import type { Metadata } from 'next';
import { GalleriaDeskView } from '@/components/galleria/desk/GalleriaDeskView';

/**
 * /galleria/desk — the member's editorial desk.
 *
 * The shell is thin on purpose. Everything here depends on who is signed in
 * and on writing that lives in the member's own account or device, so there is
 * nothing useful for the server to pre-resolve: the view decides its own state
 * from the session. What the server can still do is describe the page for
 * search and for a shared link — the desk is a real place in the department,
 * so it gets a real title rather than a generic one.
 */
export const metadata: Metadata = {
  title: 'The desk — write for the Galleria',
  description:
    'Members write for the Galleria about the things they sell: the price they set and why, the repair they made, the piece they keep. Drafts are private; the desk publishes.',
  openGraph: {
    title: 'The desk — write for the Galleria',
    description:
      'A short piece of editorial about something you actually own or sell, with your own photographs and your own words.',
    type: 'website',
  },
};

export default function GalleriaDeskPage() {
  return <GalleriaDeskView />;
}
