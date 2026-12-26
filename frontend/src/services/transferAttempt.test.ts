import {describe,expect,it} from 'vitest';
import {clearTransferAttempt,isDefinitiveTransferRejection,persistTransferAttempt,readTransferAttempt,transferAttemptKey,type AsyncKeyValueStorage,type TransferCommand} from './transferAttempt';
function storage():AsyncKeyValueStorage&{rows:Map<string,string>}{const rows=new Map<string,string>();return {rows,getItem:async k=>rows.get(k)??null,setItem:async(k,v)=>{rows.set(k,v);},removeItem:async k=>{rows.delete(k);}};}
describe('native transfer recovery persistence',()=>{
  const command:TransferCommand={beneficiaryId:'beneficiary',quoteId:'fx-quote',idempotencyKey:'transfer-attempt-1'};
  it('persists an immutable request before send and recovers the same exact quote/key after screen restart',async()=>{
    const disk=storage();await persistTransferAttempt(disk,'owner-a',command);
    const recovered=await readTransferAttempt(disk,'owner-a');
    expect(recovered).toEqual(command);expect(recovered).not.toBe(command);
    expect(await disk.getItem(transferAttemptKey('owner-a'))).toContain('fx-quote');
  });
  it('isolates account changes and rejects corrupt/ambiguous stored commands',async()=>{
    const disk=storage();await persistTransferAttempt(disk,'owner-a',command);
    expect(await readTransferAttempt(disk,'owner-b')).toBeNull();
    await disk.setItem(transferAttemptKey('owner-b'),'{bad');
    await expect(readTransferAttempt(disk,'owner-b')).rejects.toThrow('invalid');
    await disk.setItem(transferAttemptKey('owner-c'),JSON.stringify({owner:'owner-c',command:{...command,quoteId:'q',sourceCurrency:'GBP',sourceAmountMinor:'100'}}));
    await expect(readTransferAttempt(disk,'owner-c')).rejects.toThrow('invalid');
  });
  it('carries the memo through the durable attempt — a resume replays the reviewed write (migration 433)',async()=>{
    const disk=storage();
    const withMemo:TransferCommand={beneficiaryId:'beneficiary',quoteId:'fx-quote',idempotencyKey:'transfer-attempt-2',memo:'Rent — October'};
    await persistTransferAttempt(disk,'owner-a',withMemo);
    const recovered=await readTransferAttempt(disk,'owner-a');
    expect(recovered).toEqual(withMemo);
    expect(recovered?.memo).toBe('Rent — October');
  });
  it('clears only explicit transactional domain rejections; unknown outcomes stay recoverable',async()=>{
    const definitive=Object.assign(new Error('expired'),{status:409,details:{code:'FX_QUOTE_EXPIRED'}});
    expect(isDefinitiveTransferRejection(definitive)).toBe(true);
    expect(isDefinitiveTransferRejection(new Error('socket closed'))).toBe(false);
    expect(isDefinitiveTransferRejection(Object.assign(new Error('unknown 409'),{status:409,details:{}}))).toBe(false);
    const disk=storage();await persistTransferAttempt(disk,'owner-a',command);await clearTransferAttempt(disk,'owner-a');
    expect(await readTransferAttempt(disk,'owner-a')).toBeNull();
  });
});
