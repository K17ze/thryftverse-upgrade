'use client';

/**
 * @deprecated Merged into the shared primitive — `ui/Chip` IS this chip
 *  (identical class string, identical modes: toggle / token / link).
 *  This module survives only as a collision-safe alias so the ~15
 *  legacy importers across search/, closet/, explore/, home/modules/
 *  and profile/ keep working without a cross-track codemod. Rendered
 *  output is byte-identical because it is literally the same component
 *  and the same class builder.
 *
 *  New code imports from '@/components/ui/Chip':
 *    import { Chip, chipClass } from '@/components/ui/Chip';
 */
export {
  Chip as OutlineChip,
  chipClass as outlineChipClass,
} from '@/components/ui/Chip';
