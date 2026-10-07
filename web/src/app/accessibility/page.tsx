import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Accessibility',
  description:
    'How ThryftVerse approaches accessibility — the standard we build to, how we check it, and what still falls short.',
};

/* The statement follows the W3C WAI structure (commitment → standard applied →
 * measures taken → known limitations → technical prerequisites → contact), with
 * one house rule on top of it: every claim here is a claim the build itself
 * proves. Sections are ordered for the person who arrives here because
 * something did not work for them, so the plain-language answer comes first
 * and the audit method comes after it. No success-criterion numbers in the
 * user-facing text — “item photos are not described”, not “SC 1.1.1 Level A
 * not met” — per the W3C guidance on writing statements in user language. */

const PREFERENCES = [
  {
    title: 'Text size',
    body: 'Four levels, from 90% to 125%, applied to the whole interface — the same behaviour as your phone’s system text size, so controls, spacing and media scale together instead of only the words.',
  },
  {
    title: 'Reduced motion',
    body: 'Turns off animation and the media zoom on hover. The site also follows your device’s own reduced-motion setting automatically, whether or not you have an account.',
  },
  {
    title: 'Higher contrast',
    body: 'Raises the contrast of secondary text and hairline borders in both themes, for body text and dividers that would otherwise read as grey-on-grey.',
  },
];

const MEASURES = [
  {
    title: 'Every release is measured, not reviewed',
    body: 'Our core shopping flows — the home feed, search and category results, an item page, an auction, checkout, an order, messages, the co-own market, a seller’s storefront, your wallet and profile — are opened in a real browser at desktop and phone widths on every build, and audited against WCAG 2.2 Level AA. A regression in keyboard access or contrast fails the build, the same way a broken checkout would.',
  },
  {
    title: 'Keyboard and screen reader behaviour is checked by machine',
    body: 'The audit walks the interactive controls of those flows: every control must be reachable and operable with the keyboard alone, must show a visible focus outline, must be large enough to hit, and must expose its state — pressed, selected, loading, disabled — in a way a screen reader can announce. Colour contrast is computed for real text on real backgrounds, not estimated from the design file.',
  },
  {
    title: 'Authoring rules are enforced in code',
    body: 'A register of named defects — decorative images that announce themselves, controls without accessible names, tooltips a screen reader cannot read, loading indicators that never announce, positive tab indices — is checked automatically against the source. It is a defect list with detectors, not a style preference.',
  },
  {
    title: 'Voice messages can be read as text',
    body: 'A voice message in a conversation can be transcribed on request, and you can tell us whether the transcript was right. Nobody has to play a clip back four times to find the number someone said.',
  },
  {
    title: 'Preferences survive the whole session',
    body: 'Text size, reduced motion and higher contrast are applied from the first paint and persist across pages and devices on the account. System settings are honoured without asking anyone to find a setting.',
  },
  {
    title: 'The mobile app is audited on its own terms',
    body: 'The iOS and Android apps carry their own checks: touch-target sizes, screen-reader labels for the tab bar and media, contrast in both themes, and a bundle-size budget. Native accessibility is not inherited from the web rules.',
  },
];

const LIMITS = [
  {
    title: 'Item photos are named, not described',
    body: 'A screen reader announces what a photo is — “Levi’s 501, size 32, very good condition” — not what the photograph looks like. Colour placement, print detail and styling have to come from the listing text. We do not auto-write photo descriptions, and we would rather say so than ship guesses.',
  },
  {
    title: 'The audit covers our core flows, not every page',
    body: 'Fifteen flows are measured on every build. The rest of the site is built from the same components and inherits their behaviour, but it is not measured separately. Where you find something the audit missed, that is a defect report, and it is treated as one.',
  },
  {
    title: 'Live selling streams are not captioned',
    body: 'What a host says on camera is not turned into text, and the chat rail beside a stream is a conversation, not a caption. Recordings and pre-recorded video are held to a higher standard. This is the largest gap we know about.',
  },
  {
    title: 'Seller-written text is not always usable text',
    body: 'A listing’s titles, sizes and conditions come from people selling their own clothes. We check the structure around that text, we guide sellers towards clear descriptions, and we never check their words for them.',
  },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-section-title font-semibold text-text-primary">{title}</h2>
      <div className="mt-3 space-y-4 text-body leading-relaxed text-text-secondary">
        {children}
      </div>
    </section>
  );
}

export default function AccessibilityPage() {
  return (
    <div className="mx-auto w-full max-w-narrow px-4 pb-20 pt-10 sm:px-6 md:pt-14">
      <p className="text-label text-text-muted">Accessibility</p>
      <h1 className="mt-3 text-display font-bold tracking-tight text-text-primary">
        Accessibility is a gate, not a promise.
      </h1>
      <p className="mt-4 text-body-large leading-relaxed text-text-secondary">
        We want ThryftVerse to work for everyone who shops second-hand — with a
        keyboard, with a screen reader, with zoomed text, with no animation, at
        any pointer accuracy. That is a claim we can only make if something
        checks it on every build, so something does.
      </p>

      <Section title="The standard we build to">
        <p>
          WCAG 2.2 Level AA — the international standard for web accessibility —
          is our target for the web app and the mobile apps. It is also the level
          the European Accessibility Act expects of the services people buy from,
          so the same work covers that obligation. Where a requirement is
          technical, we build to it; where it is about how something feels, we
          test it with a keyboard and a screen reader rather than assume it.
        </p>
        <p>
          Where we stand today: partially conformant. The fifteen core flows
          named below pass WCAG 2.2 Level AA in our automated audit on every
          build, and the limitations listed further down are the honest gaps —
          most notably live streams without captions. That is our own
          engineering measurement, not an independent certification, and the
          audit covers the flows it names rather than every page on the site.
        </p>
      </Section>

      <Section title="Settings you can change today">
        <p>
          These live in{' '}
          <Link
            href="/settings/accessibility"
            className="text-text-primary underline decoration-border underline-offset-4 hover:decoration-text-muted"
          >
            Settings → Accessibility
          </Link>
          , apply across the whole site, and stay set on your account.
        </p>
        <div className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
          {PREFERENCES.map((p) => (
            <div key={p.title} className="py-4">
              <h3 className="text-body-emphasis font-semibold text-text-primary">{p.title}</h3>
              <p className="mt-1.5 text-body leading-relaxed text-text-secondary">{p.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="How we check our own work">
        <p>
          This is the part most accessibility statements skip. We publish it
          because a statement without a method is not a statement.
        </p>
        <div className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
          {MEASURES.map((m) => (
            <div key={m.title} className="py-4">
              <h3 className="text-body-emphasis font-semibold text-text-primary">{m.title}</h3>
              <p className="mt-1.5 text-body leading-relaxed text-text-secondary">{m.body}</p>
            </div>
          ))}
        </div>
        <p className="mt-2">
          These are automated audits run on our own machines, on our own data.
          They find mechanical failures. They cannot tell you whether the product
          is pleasant to use — that is what your reports are for.
        </p>
      </Section>

      <Section title="What isn’t good enough yet">
        <p>
          Four things we know about, in the order they matter most. A limitation
          we have named is a limitation someone can plan around.
        </p>
        <div className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
          {LIMITS.map((l) => (
            <div key={l.title} className="py-4">
              <h3 className="text-body-emphasis font-semibold text-text-primary">{l.title}</h3>
              <p className="mt-1.5 text-body leading-relaxed text-text-secondary">{l.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Browsers and devices we design for">
        <p>
          Current versions of Chrome, Edge, Safari and Firefox, on desktop and on
          iOS and Android, from a 390-pixel phone to a wide desktop monitor. We
          test at those widths on every build, and keyboard-only use is expected
          at all of them. If you use something else — a switch device, a braille
          display, a screen reader we have not tried — and something does not
          behave, that is useful information and we want it.
        </p>
      </Section>

      <Section title="Tell us when something doesn’t work">
        <p>
          Tell us through{' '}
          <Link
            href="/support"
            className="text-text-primary underline decoration-border underline-offset-4 hover:decoration-text-muted"
          >
            the support centre
          </Link>
          . Say “accessibility” and name the page you were on — a screen-reader
          announcement that sounds wrong, a control you could not reach, a video
          without text. Accessibility reports are handled as defects, not feature
          requests: they are fixed or answered, and a fix that applies to one
          surface is applied to the shared component the other surfaces use.
        </p>
        <p>
          If a report is not resolved to your satisfaction, a further route
          exists under law: the European Accessibility Act (Directive (EU)
          2019/882) is enforced by the designated market-surveillance authority
          in each EU member state, which handles complaints about e-commerce
          services that fall short of its requirements. That route sits
          alongside telling us directly, not instead of it.
        </p>
        <p>
          This statement describes the web app and the mobile apps, and it is
          reviewed whenever the audit changes. Last reviewed: 5 October 2026.
        </p>
      </Section>
    </div>
  );
}
