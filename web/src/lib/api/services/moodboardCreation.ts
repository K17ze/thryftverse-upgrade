import {executeRecoverableCommand,readAttempt} from '../../../../../packages/domain/attempts';
import {ApiRequestError,fetchJson} from '../http';
import {sessionUserId,sessionEpoch,sessionIdentityIsCurrent} from '../../session/identityEpoch';
import {createMoodboard} from './social';
export interface BoardCreationCommand {title:string;theme:string;visibility:'public'|'private';}
export function pendingBoardCreation(owner:string) {
  return readAttempt<BoardCreationCommand>(window.localStorage,owner,'moodboard.create');
}
export async function createRecoveredMoodboard(owner:string,command:BoardCreationCommand) {
  const epoch=sessionEpoch();
  if(sessionUserId()!==owner)throw new Error('Your session changed.');
  return executeRecoverableCommand({
    storage:window.localStorage,owner,operation:'moodboard.create',command,
    newKey:()=>crypto.randomUUID(),
    isCurrent:()=>sessionIdentityIsCurrent(owner,epoch),
    lookup:async key=>{
      try {
        const row=await fetchJson<{id?:string}>(`/me/moodboards/by-creation-key/${encodeURIComponent(key)}`,undefined,{maxRetries:0});
        if(!row.id)throw new Error('Board recovery returned no identity.');
        return {id:row.id};
      }catch(error){if(error instanceof ApiRequestError&&error.status===404)return null;throw error;}
    },
    submit:async (creationKey,body)=>{
      const result=await createMoodboard({...body,creationKey});
      if(!result.id)throw new Error('Board creation returned no identity.');
      return result;
    },
  });
}
