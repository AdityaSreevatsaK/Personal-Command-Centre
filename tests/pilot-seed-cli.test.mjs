import test from 'node:test';
import a from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseVerifiedSubject} from '../scripts/pilot-seed.mjs';
const issuer='https://huggingface.co',subject='synthetic-subject';
const canonical=JSON.stringify({issuer,subject});
test('canonical identity bytes only: reject duplicate keys, BOM, UTF-8, order and extras',()=>{
 a.equal(parseVerifiedSubject(Buffer.from(canonical)),subject);
 for(const x of [canonical+'\n',JSON.stringify({subject,issuer}),canonical.replace('"subject":','"subject":"duplicate","subject":'),JSON.stringify({issuer,subject,token:'synthetic'}),'\ufeff'+canonical])a.throws(()=>parseVerifiedSubject(Buffer.from(x)));
 a.throws(()=>parseVerifiedSubject(Uint8Array.of(0xff)));
});
test('CLI rejects nonprivate, existing, symlink and repository output paths',t=>{
 const dir=mkdtempSync(join(tmpdir(),'pcc-seed-cli-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const local=join(dir,'private');mkdirSync(local,{mode:0o700});const input=join(local,'subject.json');writeFileSync(input,canonical,{mode:0o600});
 const script=fileURLToPath(new URL('../scripts/pilot-seed.mjs',import.meta.url));
 const call=(i,o)=>spawnSync(process.execPath,[script,'seed-disabled',i,o],{encoding:'utf8'});
 const output=join(local,'seed.sql'),ok=call(input,output);a.equal(ok.status,0);a.ok(!ok.stdout.includes(subject));a.ok(readFileSync(output,'utf8').includes('auth_owner_authority'));
 a.equal(call(input,output).status,1);
 const bad=join(local,'bad.json');writeFileSync(bad,canonical+'\n',{mode:0o600});a.equal(call(bad,join(local,'bad.sql')).status,1);
 if(process.platform!=='win32'){const shared=join(dir,'shared');mkdirSync(shared,{mode:0o755});a.equal(call(input,join(shared,'bad.sql')).status,1);const link=join(local,'link.json');symlinkSync(input,link);a.equal(call(link,join(local,'bad2.sql')).status,1);}
 a.equal(call(input,fileURLToPath(new URL('../pcc-test-must-not-write.sql',import.meta.url))).status,1);
});
