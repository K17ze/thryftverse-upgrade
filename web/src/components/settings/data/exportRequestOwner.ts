export interface OwnerScopedExportRequest { ownerId: string; requestId: string }

export function exportRequestIdForOwner(request: OwnerScopedExportRequest | null, ownerId: string | undefined): string | null {
  return ownerId && request?.ownerId === ownerId ? request.requestId : null;
}
