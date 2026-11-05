import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
const base=process.env.PARITY_BROWSER_BASE??'http://127.0.0.1:3100';
const output=path.resolve('../docs/audits/2026-10-29-feature-parity/implementation/browser');
await fs.mkdir(output,{recursive:true});
let browser;
try{browser=await chromium.launch({headless:true});}
catch{browser=await chromium.launch({headless:true,channel:'msedge'});}
const paths=['/','/co-own','/co-own/statements','/co-own/recurring','/co-own/portfolio','/co-own/pools/create','/returns','/support','/settings/security','/settings/security/recovery','/settings/notifications','/settings/payments','/settings/data','/wallet/send','/wallet/convert','/sell','/create','/agents','/inbox'];
const records=[];
try{
  const context=await browser.newContext({viewport:{width:1365,height:920},reducedMotion:'reduce'});
  // Local smoke checks must not invoke production analytics/providers.
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return ['127.0.0.1','localhost'].includes(url.hostname)?route.continue():route.abort();
  });
  for(const pathname of paths){
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const response=await page.goto(base+pathname,{waitUntil:'networkidle',timeout:60_000});
    const text=await page.locator('body').innerText();
    const record={path:pathname,status:response?.status(),headings:await page.locator('h1,h2').allTextContents(),errors,bodyLength:text.length,mode:'fixture',verified:'Page render only; live mutation/provider completion requires separate scenarios'};
    if(record.status!==200||errors.length||/Application error: a client-side exception/i.test(text))record.failed=true;
    if(['/co-own','/co-own/pools/create','/sell','/support'].includes(pathname))await page.screenshot({path:path.join(output,(pathname.replaceAll('/','-')||'home')+'.png'),fullPage:true});
    records.push(record);await page.close();
  }
  const mobile=await context.newPage();
  await mobile.setViewportSize({width:390,height:844});
  const errors=[];mobile.on('pageerror',error=>errors.push(error.message));
  await mobile.goto(base+'/co-own',{waitUntil:'networkidle'});
  const overflow=await mobile.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
  records.push({path:'/co-own',viewport:'390x844',mode:'fixture',errors,horizontalOverflow:overflow,failed:errors.length>0||overflow});
  await mobile.screenshot({path:path.join(output,'mobile-co-own.png'),fullPage:true});
  await mobile.close();await context.close();
}finally{await browser.close();}
await fs.writeFile(path.join(output,'smoke.json'),JSON.stringify({base,records},null,2)+'\n');
console.log(JSON.stringify({pages:records.length,failed:records.filter(record=>record.failed)},null,2));
if(records.some(record=>record.failed))process.exitCode=1;
