export interface ProfilePageRequestToken {
  owner: string;
  id: number;
}

/** A response may commit only while both the signed-in owner and request token still match. */
export function canCommitProfilePage(
  owner: string,
  request: ProfilePageRequestToken,
  activeOwner: string | undefined,
  activeRequest: ProfilePageRequestToken | null,
): boolean {
  return owner === request.owner && activeOwner === owner && activeRequest === request;
}
