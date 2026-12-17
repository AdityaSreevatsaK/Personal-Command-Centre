import test from 'node:test';
import a from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,lstatSync,existsSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {privateIdentityOutput,writeVerifiedSubject} from '../scripts/pilot-owner-bootstrap.mjs';
const identity={issuer:'https://huggingface.co',subject:'synthetic-subject'};
test('private bootstrap destination inside checkout denied before OAuth and at write',t=>{
 const repo=fileURLToPath(new URL('../',import.meta.url)),dir=mkdtempSync(join(repo,'synthetic-private-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const output=join(dir,'subject.json');a.throws(()=>privateIdentityOutput(output),/outside repository/);a.throws(()=>writeVerifiedSubject(identity,output),/outside repository/);a.equal(existsSync(output),false);
});
test('approved local output preflight, exclusive write and symlink refusal',t=>{
 const dir=mkdtempSync(join(tmpdir(),'pcc-bootstrap-private-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const output=join(dir,'subject.json');a.equal(privateIdentityOutput(output),output);writeVerifiedSubject(identity,output);a.equal(readFileSync(output,'utf8'),JSON.stringify(identity));
 if(process.platform!=='win32'){a.equal(lstatSync(output).mode&0o777,0o600);const link=join(dir,'link.json');symlinkSync(output,link);a.throws(()=>privateIdentityOutput(link),/already exists/);}
 a.throws(()=>privateIdentityOutput(output),/already exists/);a.throws(()=>writeVerifiedSubject({...identity,subject:'different'},output),/already exists/);a.equal(readFileSync(output,'utf8'),JSON.stringify(identity));
});
