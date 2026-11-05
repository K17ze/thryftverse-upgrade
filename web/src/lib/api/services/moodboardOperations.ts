import {fetchJson,ApiRequestError} from '../http';
import {sessionUserId,sessionEpoch,sessionIdentityIsCurrent} from '../../session/identityEpoch';
import {readAttempt,executeRecoverableCommand,attemptStorageKey} from '../../../../../packages/domain/attempts';
type Operation={baseRevision:number;type:string;itemId?:string;payload:Record<string,unknown>};
type Result={outcome:'applied'|'duplicate';revision:number}|{outcome:'conflict';currentRevision:number}|{outcome:'forbidden'};
const revisions=new Map<string,number>();
const queues=new Map<string,Promise<unknown>>();
const cacheKey=(owner:string,id:string)=>`${owner}:${id}`;
export function rememberMoodboardRevision(id:string,revision:number){
  const owner=sessionUserId();
  if(owner&&Number.isSafeInteger(revision))revisions.set(cacheKey(owner,id),revision);
}
async function submit(owner:string,id:string,command:Operation){
  const epoch=sessionEpoch();
  const result=await executeRecoverableCommand({
    storage:window.localStorage,owner,operation:`moodboard.operation:${id}`,command,newKey:()=>crypto.randomUUID(),
    lookup:async()=>null,isCurrent:()=>sessionIdentityIsCurrent(owner,epoch),
    submit:async(clientOperationId,body)=>{
      const outcome=await fetchJson<Result>(`/moodboards/${encodeURIComponent(id)}/operations`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,clientOperationId})},{maxRetries:0});
      if(outcome.outcome==='forbidden')throw new ApiRequestError('Editing access changed. Your pending edit is retained locally.',403,outcome);
      if(outcome.outcome==='conflict'){
        rememberMoodboardRevision(id,outcome.currentRevision);
        window.localStorage.removeItem(attemptStorageKey(owner,`moodboard.operation:${id}`));
        throw new ApiRequestError('This board changed on another device. Refresh and review before retrying.',409,outcome);
      }
      if((outcome.outcome!=='applied'&&outcome.outcome!=='duplicate')||!Number.isSafeInteger(outcome.revision))throw new Error('Invalid board operation result');
      return outcome;
    },
  });
  revisions.set(cacheKey(owner,id),result.revision);
}
export async function resumeMoodboardOperation(id:string){
  const owner=sessionUserId();if(!owner||typeof window==='undefined')return;
  const pending=readAttempt<Operation>(window.localStorage,owner,`moodboard.operation:${id}`);
  if(pending)await submit(owner,id,pending.command);
}
export function executeMoodboardOperation(id:string,type:string,payload:Record<string,unknown>,itemId?:string):Promise<void>{
  const owner=sessionUserId();if(!owner)return Promise.reject(new Error('Sign in to edit this board.'));
  const key=cacheKey(owner,id),previous=queues.get(key)??Promise.resolve();
  const next=previous.catch(()=>{}).then(async()=>{
    if(sessionUserId()!==owner)throw new Error('Your session changed.');
    await resumeMoodboardOperation(id);
    let revision=revisions.get(key);
    if(revision===undefined){
      const snapshot=await fetchJson<{revision:number}>(`/moodboards/${encodeURIComponent(id)}`);
      if(!Number.isSafeInteger(snapshot.revision))throw new Error('Board revision could not be loaded.');
      revision=snapshot.revision;
    }
    await submit(owner,id,{baseRevision:revision,type,payload,...(itemId?{itemId}:{})});
  });
  queues.set(key,next);
  void next.finally(()=>{if(queues.get(key)===next)queues.delete(key);}).catch(()=>{});
  return next;
}
