// Shows which key a saved copy of PCC_PRIVATE_DATA_KEY is, without showing the key: type or
// paste the copy at the hidden prompt and compare the id with `keyId` from the planner's
// sealing address. It uses the app's own calculation, on this computer only, and stores nothing.
// Run it in PowerShell from the checkout: node scripts/pcc-private-key-id.mjs
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPrivateRecordBox} from '../apps/api/src/core/private-records.ts';
import {taskKeyId} from '../apps/api/src/core/task-content.ts';
const CANCEL='\u0003',ENTER=/[\r\n]/,ERASE=/[\b\u007f]/;
// Raw mode, so that the terminal never shows what is typed. Null when cancelled.
export function readHidden(input){
 return new Promise(resolve=>{
  let text='';
  const end=value=>{input.off('data',read);input.setRawMode(false);input.pause();resolve(value);};
  const read=chunk=>{for(const c of String(chunk)){
   if(c===CANCEL)return end(null);
   // A line break copied in front of the key is skipped: ending there would send the rest to the shell.
   if(ENTER.test(c)){if(text)return end(text);continue;}
   text=ERASE.test(c)?text.slice(0,-1):text+c;
  }};
  input.setRawMode(true);input.setEncoding('utf8');input.on('data',read);input.resume();
 });
}
export async function main(args,input,say){
 // An argument or a pipe would leave the key in the shell history or in a file.
 if(args.length||!input.isTTY){say('Run this without arguments in PowerShell or a terminal, and enter the key at the prompt.');return 1;}
 say('Saved key (hidden), then Enter:');
 const copy=await readHidden(input),box=copy===null?null:await createPrivateRecordBox(copy.trim());
 if(!box){say(copy===null?'Cancelled.':'Not a key: expected 64 characters, 0-9 and a-f only.');return 1;}
 say(await taskKeyId(box));return 0;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await main(process.argv.slice(2),process.stdin,text=>console.log(text));
