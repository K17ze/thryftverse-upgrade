import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import {Pool} from 'pg';
import {registerMoodboardRoutes} from '../routes/moodboards.js';
import {closeRedisClient} from '../lib/redisClient.js';

test('migrated board commands preserve identity, permissions, revision conflicts and concurrent replay', {skip:process.env.SKIP_INTEGRATION==='true',timeout:30_000},async()=>{
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  const owner=`mood-owner-${randomUUID()}`,other=`mood-other-${randomUUID()}`;
  const app=Fastify();let boardId:string|undefined;
  app.addHook('preHandler',async request=>{request.authUser={userId:String(request.headers['x-test-user']??owner),role:'user',sessionId:'test'} as never;});
  registerMoodboardRoutes({app,db,resolveAuthenticatedUserId:request=>request.authUser!.userId,ensureUserExists:async()=>{},createApiError:(code,message)=>Object.assign(new Error(message),{code})});
  try{
    await db.query('INSERT INTO users(id,username) VALUES($1,$1),($2,$2)',[owner,other]);
    const created=await app.inject({method:'POST',url:'/moodboards',payload:{title:'Original',visibility:'private',creationKey:randomUUID()}});
    boardId=created.json().id;assert.equal(created.statusCode,200,created.body);
    assert.ok(boardId);
    const key=randomUUID(),command={clientOperationId:key,baseRevision:0,type:'board.rename',payload:{title:'Renamed'}};
    const [first,second]=await Promise.all([1,2].map(()=>app.inject({method:'POST',url:`/moodboards/${boardId}/operations`,payload:command})));
    assert.deepEqual([first.json().outcome,second.json().outcome].sort(),['applied','duplicate']);
    const modified=await app.inject({method:'POST',url:`/moodboards/${boardId}/operations`,payload:{...command,payload:{title:'Different'}}});
    assert.equal(modified.statusCode,409,modified.body);assert.equal(modified.json().code,'OPERATION_KEY_REUSED');
    const forbidden=await app.inject({method:'POST',url:`/moodboards/${boardId}/operations`,headers:{'x-test-user':other},payload:command});
    assert.equal(forbidden.statusCode,403,forbidden.body);
    const stale=await app.inject({method:'POST',url:`/moodboards/${boardId}/operations`,payload:{...command,clientOperationId:randomUUID(),payload:{title:'Stale'}}});
    assert.equal(stale.statusCode,200);assert.equal(stale.json().outcome,'conflict');assert.equal(stale.json().currentRevision,1);
    const stored=await db.query('SELECT title,revision FROM moodboards WHERE id=$1',[boardId]);
    assert.equal(stored.rows[0].title,'Renamed');assert.equal(Number(stored.rows[0].revision),1);
    const meta={clientOperationId:randomUUID(),baseRevision:1,type:'board.update',payload:{title:'Atomic title',theme:'theme-slate',visibility:'public',description:'All fields together'}};
    const updated=await app.inject({method:'POST',url:`/moodboards/${boardId}/operations`,payload:meta});assert.equal(updated.statusCode,200,updated.body);assert.equal(updated.json().outcome,'applied');
    const allFields=await db.query('SELECT title,theme,visibility,description,revision FROM moodboards WHERE id=$1',[boardId]);
    assert.deepEqual([allFields.rows[0].title,allFields.rows[0].theme,allFields.rows[0].visibility,allFields.rows[0].description,Number(allFields.rows[0].revision)],['Atomic title','theme-slate','public','All fields together',2]);
    const ops=await db.query('SELECT COUNT(*)::integer AS n FROM moodboard_operations WHERE board_id=$1',[boardId]);assert.equal(ops.rows[0].n,2);
  }finally{
    await app.close();
    if(boardId)await db.query('DELETE FROM moodboards WHERE id=$1',[boardId]);
    await db.query('DELETE FROM users WHERE id=ANY($1)',[[owner,other]]);
    await db.end();await closeRedisClient();
  }
});
