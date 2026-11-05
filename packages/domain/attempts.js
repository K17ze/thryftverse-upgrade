'use strict';
function canonicalCommand(value) {
  if (Array.isArray(value)) return value.map(canonicalCommand);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonicalCommand(value[key])]));
  return value;
}
function commandFingerprint(value) {return JSON.stringify(canonicalCommand(value));}
function attemptStorageKey(owner,operation){return `thryft.attempt.v1:${encodeURIComponent(owner)}:${encodeURIComponent(operation)}`;}
function readAttempt(storage,owner,operation) {
  const raw=storage.getItem(attemptStorageKey(owner,operation));
  if(!raw)return null;
  const attempt=JSON.parse(raw);
  if(attempt.owner!==owner||attempt.operation!==operation||typeof attempt.key!=='string'||!attempt.key||attempt.fingerprint!==commandFingerprint(attempt.command))throw new Error('Stored operation is invalid; recovery is required.');
  return attempt;
}
async function executeRecoverableCommand({storage,owner,operation,command,newKey,lookup,submit,isCurrent=()=>true}) {
  if(!owner)throw new Error('Sign in before starting this operation.');
  const storageKey=attemptStorageKey(owner,operation);
  let attempt=readAttempt(storage,owner,operation);
  if(attempt&&attempt.fingerprint!==commandFingerprint(command))throw new Error('Resolve the previous operation before changing its details.');
  if(!attempt){
    attempt={owner,operation,key:newKey(),fingerprint:commandFingerprint(command),command};
    // A failed durable write must prevent the network mutation.
    storage.setItem(storageKey,JSON.stringify(attempt));
    if(storage.getItem(storageKey)!==JSON.stringify(attempt))throw new Error('Could not persist operation recovery.');
  }
  const result=(await lookup(attempt.key))??(isCurrent()?await submit(attempt.key,attempt.command):null);
  if(!isCurrent())throw new Error('Your account changed. The operation will be reconciled when you return.');
  if(result==null)throw new Error('The operation result could not be confirmed.');
  // Do not clear a newer command that another tab has persisted meanwhile.
  if(readAttempt(storage,owner,operation)?.key===attempt.key)storage.removeItem(storageKey);
  return result;
}
exports.commandFingerprint=commandFingerprint;
exports.attemptStorageKey=attemptStorageKey;
exports.readAttempt=readAttempt;
exports.executeRecoverableCommand=executeRecoverableCommand;
