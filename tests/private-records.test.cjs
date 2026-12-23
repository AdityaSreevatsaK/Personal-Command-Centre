const test=require('node:test'),a=require('node:assert/strict');
const {createPrivateRecordBox,MAX_PRIVATE_RECORD_BYTES}=require('../.build/apps/api/src/core/private-records');
// Obviously synthetic keys.
const KEY='ab'.repeat(32),OTHER='cd'.repeat(32),scope={owner:'fixture-owner',kind:'note',id:'n1',revision:3},value={title:'Synthetic title',body:'Synthetic body ಕನ್ನಡ',tags:['sample']};
test('private records open only with the same key and the exact owner, kind, id and revision',async()=>{
 const box=await createPrivateRecordBox(KEY),sealed=await box.seal(scope,value);
 a.match(sealed,/^pcc1\.k1\.[A-Za-z0-9_-]+$/);a.doesNotMatch(Buffer.from(sealed.split('.')[2],'base64url').toString('latin1'),/Synthetic|sample/);
 a.deepEqual(await (await createPrivateRecordBox(KEY)).open(scope,sealed),value);
 a.notEqual(await box.seal(scope,value),sealed,'fresh nonce');
 for(const change of [{owner:'other'},{kind:'prompt'},{id:'n2'},{revision:4},{revision:0},{kind:'unknown'}])a.equal(await box.open({...scope,...change},sealed),null);
 a.equal(await (await createPrivateRecordBox(OTHER)).open(scope,sealed),null);
});
test('damaged, foreign-version and oversized private records are refused without detail',async()=>{
 const box=await createPrivateRecordBox(KEY),sealed=await box.seal(scope,value),[f,k,body]=sealed.split('.'),bytes=Buffer.from(body,'base64url');
 for(const at of [0,12,bytes.length-1]){const bad=Buffer.from(bytes);bad[at]^=1;a.equal(await box.open(scope,[f,k,bad.toString('base64url')].join('.')),null);}
 for(const bad of ['',null,body,'pcc2.k1.'+body,'pcc1.k2.'+body,sealed+'.x',sealed+'=',sealed.slice(0,-4),'pcc1.k1.','pcc1.k1.!!!!'])a.equal(await box.open(scope,bad),null);
 const fits='x'.repeat(MAX_PRIVATE_RECORD_BYTES-2);a.equal(await box.open(scope,await box.seal(scope,fits)),fits);
 for(const [s,v] of [[scope,fits+'x'],[scope,undefined],[scope,null],[{...scope,id:'a b'},value],[{...scope,revision:1.5},value]])await a.rejects(box.seal(s,v),{message:'PRIVATE_RECORD_INVALID'});
});
test('a missing or malformed private data key leaves the feature unavailable',async()=>{
 for(const raw of [undefined,null,'',KEY.toUpperCase(),KEY.slice(2),KEY+'ab',' '+KEY,KEY+'\n',{},'zz'.repeat(32)])a.equal(await createPrivateRecordBox(raw),null);
});
