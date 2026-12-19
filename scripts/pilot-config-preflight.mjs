// Credential-free release preparation gate. Feed the existing canonical config
// from the private preparation process on stdin BEFORE uploading it. Never copy
// Worker secrets into public CI. No network, output values, files or deploy.
import {readPilotConfig} from '../apps/api/src/auth/pilot-readiness.ts';
let size=0;const chunks=[];
try{
 for await(const chunk of process.stdin){size+=chunk.length;if(size>4096)throw Error('unavailable');chunks.push(chunk);}
 // Keep a leading BOM visible to the exact Worker parser. Wrangler secret put
 // trims trailing whitespace, not a leading BOM; never approve altered bytes.
 const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks));
 if(!readPilotConfig(raw,Date.now()))throw Error('unavailable');
 console.log('PILOT_CONFIG_READY');
}catch{console.error('PILOT_CONFIG_UNAVAILABLE');process.exitCode=1;}
