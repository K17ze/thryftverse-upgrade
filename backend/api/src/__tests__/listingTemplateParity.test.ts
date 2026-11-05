import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {ZodError} from 'zod';
import type {Pool} from 'pg';
import {registerListingTemplateRoutes} from '../routes/listingTemplates.js';
import {parseListingTemplate} from '../../../../packages/contracts/listingTemplates.js';
const row={id:'t',name:'Vintage',payload:{brand:'Brand',tags:['vintage']},use_count:0,last_used_at:null,created_at:'2026-10-30T00:00:00Z',updated_at:'2026-10-30T00:00:00Z'};
function harness(){
  const queries:Array<{sql:string;values:unknown[]}>=[];
  const pool={query:async(sql:string,values:unknown[]=[])=>{queries.push({sql,values});return {rows:[row],rowCount:1};}} as unknown as Pool;
  const app=Fastify();app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof ZodError?400:500).send({ok:false,error:error instanceof Error?error.message:'Request failed'}));
  registerListingTemplateRoutes({app,db:pool,readDb:pool,resolveAuthenticatedUserId:()=> 'owner'});
  return {app,queries};
}
test('real listing template serializer satisfies the shared browser/native contract and owner scope',async()=>{
  const {app,queries}=harness();try{
    const response=await app.inject({method:'GET',url:'/listing-templates'});
    assert.equal(response.statusCode,200);
    const body=response.json();assert.deepEqual(parseListingTemplate(body.templates[0]).fields,row.payload);
    assert.deepEqual(queries[0].values,['owner']);
  }finally{await app.close();}
});
test('real API rejects per-item fields before any database write',async()=>{
  const {app,queries}=harness();try{
    for(const fields of [{title:'Private item'},{photos:['private.jpg']},{tags:[1]},{brand:'x'.repeat(81)}]){
      const response=await app.inject({method:'POST',url:'/listing-templates',payload:{name:'Template',fields}});
      assert.equal(response.statusCode,400,response.body);
    }
    assert.equal(queries.length,0);
  }finally{await app.close();}
});
test('applying the saved template returns the same field vocabulary and immutable item exclusion',async()=>{
  const {app,queries}=harness();try{
    const response=await app.inject({method:'POST',url:'/listing-templates/t/apply'});
    assert.equal(response.statusCode,200);const template=parseListingTemplate(response.json().template);
    assert.equal(template.id,'t');assert.ok(!('photos' in template.fields));assert.deepEqual(queries[0].values,['t','owner']);
  }finally{await app.close();}
});
