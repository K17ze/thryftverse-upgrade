export type TransferCommand = {
  beneficiaryId:string;
  quoteId?:string;
  sourceCurrency?:string;
  sourceAmountMinor?:string;
  idempotencyKey:string;
  /** Migration 433 — the durable attempt must carry the memo too: a resume
   *  after a dropped response replays the SAME write, memo included, or the
   *  recovered transfer would differ from the one the sender reviewed. */
  memo?:string;
};
export interface AsyncKeyValueStorage {getItem(key:string):Promise<string|null>;setItem(key:string,value:string):Promise<void>;removeItem(key:string):Promise<void>;}
export const transferAttemptKey=(owner:string)=>`thryft.transfer.attempt.v1:${owner}`;
export function parseTransferCommand(value:unknown):TransferCommand {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Saved transfer recovery is invalid.');
  const command=value as Record<string,unknown>;
  if(typeof command.beneficiaryId!=='string'||!command.beneficiaryId||typeof command.idempotencyKey!=='string'||!command.idempotencyKey)throw new Error('Saved transfer recovery is invalid.');
  const hasQuote=typeof command.quoteId==='string'&&!!command.quoteId;
  const hasAmount=typeof command.sourceCurrency==='string'&&!!command.sourceCurrency&&typeof command.sourceAmountMinor==='string'&&/^\d+$/.test(command.sourceAmountMinor);
  if(hasQuote===hasAmount)throw new Error('Saved transfer recovery is invalid.');
  const allowed=new Set(['beneficiaryId','quoteId','sourceCurrency','sourceAmountMinor','idempotencyKey','memo']);
  if(Object.keys(command).some(k=>!allowed.has(k)))throw new Error('Saved transfer recovery is invalid.');
  // The memo rides the recovered command like every other field — when present
  // it must be the string the sender reviewed (an empty memo is no memo: the
  // screen drops it before the command is built).
  if(command.memo!==undefined&&typeof command.memo!=='string')throw new Error('Saved transfer recovery is invalid.');
  return Object.freeze({...command}) as TransferCommand;
}
export async function readTransferAttempt(storage:AsyncKeyValueStorage,owner:string):Promise<TransferCommand|null>{
  const raw=await storage.getItem(transferAttemptKey(owner));if(!raw)return null;
  let value:unknown;try{value=JSON.parse(raw);}catch{throw new Error('Saved transfer recovery is invalid.');}
  if(!value||typeof value!=='object'||(value as any).owner!==owner)throw new Error('Saved transfer recovery is invalid.');
  return parseTransferCommand((value as any).command);
}
export async function persistTransferAttempt(storage:AsyncKeyValueStorage,owner:string,command:TransferCommand):Promise<void>{
  const safe=parseTransferCommand(command);const key=transferAttemptKey(owner);const serialized=JSON.stringify({owner,command:safe});
  await storage.setItem(key,serialized);
  if(await storage.getItem(key)!==serialized)throw new Error('Could not save transfer recovery.');
}
export async function clearTransferAttempt(storage:AsyncKeyValueStorage,owner:string):Promise<void>{await storage.removeItem(transferAttemptKey(owner));}
/** Only a server-declared, transactional 4xx rejection proves no transfer was committed. */
export function isDefinitiveTransferRejection(error:unknown):boolean {
  const e=error as {status?:unknown;details?:unknown};
  if(typeof e?.status!=='number'||e.status<400||e.status>=500)return false;
  const details=e.details as {code?:unknown}|undefined;
  return typeof details?.code==='string'&&['FX_QUOTE_EXPIRED','FX_QUOTE_NOT_OPEN','WALLET_INSUFFICIENT_BALANCE','BENEFICIARY_NOT_FOUND','TRANSFER_CURRENCY_MISMATCH','TRANSFER_AMOUNT_REQUIRED','WALLET_CAPABILITY_DENIED','FX_RATE_UNAVAILABLE'].includes(details.code);
}
