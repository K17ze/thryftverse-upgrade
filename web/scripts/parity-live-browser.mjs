import {chromium} from 'playwright';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const apiRequire=createRequire(new URL('../../backend/api/package.json',import.meta.url));
const {Pool}=apiRequire('pg'),jwt=apiRequire('jsonwebtoken');
const database=process.env.DATABASE_URL;
const databaseUrl=database?new URL(database):null;
if(!databaseUrl||databaseUrl.hostname!=='127.0.0.1'||!['55432','55440'].includes(databaseUrl.port)||databaseUrl.pathname!=='/thryft_parity_final'||databaseUrl.username!=='thryft_parity')throw Error('This test requires the explicitly isolated parity database.');
const pool=new Pool({connectionString:database});
const owner=`browser-parity-${randomUUID()}`,session=`parity-session-${randomUUID()}`;
const base=process.env.PARITY_BROWSER_BASE??'http://127.0.0.1:3101';
const api='http://127.0.0.1:4400/api/v1';
const output=path.resolve('../docs/audits/2026-10-29-feature-parity/implementation/browser-live');
await fs.mkdir(output,{recursive:true});
const records=[];let browser,currentPage;const browserErrors=[],requests=[];
try{
  await pool.query('INSERT INTO users(id,username,email) VALUES($1,$2,$3)',[owner,`parity_${randomUUID().slice(0,12)}`,`${owner}@example.invalid`]);
  await pool.query("INSERT INTO user_sessions(id,user_id,user_agent,ip_address) VALUES($1,$2,'local-parity-browser',NULL)",[session,owner]);
  const accessToken=jwt.sign({role:'user',sid:session,typ:'access'},process.env.AUTH_ACCESS_TOKEN_SECRET??'dev-only-access-secret-change-me',{subject:owner,audience:'thryftverse-app',issuer:'thryftverse-api',expiresIn:'1h'});
  const headers={Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'};
  const call=async(resource,body)=>{
    const response=await fetch(api+resource,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    const data=await response.json();if(!response.ok)throw Error(`${resource}: HTTP ${response.status} ${JSON.stringify(data)}`);return data;
  };
  const me=await call('/users/me');
  records.push({scenario:'real API authenticated identity',passed:JSON.stringify(me).includes(owner)});
  const claimKey=`visibility-${randomUUID()}`;
  const claimClient=await pool.connect();
  try{
    await claimClient.query('BEGIN');
    await claimClient.query('INSERT INTO wallet_idempotency_keys(user_id,operation,idempotency_key,request_hash,response_payload) VALUES($1,$2,$3,$4,$5::jsonb)',[owner,'convert_1ze_to_fiat',claimKey,'synthetic-visibility-fixture',JSON.stringify({conversion:{izeAmount:12.5,principalAmount:10,feeAmount:0.2,feeBps:200,netFiatAmount:9.8,rateUsed:0.8}})]);
    const pending=await call(`/wallet/1ze/${owner}/conversions/lookup-by-key/${claimKey}`);
    if(pending.status!=='processing')throw Error('An invisible in-flight conversion claim was incorrectly released for a fresh-key retry');
    await claimClient.query('COMMIT');
    const committed=await call(`/wallet/1ze/${owner}/conversions/lookup-by-key/${claimKey}`);
    if(committed.status!=='acknowledged'||committed.conversion?.izeAmount!==12.5)throw Error('The same conversion key did not resolve its committed receipt');
    records.push({scenario:'real PostgreSQL uncommitted claim stays unresolved; same-key lookup resolves after commit (synthetic receipt, no wallet debit)',passed:true});
  }finally{await claimClient.query('ROLLBACK').catch(()=>{});claimClient.release();}
  await call('/listing-templates',{name:'Browser parity template',fields:{brand:'ParityBrand',description:'Reusable description',category:'clothing',condition:'good',tags:['parity'],price:'12.50'}});
  try{browser=await chromium.launch({headless:true});}catch{browser=await chromium.launch({headless:true,channel:'msedge'});}
  const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
  await context.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  await context.addInitScript(auth=>{
    if(!sessionStorage.getItem('thryft.parity.session-seeded')){
      window.localStorage.setItem('thryftverse.auth.session.v1',JSON.stringify(auth));
      sessionStorage.setItem('thryft.parity.session-seeded','1');
    }
  },{accessToken,refreshToken:'isolated-test-not-refreshed',userId:owner});
  const page=await context.newPage(),errors=browserErrors;currentPage=page;
  page.on('response',response=>{if(response.url().startsWith(api))requests.push({url:response.url(),status:response.status()});});
  page.on('requestfailed',request=>requests.push({url:request.url(),failed:request.failure()?.errorText}));
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/onboarding',{waitUntil:'domcontentloaded',timeout:90_000});
  await page.waitForFunction(id=>window.localStorage.getItem('thryftverse.web.account-identity')===id,owner,{timeout:30_000});
  await page.evaluate(()=>sessionStorage.setItem('onboarding:return-to','/sell'));
  if(await page.getByRole('button',{name:/18 or older/}).isVisible()){
    await page.getByRole('button',{name:/18 or older/}).click();
    await page.getByRole('button',{name:'Skip',exact:true}).click();
    await page.waitForURL(url=>url.pathname==='/sell');
  }
  await page.getByRole('button',{name:/Start from a template/}).waitFor({timeout:30_000});
  await page.locator('#sell-field-title').fill('My item title stays');
  await page.getByRole('button',{name:/Start from a template/}).click();
  const item=page.locator('li').filter({hasText:'Browser parity template'});
  await item.getByRole('button',{name:'Apply',exact:true}).click();
  if(await page.locator('#sell-field-title').inputValue()!=='My item title stays')throw Error('Template replaced item identity');
  records.push({scenario:'real API template discovered/applied in browser; title preserved',passed:true});
  await page.screenshot({path:path.join(output,'sell-template.png'),fullPage:true});
  await page.goto(base+'/create',{waitUntil:'domcontentloaded',timeout:90_000});
  await page.getByRole('button',{name:/Start a layered story/}).click();
  await page.getByLabel('Title',{exact:true}).waitFor({timeout:30_000});
  await page.getByLabel('Title',{exact:true}).fill('Cross-device parity draft');
  if(process.env.PARITY_MEDIA_DIR){
    const mediaDir=path.resolve(process.env.PARITY_MEDIA_DIR);
    for(const [index,name] of ['clip-large.mp4','clip-two.mp4'].entries()){
      await page.getByTestId('creator-add-frame').setInputFiles(path.join(mediaDir,name));
      await page.getByRole('heading',{name:`Frames (${index+2})`,exact:true}).waitFor({timeout:90_000});
      await page.getByTestId('creator-add-frame').waitFor();
    }
    await page.getByTestId('creator-add-audio-track').setInputFiles(path.join(mediaDir,'music.m4a'));
    await page.getByText(/^music · Frame/).waitFor({timeout:90_000});
    records.push({scenario:'multipart video plus second clip and supported AAC audio through real storage receipts',passed:true});
  }
  await Promise.all([page.waitForResponse(response=>response.url().endsWith('/creator/documents')&&response.request().method()==='POST'&&response.status()===200),page.getByRole('button',{name:'Save document',exact:true}).click()]);
  const listing=await call('/creator/documents');
  const draft=listing.documents?.find(doc=>doc.metadata?.title==='Cross-device parity draft');
  if(!draft)throw Error('Canonical creator draft did not persist through the browser save');
  records.push({scenario:'browser creates and saves canonical draft; authoritative API readback',passed:true});
  if(process.env.PARITY_MEDIA_DIR){
    const mediaLayers=draft.pages?.flatMap(frame=>frame.layers??[]).filter(layer=>layer.type==='media')??[];
    if(mediaLayers.length!==2||mediaLayers.some(layer=>!layer.payload?.mediaFinalizationId))throw Error('Saved video frames lack canonical finalized upload receipts');
    if(process.env.PARITY_REVIEW_SYNTHETIC_MEDIA==='true'){
      const admin=`browser-parity-admin-${randomUUID()}`,adminSession=`parity-session-${randomUUID()}`;
      await pool.query("INSERT INTO users(id,username,email,role) VALUES($1,$2,$3,'admin')",[admin,`parity_admin_${randomUUID().slice(0,8)}`,`${admin}@example.invalid`]);
      await pool.query("INSERT INTO user_sessions(id,user_id,user_agent,ip_address) VALUES($1,$2,'local-parity-fixture-review',NULL)",[adminSession,admin]);
      const token=jwt.sign({role:'admin',sid:adminSession,typ:'access'},process.env.AUTH_ACCESS_TOKEN_SECRET??'dev-only-access-secret-change-me',{subject:admin,audience:'thryftverse-app',issuer:'thryftverse-api',expiresIn:'1h'});
      const ids=[...new Set(draft.pages.flatMap(frame=>frame.layers??[]).flatMap(layer=>[layer.payload?.mediaAssetId,layer.payload?.previewMediaAssetId]).filter(Boolean))];
      for(const id of ids){
        let ready=false;
        for(let attempt=0;attempt<180;attempt++){
          const {asset}=await call(`/media/assets/${encodeURIComponent(id)}/status`);
          if(asset.publishable){ready=true;break;}
          if(asset.status==='moderation_pending'){
            const review=await fetch(api+`/moderation/review/${encodeURIComponent(id)}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({decision:'approve',reason:'Explicit isolated review of generated noise/red/blue video and AAC fixtures; no user media. Antivirus scanning is not verified by this test.'})});
            if(!review.ok)throw Error(`Synthetic fixture review: HTTP ${review.status} ${await review.text()}`);
          }else if(asset.mediaStatus==='error')throw Error(`Media processing failed: ${JSON.stringify(asset.failure)}`);
          await new Promise(resolve=>setTimeout(resolve,1000));
        }
        if(!ready)throw Error('Real media processing did not finish within the bounded fixture wait');
      }
      records.push({scenario:'real ingest/transcode plus explicit admin review of generated synthetic fixtures through the existing API (AV scanning unverified)',passed:true,assetCount:ids.length});
    }
    const [exportResponse]=await Promise.all([page.waitForResponse(response=>response.url().includes(`/creator/documents/${draft.id}/exports?format=video`),{timeout:180_000}),page.getByTestId('creator-export-video').click()]);
    if(!exportResponse.ok())throw Error(`Video export: HTTP ${exportResponse.status()} ${await exportResponse.text()}`);
    const link=page.getByTestId('creator-download-video');
    await link.waitFor({timeout:180_000});
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()]);
    const artifact=path.join(output,'creator-sequence.mp4');
    await download.saveAs(artifact);
    const {stdout}=await promisify(execFile)(apiRequire('ffprobe-static').path,['-v','error','-show_format','-show_streams','-of','json',artifact]);
    const probe=JSON.parse(stdout);
    if(!probe.streams.some(stream=>stream.codec_type==='video')||!probe.streams.some(stream=>stream.codec_type==='audio')||Number(probe.format.duration)<2)throw Error('Export did not contain the stitched video/audio artifact');
    records.push({scenario:'saved-document video preview and MP4 download; independent ffprobe video/audio verification',passed:true,durationSeconds:Number(probe.format.duration),bytes:Number(probe.format.size)});
  }
  await page.screenshot({path:path.join(output,'creator-draft.png'),fullPage:true});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:/Cross-device parity draft/}).first().click();
  await page.getByLabel('Title',{exact:true}).waitFor();
  if(await page.getByLabel('Title',{exact:true}).inputValue()!=='Cross-device parity draft')throw Error('Saved creator draft did not resume');
  records.push({scenario:'creator draft survives reload and resumes from server inventory',passed:true});
  for(const resource of ['/co-own/statements','/co-own/recurring','/returns','/support','/settings/security','/wallet/send']){
    const response=await page.goto(base+resource,{waitUntil:'domcontentloaded',timeout:90_000});
    records.push({scenario:`authenticated live route ${resource}`,passed:response?.status()===200,headings:await page.locator('h1,h2').allTextContents()});
  }
  // Exercise the mounted identity provider, not only the HTTP token store.
  const otherOwner=`browser-parity-${randomUUID()}`,otherSession=`parity-session-${randomUUID()}`;
  await pool.query('INSERT INTO users(id,username,email) VALUES($1,$2,$3)',[otherOwner,`parity_${randomUUID().slice(0,12)}`,`${otherOwner}@example.invalid`]);
  await pool.query("INSERT INTO user_sessions(id,user_id,user_agent,ip_address) VALUES($1,$2,'local-parity-browser',NULL)",[otherSession,otherOwner]);
  const otherToken=jwt.sign({role:'user',sid:otherSession,typ:'access'},process.env.AUTH_ACCESS_TOKEN_SECRET??'dev-only-access-secret-change-me',{subject:otherOwner,audience:'thryftverse-app',issuer:'thryftverse-api',expiresIn:'1h'});
  const otherTab=await context.newPage();
  await otherTab.goto(base+'/',{waitUntil:'domcontentloaded'});
  await otherTab.evaluate(auth=>localStorage.setItem('thryftverse.auth.session.v1',JSON.stringify(auth)),{accessToken:otherToken,refreshToken:'isolated-test-not-refreshed',userId:otherOwner});
  await page.waitForFunction(id=>localStorage.getItem('thryftverse.web.account-identity')===id,otherOwner,{timeout:30_000});
  await otherTab.evaluate(()=>localStorage.removeItem('thryftverse.auth.session.v1'));
  await page.waitForFunction(()=>localStorage.getItem('thryftverse.web.account-identity')===null,{timeout:30_000});
  await page.goto(base+'/create',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Sign in',exact:true}).waitFor();
  records.push({scenario:'mounted browser session changes identity and clears to guest after another tab changes/removes credentials',passed:true});
  await otherTab.close();
  if(errors.length)throw Error(`Browser exceptions: ${errors.join(' | ')}`);
  await context.close();
}catch(error){
  if(currentPage){await currentPage.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});await fs.writeFile(path.join(output,'failure-body.txt'),await currentPage.locator('body').innerText().catch(()=>''));}
  records.push({scenario:'live browser verification',passed:false,error:error.stack??String(error),browserErrors,requests});process.exitCode=1;
}
finally{
  if(browser)await browser.close();
  // Test users/data stay isolated in an ephemeral container until final
  // cleanup; no production account or external messaging is involved.
  await pool.end();
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify({base,owner,records},null,2)+'\n');
  console.log(JSON.stringify({scenarios:records.length,failed:records.filter(record=>!record.passed)},null,2));
}
