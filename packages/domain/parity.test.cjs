const {test} = require('node:test');
const assert = require('node:assert/strict');
const {orderedMembers, moveMember, hydrateOrderedMembers} = require('./collectionOrder');
const {parseTemplateFields, normaliseTemplateFields, parseListingTemplate} = require('../contracts/listingTemplates');
const {decimalToMinor}=require('./fiatMoney');
test('money authoring preserves integer precision and rejects unsupported fractional digits',()=>{
  assert.equal(decimalToMinor('9007199254740993.01','GBP'),'900719925474099301');
  assert.equal(decimalToMinor('12','JPY'),'12');assert.equal(decimalToMinor('1.234','KWD'),'1234');
  assert.throws(()=>decimalToMinor('1.001','GBP'));assert.throws(()=>decimalToMinor('-1','GBP'));assert.throws(()=>decimalToMinor('1e6','GBP'));
});
test('template schema rejects item identity/media and validates type/size on every consumer', () => {
  for (const value of [{title:'not reusable'}, {photos:['private.jpg']}, {tags:[1]}, {brand:'x'.repeat(81)}]) assert.throws(() => parseTemplateFields(value));
  assert.deepEqual(parseTemplateFields({brand:'Acme', tags:['vintage']}), {brand:'Acme', tags:['vintage']});
});
test('legacy template projection never changes title or media', () => {
  const fields = normaliseTemplateFields({title:'private', photos:['private.jpg'], brand:'Acme'});
  assert.equal(fields.brand, 'Acme');
  assert.ok(!('title' in fields)); assert.ok(!('photos' in fields));
  const draft = {title:'Current item', photos:['current.jpg'], ...fields};
  assert.equal(draft.title,'Current item'); assert.deepEqual(draft.photos,['current.jpg']);
});
test('template wire rejects malformed successful responses', () => {
  assert.throws(() => parseListingTemplate({id:'t', name:'T', fields:{}}));
  assert.equal(parseListingTemplate({id:'t',name:'T',fields:{},useCount:0,lastUsedAt:null,createdAt:'now',updatedAt:'now'}).id,'t');
});
test('membership ordering follows stored IDs independent of feed order', () => {
  assert.deepEqual(orderedMembers(['b','a'],[{id:'a'},{id:'b'},{id:'other'}]).map(x=>x.id),['b','a']);
  assert.deepEqual(moveMember(['a','b','c'],'c',-1),['a','c','b']);
  assert.deepEqual(moveMember(['a','b'],'a',-1),['a','b']);
});
test('missing members hydrate with bounded fanout and explicit unavailable IDs', async () => {
  let active=0, peak=0;
  const result = await hydrateOrderedMembers(['c','b','a','missing'],[{id:'a'}],async id=>{
    active++; peak=Math.max(peak,active); await new Promise(resolve=>setTimeout(resolve,2)); active--;
    if(id==='missing')throw Error('404'); return {id};
  },2);
  assert.deepEqual(result.items.map(x=>x.id),['c','b','a']);
  assert.deepEqual(result.unavailableIds,['missing']); assert.equal(peak,2);
});
test('cancelled collection hydration rejects instead of caching aborted members as unavailable', async () => {
  const controller = new AbortController();
  let release;
  const pending = hydrateOrderedMembers(['a','b'],[],id=>new Promise(resolve=>{release=()=>resolve({id});}),1,controller.signal);
  await new Promise(resolve=>setImmediate(resolve));
  controller.abort();release();
  await assert.rejects(pending,{name:'AbortError'});
});
