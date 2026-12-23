const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createPrivateRecordStore}=require('../.build/apps/api/src/core/private-record-store');
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
// Real D1 statement shapes over SQLite, with the canonical session tables.
async function fixture(t,limits={records:500,page:50}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','proposed/private_notes.sql'])db.exec(sql(n));
 const now=Date.now(),expires=now-1000+28800000;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run('fixture-owner','https://issuer.invalid','fixture-subject',1,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run('fixture-owner','fixture-recipient',1,1,1,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token','fixture-session','fixture-owner','https://issuer.invalid','fixture-subject',1,now-1000,expires,'fixture-csrf',0);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const c={principal:{kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'https://issuer.invalid',subject:'fixture-subject',expiresAtMs:expires,revoked:false,csrf:'c'.repeat(43)},recipientScope:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now-1000,scopeExpiresAtMs:expires};
 const store=createPrivateRecordStore(D1,await createPrivateRecordBox('ab'.repeat(32)),limits);
 return {db,c,store,deadline:now+60000,D1};
}
test('private record writes keep the first of two competing edits and never bring back a deleted record',async t=>{
 const {db,c,store,deadline}=await fixture(t),value={title:'Synthetic plan'},write=command=>store.write(c,{kind:'note',id:id(1),...command},deadline);
 a.equal((await write({op:'create',key:'k1',value})).state,'saved');
 a.equal((await write({op:'create',key:'k1',value:{title:'Replayed'}})).state,'changed','a repeated request changes nothing');
 a.equal((await write({op:'replace',key:'k2',expected:1,value:{title:'First'}})).stamp.revision,2);
 a.equal((await write({op:'replace',key:'k3',expected:1,value:{title:'Second'}})).state,'changed');
 a.deepEqual((await store.list(c,'note',null,deadline)).items.map(x=>x.value),[{title:'First'}]);
 a.equal((await store.find(c,'note',id(1),'k2',deadline)).revision,2);a.equal(await store.find(c,'note',id(1),'k3',deadline),null);
 a.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM private_record').all()),/First|Synthetic|title/);
 a.equal((await write({op:'delete',key:'k4',expected:2})).stamp.revision,3);
 a.equal(db.prepare('SELECT sealed FROM private_record').get().sealed,null);
 a.equal((await write({op:'create',key:'k5',value})).state,'changed');a.equal((await write({op:'replace',key:'k6',expected:3,value})).state,'changed');
 a.deepEqual(await store.list(c,'note',null,deadline),{items:[],nextCursor:null});
});
test('private record pages are bounded by count and size, complete, and stop at the record limit',async t=>{
 const {c,store,deadline}=await fixture(t,{records:30,page:12}),big={body:'x'.repeat(70000)},all=async()=>{const pages=[];let after=null;do{const p=await store.list(c,'note',after,deadline);pages.push(p.items.length);after=p.nextCursor;}while(after!==null);return pages;};
 for(let i=0;i<12;i++)await store.write(c,{kind:'note',op:'create',id:id(i),key:'k'+i,value:big},deadline);
 a.deepEqual(await all(),[10,2],'size bound');
 for(let i=0;i<12;i++)await store.write(c,{kind:'note',op:'delete',id:id(i),key:'d'+i,expected:1},deadline);
 for(let i=20;i<50;i++)a.equal((await store.write(c,{kind:'note',op:'create',id:id(i),key:'k'+i,value:{n:i}},deadline)).state,'saved');
 a.deepEqual(await all(),[12,12,6],'count bound');
 a.equal((await store.write(c,{kind:'note',op:'create',id:id(60),key:'k60',value:{}},deadline)).state,'full');
 a.equal((await store.write(c,{kind:'prompt',op:'create',id:id(60),key:'k60',value:{}},deadline)).state,'saved');
});
test('private records are refused for a revoked session, a paused scope or another owner, and moved ciphertext never opens',async t=>{
 const {db,c,store,deadline}=await fixture(t),create=n=>store.write(c,{kind:'note',op:'create',id:id(n),key:'k'+n,value:{n}},deadline);
 await create(1);await create(2);
 db.prepare('UPDATE private_record SET sealed=(SELECT sealed FROM private_record WHERE id=?) WHERE id=?').run(id(1),id(2));
 a.deepEqual((await store.list(c,'note',null,deadline)).items.map(x=>x.value),[{n:1},null]);
 const denied=async(context=c)=>{for(const work of [()=>store.list(context,'note',null,deadline),()=>store.find(context,'note',id(1),'k1',deadline),()=>store.write(context,{kind:'note',op:'delete',id:id(1),key:'x',expected:1},deadline)])await a.rejects(work());a.equal(db.prepare('SELECT COUNT(*) n FROM private_record WHERE deleted=0').get().n,2);};
 await denied({...c,principal:{...c.principal,ownerId:'another-owner'}});
 for(const [off,on] of [['UPDATE auth_session SET revoked=1','UPDATE auth_session SET revoked=0'],['UPDATE app_owner_scope SET enabled=0','UPDATE app_owner_scope SET enabled=1']]){db.exec(off);await denied();db.exec(on);}
});
