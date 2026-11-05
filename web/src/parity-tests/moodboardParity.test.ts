import {beforeEach,describe,expect,it,vi} from 'vitest';
const {fetchJson}=vi.hoisted(()=>({fetchJson:vi.fn()}));
vi.mock('@/lib/api/http',()=>({fetchJson,ApiRequestError:class extends Error{constructor(message:string,public status:number,public details:unknown){super(message);}}}));
import {executeMoodboardOperation,rememberMoodboardRevision,resumeMoodboardOperation} from '@/lib/api/services/moodboardOperations';
import {markSessionIdentity} from '@/lib/session/identityEpoch';
import {createRecoveredMoodboard} from '@/lib/api/services/moodboardCreation';
import {fetchMoodboard,updateMoodboardMeta} from '@/lib/api/services/social';
import {attemptStorageKey,commandFingerprint} from '../../../packages/domain/attempts';
import {ApiRequestError} from '@/lib/api/http';
const memoryStorage=()=>{const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};};
beforeEach(()=>{vi.stubGlobal('window',{localStorage:memoryStorage()});markSessionIdentity('owner');fetchJson.mockReset();});
describe('browser board operation and creation parity',()=>{
  it('replays the immutable operation after a lost response without a fresh operation ID',async()=>{
    rememberMoodboardRevision('op-board',2);
    fetchJson.mockRejectedValueOnce(new Error('response lost'));
    await expect(executeMoodboardOperation('op-board','board.rename',{title:'Renamed'})).rejects.toThrow('response lost');
    const first=JSON.parse(fetchJson.mock.calls[0][1].body);
    expect(first.baseRevision).toBe(2);expect(first.clientOperationId).toBeTruthy();
    fetchJson.mockResolvedValueOnce({outcome:'duplicate',revision:3});
    await resumeMoodboardOperation('op-board');
    expect(JSON.parse(fetchJson.mock.calls[1][1].body)).toEqual(first);
  });
  it('surfaces a stale revision and never treats the conflict as an applied write',async()=>{
    rememberMoodboardRevision('conflict-board',1);
    fetchJson.mockResolvedValueOnce({outcome:'conflict',currentRevision:4});
    await expect(executeMoodboardOperation('conflict-board','board.theme',{theme:'linen'})).rejects.toMatchObject({status:409});
    fetchJson.mockResolvedValueOnce({outcome:'applied',revision:5});
    await executeMoodboardOperation('conflict-board','board.theme',{theme:'linen'});
    expect(JSON.parse(fetchJson.mock.calls[1][1].body).baseRevision).toBe(4);
  });
  it('recovers the same created board after reload and never submits twice',async()=>{
    const command={title:'Saved board',visibility:'private' as const,theme:'theme-linen'};
    fetchJson.mockRejectedValueOnce(new ApiRequestError('Not found',404,{})).mockRejectedValueOnce(new Error('response lost'));
    await expect(createRecoveredMoodboard('owner',command)).rejects.toThrow('response lost');
    const create=JSON.parse(fetchJson.mock.calls[1][1].body);expect(create.creationKey).toBeTruthy();
    fetchJson.mockResolvedValueOnce({id:'existing-board'});
    expect(await createRecoveredMoodboard('owner',command)).toEqual({id:'existing-board'});
    expect(fetchJson.mock.calls.filter(call=>call[0]==='/moodboards')).toHaveLength(1);
    expect(fetchJson.mock.calls[2][0]).toContain(encodeURIComponent(create.creationKey));
  });
  it('does not replay another account’s pending edit',async()=>{
    rememberMoodboardRevision('owner-board',0);fetchJson.mockRejectedValueOnce(new Error('offline'));
    await expect(executeMoodboardOperation('owner-board','board.rename',{title:'A'})).rejects.toThrow();
    markSessionIdentity('other');await resumeMoodboardOperation('owner-board');
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });
  it('keeps a read-only board view available after pending edit replay is forbidden',async()=>{
    const storage=window.localStorage;const operation='moodboard.operation:shared-board';const command={baseRevision:1,type:'board.rename',payload:{title:'T'}};storage.setItem(attemptStorageKey('owner',operation),JSON.stringify({owner:'owner',operation,key:'k',fingerprint:commandFingerprint(command),command}));
    fetchJson.mockResolvedValueOnce({outcome:'forbidden',recoverLocalCopy:true}).mockResolvedValueOnce({id:'shared-board',revision:2});
    expect(await fetchMoodboard('shared-board')).toMatchObject({id:'shared-board',revision:2});
    expect(fetchJson.mock.calls.map(call=>call[0])).toEqual(['/moodboards/shared-board/operations','/moodboards/shared-board']);
    expect(storage.getItem(attemptStorageKey('owner',operation))).not.toBeNull();
  });
  it('persists all metadata fields in one immutable revisioned operation',async()=>{
    rememberMoodboardRevision('meta-board',3);fetchJson.mockResolvedValueOnce({outcome:'applied',revision:4});
    await updateMoodboardMeta('meta-board',{title:'New title',theme:'theme-slate',visibility:'private',description:'Context'});
    expect(fetchJson).toHaveBeenCalledTimes(1);
    const request=JSON.parse(fetchJson.mock.calls[0][1].body);
    expect(request).toMatchObject({baseRevision:3,type:'board.update',payload:{title:'New title',theme:'theme-slate',visibility:'private',description:'Context'}});
    fetchJson.mockRejectedValueOnce(new Error('response lost'));
    await expect(updateMoodboardMeta('meta-board',{title:'Replay'})).rejects.toThrow('response lost');
    const immutable=JSON.parse(fetchJson.mock.calls[1][1].body);fetchJson.mockResolvedValueOnce({outcome:'duplicate',revision:5});
    await resumeMoodboardOperation('meta-board');expect(JSON.parse(fetchJson.mock.calls[2][1].body)).toEqual(immutable);
  });
});
