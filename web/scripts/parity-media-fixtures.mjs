import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
const apiRequire=createRequire(new URL('../../backend/api/package.json',import.meta.url));
const ffmpeg=apiRequire('ffmpeg-static');
if(!ffmpeg)throw Error('Bundled FFmpeg is unavailable');
const output=path.resolve('../frontend/dist/parity-media');
await mkdir(output,{recursive:true});
const render=async(name,args)=>new Promise((resolve,reject)=>{
  const child=spawn(ffmpeg,['-hide_banner','-loglevel','error','-y',...args,path.join(output,name)],{windowsHide:true});
  let stderr='';child.stderr.on('data',data=>{stderr=(stderr+data.toString()).slice(-4000);});
  child.once('error',reject);child.once('close',code=>code===0?resolve():reject(Error(`${name}: ${stderr}`)));
});
for(const [name,color,duration,frequency]of[['clip-one.mp4','red','1.5','440'],['clip-two.mp4','blue','1.2','660']]){
  await render(name,['-f','lavfi','-i',`color=c=${color}:s=320x240:r=24`,'-f','lavfi','-i',`sine=frequency=${frequency}:sample_rate=48000`,'-t',duration,'-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest','-movflags','+faststart']);
}
// Valid AAC/M4A matches the server's audio policy; WAV/MP3 are not offered.
await render('music.m4a',['-f','lavfi','-i','sine=frequency=880:sample_rate=48000','-t','4','-c:a','aac','-b:a','96k']);
// A real lossless noisy clip crosses the 24 MiB browser multipart threshold,
// while remaining within the default 100 MiB video and 60-second clip limits.
await render('clip-large.mp4',['-f','lavfi','-i','nullsrc=s=640x480:r=30,geq=random(1)*255:128:128','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','5','-c:v','libx264','-preset','ultrafast','-qp','0','-pix_fmt','yuv420p','-c:a','aac','-shortest','-movflags','+faststart']);
const large=await stat(path.join(output,'clip-large.mp4'));
if(large.size<=24*1024*1024||large.size>100*1024*1024)throw Error(`Multipart fixture size outside the supported test range: ${large.size}`);
console.log(JSON.stringify({output,multipartVideoBytes:large.size,audio:'music.m4a'},null,2));
