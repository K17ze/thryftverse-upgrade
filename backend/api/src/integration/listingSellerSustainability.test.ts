import assert from 'node:assert/strict';
import {after, before, describe, it} from 'node:test';
import {Pool} from 'pg';
import {parseSellerSustainabilityTags} from '../../../../packages/contracts/sustainabilityTags.js';
import {parseTemplateFields} from '../../../../packages/contracts/listingTemplates.js';
import {listingPatchSchema} from '../lib/listingPatch.js';

const databaseUrl=process.env.DATABASE_URL;
const pool=databaseUrl?new Pool({connectionString:databaseUrl,max:1}):null;
const suffix=`${Date.now()}_${Math.floor(Math.random()*1_000_000)}`;
const userId=`seller_tags_user_${suffix}`;
const listingId=`seller_tags_listing_${suffix}`;

describe('seller-declared sustainability tags on migrated listing schema',()=>{
  before(async()=>{
    if(!pool)return;
    await pool.query('INSERT INTO users(id,username) VALUES($1,$2)',[userId,`seller_tags_${suffix}`]);
    const template=parseTemplateFields({sustainabilityTags:['vintage','upcycled']});
    assert.deepEqual(template,{sustainabilityTags:['vintage','upcycled']});
    assert.throws(()=>parseTemplateFields({sustainabilityTags:['vintage'],title:'must not escape into template'}),/Unsupported template field/);
    await pool.query(`INSERT INTO listings(id,seller_id,title,description,price_gbp,status,sustainability_tags,sustainability_grade)
      VALUES($1,$2,'Vintage coat','Seller-declared sustainability contract',25,'active',$3::text[],'B')`,[listingId,userId,parseSellerSustainabilityTags(template.sustainabilityTags)]);
  });
  after(async()=>{
    if(!pool)return;
    await pool.query('DELETE FROM users WHERE id=$1',[userId]);
    await pool.end();
  });
  it('persists and reads seller tags independently from verified sustainability grade', {skip:!pool&&'set DATABASE_URL to a migrated isolated PostgreSQL database'},async()=>{
    const result=await pool!.query('SELECT sustainability_tags,sustainability_grade FROM listings WHERE id=$1',[listingId]);
    assert.deepEqual(result.rows[0].sustainability_tags,['vintage','upcycled']);
    assert.equal(result.rows[0].sustainability_grade,'B');
    await pool!.query('UPDATE listings SET sustainability_tags=$2::text[] WHERE id=$1',[listingId,parseSellerSustainabilityTags(['pre-loved'])]);
    const readback=await pool!.query('SELECT sustainability_tags,sustainability_grade FROM listings WHERE id=$1',[listingId]);
    assert.deepEqual(readback.rows[0].sustainability_tags,['pre-loved']);
    assert.equal(readback.rows[0].sustainability_grade,'B','editing seller declarations must not mutate platform grade');
  });
  it('rejects values outside the actual product taxonomy at the shared API boundary',()=>{
    assert.deepEqual(parseSellerSustainabilityTags(['plastic-free-packaging']),['plastic-free-packaging']);
    assert.throws(()=>parseSellerSustainabilityTags(['carbon-neutral-certified']),/Unsupported seller sustainability tag/);
    assert.deepEqual(listingPatchSchema.parse({sustainabilityTags:['vintage']}).sustainabilityTags,['vintage']);
    assert.throws(()=>listingPatchSchema.parse({sustainabilityTags:['carbon-neutral-certified']}));
  });
});
