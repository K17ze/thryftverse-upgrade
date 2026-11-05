export function orderedMembers<T extends {id: string}>(itemIds: readonly string[], items: readonly T[]): T[];
export function moveMember(itemIds: readonly string[], itemId: string, offset: number): string[];
export function hydrateOrderedMembers<T extends {id: string}>(itemIds: readonly string[], resident: readonly T[], load: (id: string) => Promise<T | null>, concurrency?: number, signal?: AbortSignal): Promise<{items: T[]; unavailableIds: string[]}>;
