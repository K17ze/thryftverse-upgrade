const {test}=require('node:test');
const assert=require('node:assert/strict');
const {executeRecoverableCommand,readAttempt}=require('./attempts');
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
test('lost response reconciles exact creation without a second submission after remount',async()=>{
  const store=storage();let calls=0,committed=null,keys=0;
  const options={storage:store,owner:'a',operation:'create',command:{title:'Board'},newKey:()=>`k${++keys}`,lookup:async key=>committed?.key===key?committed:null,submit:async key=>{calls++;committed={id:'board',key};throw Error('lost response');}};
  await assert.rejects(executeRecoverableCommand(options),/lost response/);
  assert.equal(readAttempt(store,'a','create').key,'k1');
  const recovered=await executeRecoverableCommand(options);
  assert.equal(recovered.id,'board');assert.equal(calls,1);assert.equal(keys,1);assert.equal(readAttempt(store,'a','create'),null);
});
test('committed creator publication survives remount with its original revision and document hash',async()=>{
  const store=storage();let submissions=0,keys=0,committed=null;
  const authored={document:{id:'native_doc',serverVersion:9,documentHash:'sha256-native-head',version:4,type:'poster',
    pages:[{id:'p1',durationMs:4200,layers:[{id:'unknown_native',type:'shader',payload:{extension:{v:3}}}]}]},
    documentHash:'sha256-native-head'};
  const createOptions=()=>({storage:store,owner:'creator-1',operation:'creator-publication:native_doc',command:authored,
    newKey:()=>`publication-${++keys}`,
    lookup:async key=>committed?.key===key?committed.result:null,
    submit:async(key,command)=>{submissions++;assert.equal(command.document.serverVersion,9);assert.equal(command.documentHash,'sha256-native-head');
      committed={key,result:{publicationId:'pub-1',revisionNumber:5,targetId:'story-1'}};throw Error('response lost after commit');}});
  await assert.rejects(executeRecoverableCommand(createOptions()),/response lost/);
  // A new component instance recovers the persisted command even if the live
  // editor has since loaded a different version. It discovers the commit by
  // the exact idempotency key and does not submit a duplicate publication.
  const freshInstance=createOptions();freshInstance.command={...authored,document:{...authored.document,serverVersion:10,documentHash:'sha256-new-head'}};
  const recovered=await executeRecoverableCommand({...freshInstance,command:readAttempt(store,'creator-1','creator-publication:native_doc').command});
  assert.equal(recovered.publicationId,'pub-1');assert.equal(submissions,1);assert.equal(readAttempt(store,'creator-1','creator-publication:native_doc'),null);
});
test('ambiguous lookup prevents fresh submission and immutable payload cannot change',async()=>{
  const store=storage();let submits=0;
  const options={storage:store,owner:'a',operation:'create',command:{title:'A'},newKey:()=>`key`,lookup:async()=>{throw Error('offline');},submit:async()=>{submits++;return {id:'x'};}};
  await assert.rejects(executeRecoverableCommand(options),/offline/);
  await assert.rejects(executeRecoverableCommand({...options,command:{title:'B'}}),/previous operation/);
  assert.equal(submits,0);
});
test('unavailable persistence and account transitions never create a new command',async()=>{
  let submits=0;
  const options={owner:'a',operation:'create',command:{},newKey:()=>`key`,lookup:async()=>null,submit:async()=>{submits++;return {};}};
  await assert.rejects(executeRecoverableCommand({...options,storage:{...storage(),setItem:()=>{throw Error('quota');}}}),/quota/);
  await assert.rejects(executeRecoverableCommand({...options,storage:storage(),isCurrent:()=>false}),/account changed/);
  assert.equal(submits,0);
});
