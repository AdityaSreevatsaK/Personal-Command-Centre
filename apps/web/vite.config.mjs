import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
// Adds the service worker of the offline app to the build, with the list of files it keeps.
const WORKER='assets/offline-worker.js',MARK='__OFFLINE_RELEASE__';
// Public files with fixed names that the app needs to open. The large pictures stay out.
const FIXED=['taiyou-sun-dark.webp','taiyou-sun-light.webp','taiyou-favicon-transparent-dark.svg','taiyou-favicon-transparent-light.svg','taiyou.webmanifest'];
const here=path=>fileURLToPath(new URL(path,import.meta.url)),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// A build of its own makes one plain script. Built with the app it would share files with it and need imports.
async function workerCode(){
 const built=await build({configFile:false,logLevel:'silent',build:{write:false,rolldownOptions:{input:here('src/offline/worker.ts'),output:{format:'iife'}}}});
 const code=built.output?.length===1?built.output[0].code:'';if(code.split(MARK).length!==2)throw Error('The offline worker could not be built.');
 return code;
}
const offlineApp={
 name:'taiyou-offline-app',apply:'build',enforce:'post',
 generateBundle:{order:'post',async handler(_options,bundle){
  const html=bundle['index.html'];if(!html)throw Error('The offline page could not be found.');
  const files={};
  for(const item of Object.values(bundle))if(/^assets\/[^/]+\.(?:js|css)$/.test(item.fileName))files['/'+item.fileName]=sha(item.type==='chunk'?item.code:item.source);
  for(const name of FIXED)files['/assets/'+name]=sha(readFileSync(here('public/assets/'+name)));
  const page=String(html.source).replace('<html lang="en">','<html lang="en" data-offline>');
  if(page===String(html.source))throw Error('The offline page could not be marked.');
  const release=JSON.stringify({version:sha(page+JSON.stringify(files)).slice(0,16),page,files}),code=await workerCode();
  this.emitFile({type:'asset',fileName:WORKER,source:code.replace(MARK,()=>release)});
 }}
};
export default {plugins:[offlineApp]};
