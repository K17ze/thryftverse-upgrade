export interface DurableStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void;}
export interface CommandAttempt<T> {owner:string;operation:string;key:string;fingerprint:string;command:T;}
export function commandFingerprint(value:unknown):string;
export function attemptStorageKey(owner:string,operation:string):string;
export function readAttempt<T>(storage:DurableStorage,owner:string,operation:string):CommandAttempt<T>|null;
export function executeRecoverableCommand<T,R>(options:{storage:DurableStorage;owner:string;operation:string;command:T;newKey:()=>string;lookup:(key:string)=>Promise<R|null>;submit:(key:string,command:T)=>Promise<R>;isCurrent?:()=>boolean}):Promise<R>;
