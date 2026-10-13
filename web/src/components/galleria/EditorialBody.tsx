import type { EditorialBlock } from '@/lib/data/fixtures-media';

/**
 * EditorialBody — the article typesetter for a Galleria story.
 *
 * A generated page gives every block the same margin and the same size, which
 * is why a generated article can be recognised in about a second: it has no
 * hierarchy. This component does the opposite, and every choice is a piece of
 * print furniture rather than a web convention:
 *
 *  • measure: `max-w-compact` (576px). At the 17px reading role that is a
 *    66-character line, inside the 60-75ch band the readability research has
 *    agreed on since Butterick; `max-w-column` (672px) was a 78ch line, which
 *    is the width people stop reading at.
 *  • body ink: text-primary, not text-secondary. Long copy is the page's
 *    primary content; the qualification rung belongs to supporting UI.
 *  • hierarchy by *space*: a subhead gets 44px above and a pull quote 40px,
 *    a paragraph 20px. Nothing here is separated by a hairline rule — a rule
 *    between two blocks of the same article is the tell this product is
 *    trying to stop producing.
 *  • subheads and quotes in the editorial serif (`text-editorial-title`, 20px
 *    Playfair): serif heads over sans text is the magazine default, and it is
 *    the register this department already owns.
 *  • the pull quote breaks the measure instead of being boxed. `-mx-*` at the
 *    container level lets it run wider than the column it sits in, which is
 *    how a print pull quote behaves, and needs no border or background.
 *  • the list is ordered and numbered 01-04 in tabular figures: these lists
 *    are the desk's instructions in sequence, and the numeral grammar matches
 *    the contents rail on the hub.
 *  • the opening paragraph carries a drop cap (`.galleria-lede` in
 *    globals.css, tablet widths up).
 */

/** Vertical rhythm, in one place: the distance is the hierarchy. */
const GAP_PARAGRAPH = 'mt-5';
const GAP_SUBHEAD = 'mt-11';
const GAP_LIST = 'mt-7';
const GAP_QUOTE = 'mt-10';

export function EditorialBody({ blocks }: { blocks: EditorialBlock[] }) {
  return (
    <section aria-label="Story text" className="galleria-prose mt-8 max-w-compact">
      {blocks.map((block, index) => {
        const top = index === 0 ? '' : GAP_PARAGRAPH;

        switch (block.kind) {
          case 'p':
            return (
              <p
                key={index}
                className={`${top} text-prose text-text-primary${
                  index === 0 ? ' galleria-lede' : ''
                }`}
              >
                {block.text}
              </p>
            );

          case 'h2':
            return (
              <h2 key={index} className={`${index === 0 ? '' : GAP_SUBHEAD} text-editorial-title text-text-primary`}>
                {block.text}
              </h2>
            );

          case 'list':
            return (
              <ol key={index} className={index === 0 ? '' : GAP_LIST}>
                {block.items.map((item, itemIndex) => (
                  <li
                    key={itemIndex}
                    className={`relative pl-10 text-prose text-text-primary ${
                      itemIndex === 0 ? '' : 'mt-3'
                    }`}
                  >
                    <span
                      aria-hidden
                      className="tnum absolute left-0 top-[5px] text-meta font-semibold text-text-muted"
                    >
                      {String(itemIndex + 1).padStart(2, '0')}
                    </span>
                    {item}
                  </li>
                ))}
              </ol>
            );

          case 'quote':
            return (
              <figure key={index} className={`${index === 0 ? '' : GAP_QUOTE} -mx-3 px-3 sm:-mx-8 sm:px-8`}>
                <blockquote className="text-editorial-title text-text-primary">{block.text}</blockquote>
                <figcaption className="mt-3 text-label text-text-muted">{block.credit}</figcaption>
              </figure>
            );
        }
      })}
    </section>
  );
}
