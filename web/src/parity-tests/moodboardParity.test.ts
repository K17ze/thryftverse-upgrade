import {beforeEach,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const {fetchJson}=vi.hoisted(()=>({fetchJson:vi.fn()}));
vi.mock('@/lib/api/http',()=>({fetchJson,ApiRequestError:class extends Error{constructor(message:string,public status:number,public details:unknown){super(message);}}}));
import {executeMoodboardOperation,rememberMoodboardRevision,resumeMoodboardOperation} from '@/lib/api/services/moodboardOperations';
import {markSessionIdentity} from '@/lib/session/identityEpoch';
import {createRecoveredMoodboard} from '@/lib/api/services/moodboardCreation';
import {addMoodboardItem,fetchMoodboard,updateMoodboardMeta} from '@/lib/api/services/social';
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

// ── The curation add path (584546b82): boards hold looks, not just listings ──
//
// The server DERIVES the row's sourceType/sourceLookId from which id the
// item.add payload carries — `lookId` files a look (anyone's VISIBLE look:
// the route re-runs the look family's one visibility policy and answers
// 422 LOOK_SOURCE_INVALID for unpublished or invisible sources),
// `listingId` files a listing. The web add path mirrors that contract;
// the picker's Looks source curates from the native Yours/Saved lanes,
// reusing the saved lane (?saved=true) the saved-looks surface reads.
const BACKEND_MOODBOARDS=readFileSync(fileURLToPath(new URL('../../../backend/api/src/routes/moodboards.ts',import.meta.url)),'utf8');
const NATIVE_SOURCE_PICKER=readFileSync(fileURLToPath(new URL('../../../frontend/src/components/moodboard/MoodboardSourcePicker.tsx',import.meta.url)),'utf8');
const WEB_IMPORT_SHEET=readFileSync(fileURLToPath(new URL('../components/moodboard/MoodboardImportSheet.tsx',import.meta.url)),'utf8');
const WEB_BOARD_ACTIONS=readFileSync(fileURLToPath(new URL('../lib/hooks/moodboard-queries.ts',import.meta.url)),'utf8');

describe('the look add path — item.add contract',()=>{
  it('files a look onto the board with the look source key — never a listing key',async()=>{
    rememberMoodboardRevision('look-board',2);fetchJson.mockResolvedValueOnce({outcome:'applied',revision:3});
    await addMoodboardItem('look-board',{source:'look',lookId:'look-9'});
    expect(fetchJson).toHaveBeenCalledTimes(1);
    const request=JSON.parse(fetchJson.mock.calls[0][1].body);
    expect(request.type).toBe('item.add');
    expect(request.payload).toEqual({lookId:'look-9'});
    expect(request.payload.listingId).toBeUndefined();
  });
  it('keeps the listing add contract unchanged',async()=>{
    rememberMoodboardRevision('listing-board',1);fetchJson.mockResolvedValueOnce({outcome:'applied',revision:2});
    await addMoodboardItem('listing-board',{source:'listing',listingId:'l1'});
    const request=JSON.parse(fetchJson.mock.calls[0][1].body);
    expect(request.type).toBe('item.add');
    expect(request.payload).toEqual({listingId:'l1'});
    expect(request.payload.lookId).toBeUndefined();
  });
  it('the web actions layer routes the look add through the same operation',()=>{
    expect(WEB_BOARD_ACTIONS).toMatch(/addLook:\s*\(boardId: string, lookId: string\)/);
    expect(WEB_BOARD_ACTIONS).toMatch(/addMoodboardItem\(boardId, \{ source: 'look', lookId \}\)/);
  });
});

describe('the native gate — source scan',()=>{
  it('the look source runs the one visibility policy and fails closed',()=>{
    // Published + visible-to-actor only; invisible or unpublished sources
    // (including the actor's own draft) stay 422 LOOK_SOURCE_INVALID.
    expect(BACKEND_MOODBOARDS).toMatch(/resolveVisibleLookSources\(client, \[data\.lookId\], actorUserId\)/);
    expect(BACKEND_MOODBOARDS).toMatch(/if \(!look \|\| look\.status !== 'published'\)/);
    expect(BACKEND_MOODBOARDS).toMatch(/code: 'LOOK_SOURCE_INVALID'/);
  });
  it('the item.add ops path reads the lookId off the payload',()=>{
    expect(BACKEND_MOODBOARDS).toMatch(/lookId: typeof payload\.lookId === 'string' \? payload\.lookId : undefined/);
  });
  it('the native picker curates from the Yours and Saved lanes',()=>{
    // Yours: the author's own published catalogue, newest first.
    expect(NATIVE_SOURCE_PICKER).toMatch(/creatorId,\s*status: 'published',\s*sort: 'recent'/);
    // Saved: the ?saved=true lane — the same read the saved-looks surface runs.
    expect(NATIVE_SOURCE_PICKER).toMatch(/saved: true,\s*limit: LOOKS_PAGE_SIZE/);
    // The add travels as the discriminated look variant. Since wave 83 the
    // picker delegates to onAddLook (the editor's op-path handler) and keeps
    // the standalone fallback carrying lookId: look.id.
    expect(NATIVE_SOURCE_PICKER).toMatch(/await onAddLook\(look\)/);
    expect(NATIVE_SOURCE_PICKER).toMatch(/addItemToMoodboard\(moodboardId, \{ source: 'look', lookId: look\.id \}\)/);
  });
});

describe('the web picker — source scan (component module)',()=>{
  it('reuses the saved-lane read for the Saved lane',()=>{
    expect(WEB_IMPORT_SHEET).toMatch(/saved: true, limit: LOOKS_PAGE_SIZE/);
  });
  it('the Yours lane asks for the own published catalogue, newest first',()=>{
    expect(WEB_IMPORT_SHEET).toMatch(/creatorId: user\?\.id, status: 'published', sort: 'recent'/);
  });
  it('look tiles add on tap — one add per tap, pending per tile',()=>{
    expect(WEB_IMPORT_SHEET).toMatch(/pendingLookId === look\.id/);
    expect(WEB_IMPORT_SHEET).toMatch(/setPendingLookId\(lookId\)/);
  });
});
