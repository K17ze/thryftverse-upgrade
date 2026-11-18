import type { IconType } from 'react-icons';
import {
  IoCheckmark,
  IoCubeOutline,
  IoDocumentOutline,
  IoDocumentTextOutline,
  IoExpandOutline,
  IoListOutline,
  IoPeopleOutline,
  IoStarOutline,
  IoTimeOutline,
} from 'react-icons/io5';

/**
 * One icon family (Ionicons via react-icons/io5 — the same family web/src
 * reaches through components/ui/Icon.tsx), one semantic vocabulary, one
 * colour path (`currentColor` unless `color` overrides).
 *
 * Nav glyphs were hand-drawn inline SVGs on a private 20-unit grid with a
 * literal strokeWidth — a second icon grammar next to the family the rest
 * of the product draws. They now resolve through named semantic entries so
 * every surface reaches the same drawing (GAP-ICO-01).
 */
const ICONS = {
  queue: IoListOutline,
  team: IoPeopleOutline,
  all: IoTimeOutline,
  command: IoExpandOutline,
  audit: IoDocumentTextOutline,
  appeal: IoStarOutline,
  dsa: IoDocumentOutline,
  ofcom: IoCubeOutline,
  check: IoCheckmark,
} as const satisfies Record<string, IconType>;

export type IconName = keyof typeof ICONS;

export function isIconName(name: string): name is IconName {
  return name in ICONS;
}

export function Icon({
  name,
  size = 20,
  color,
  className,
}: {
  name: IconName;
  size?: number;
  /** CSS colour; defaults to currentColor so the glyph inherits context. */
  color?: string;
  className?: string;
}) {
  const Glyph = ICONS[name];
  return <Glyph size={size} color={color} className={className} aria-hidden="true" />;
}
