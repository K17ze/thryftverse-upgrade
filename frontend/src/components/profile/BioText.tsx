import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useSafeOpenURL } from '../../hooks/useSafeOpenURL';

/**
 * The one bio renderer both profile heroes ship — owner and visitor.
 *
 * A bio is text a person wrote, and what the owner edits is what visitors
 * must read. The two heroes used to disagree: the owner hero linkified URLs
 * and truncated at 200 chars / 4 lines, while the public hero rendered the
 * same bio as plain text cut at 125 chars / 3 lines. This component is the
 * fix — one implementation, one truncation grammar (the owner's, so a
 * visitor sees what the owner wrote), imported by both.
 *
 * URLs render as tappable inline spans that open through the app's one link
 * boundary; @mentions and #hashtags stay plain text (they have no
 * destination in the app — a brand-coloured link would be a dead
 * affordance). Long bios truncate with an inline see-more toggle whose
 * labels the caller supplies from the catalogue.
 */

// Parses URLs, @mentions and #hashtags in the bio; non-link text uses the
// base bio style supplied by the caller.
const BIO_LINK_PATTERN = /((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+[^\s]*|(?:^|\s)[@#][\w]+)/gi;
// The owner hero's grammar, published for both surfaces: 200 chars / 4 lines.
// The public hero's older 125 / 3 cut a visitor's window into the same text
// the owner had already composed — the truncation, not the author, decided
// what a bio said.
const BIO_TRUNCATE_CHARS = 200;
const BIO_TRUNCATE_LINES = 4;

export interface BioTextProps {
  bio: string;
  style: StyleProp<TextStyle>;
  linkStyle: StyleProp<TextStyle>;
  seeMoreStyle: StyleProp<TextStyle>;
  /** Inline see-more / see-less labels and their accessibility labels,
   *  resolved by the caller from the catalogue. */
  moreLabel: string;
  lessLabel: string;
  moreA11y: string;
  lessA11y: string;
}

export function BioText({
  bio,
  style,
  linkStyle,
  seeMoreStyle,
  moreLabel,
  lessLabel,
  moreA11y,
  lessA11y,
}: BioTextProps) {
  const [expanded, setExpanded] = React.useState(false);
  const shouldTruncate = bio.length > BIO_TRUNCATE_CHARS;
  const displayBio = shouldTruncate && !expanded
    ? bio.slice(0, BIO_TRUNCATE_CHARS).trimEnd() + '…'
    : bio;

  const segments = React.useMemo(() => {
    const parts: { text: string; isLink: boolean }[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    const pattern = new RegExp(BIO_LINK_PATTERN.source, 'gi');
    while ((match = pattern.exec(displayBio)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ text: displayBio.slice(lastIndex, match.index), isLink: false });
      }
      // Only real URLs are tappable — @mentions and #hashtags have no
      // destination in the app, so rendering them as brand-coloured links
      // would be a dead affordance. They stay plain bio text.
      const isUrl = !/(^|\s)[@#]/.test(match[0]);
      parts.push({ text: match[0], isLink: isUrl });
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < displayBio.length) {
      parts.push({ text: displayBio.slice(lastIndex), isLink: false });
    }
    return parts.length > 0 ? parts : [{ text: displayBio, isLink: false }];
  }, [displayBio]);

  const openLink = useSafeOpenURL();
  const handleLinkPress = (link: string) => {
    // A bio link is text a person wrote. Resolving it and opening it is the
    // boundary's job; the rule used to live here, and its failure lived nowhere.
    void openLink(link, link);
  };

  return (
    <Text style={style} numberOfLines={expanded ? undefined : BIO_TRUNCATE_LINES}>
      {segments.map((seg, i) =>
        seg.isLink ? (
          <Text
            key={i}
            style={linkStyle}
            onPress={() => handleLinkPress(seg.text)}
          >
            {seg.text}
          </Text>
        ) : (
          <Text key={i}>{seg.text}</Text>
        )
      )}
      {shouldTruncate ? (
        <Text
          style={seeMoreStyle}
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={expanded ? lessA11y : moreA11y}
        >
          {expanded ? lessLabel : moreLabel}
        </Text>
      ) : null}
    </Text>
  );
}