// Full exact migrations and actual ordinary Gateway route on file-backed SQLite.
// Synthetic authenticated request context; not native Cloudflare or owner acceptance.
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite'),{tmpdir}=require('node:os');
const {createOwnerPrimaryGateway,parseOwnerPrimaryGatewayPolicy}=require('../.build/apps/api/src/core/owner-primary-gateway');
const {quickWaits}=require('./quick-waits.cjs');
const {setTimeout:sleep}=require('node:timers/promises');
// Bounded by time, as event-loop turns can pass faster than an answer. These timers stay real under quickWaits.
const until=async done=>{for(const end=Date.now()+5000;!done()&&Date.now()<end;)await sleep(5);};
const origin='https://fixture.pages.dev',owner='fixture-owner',recipient='fixture-recipient',csrf='s'.repeat(32);
const mig=n=>fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8');
const cfg=JSON.stringify({mode:'owner-read-only',origin,ownerId:owner,subject:'fixture-subject',recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1});
async function fixture(t){
 const folder=fs.mkdtempSync(path.join(tmpdir(),'pcc-primary-gateway-')),file=path.join(folder,'db.sqlite');let db=new DatabaseSync(file);t.after(()=>{db.close();fs.rmSync(folder,{recursive:true,force:true});});
 db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql','0005_mvp_intelligence_review.sql','0006_mvp_briefing_acquisition.sql','0007_mvp_public_news_cache.sql','0008_mvp_public_news_expansion.sql'])db.exec(mig(name));
 const now=Date.now(),expiry=now+600000,sessionId='fixture-session',issuer='https://huggingface.co',subject='fixture-subject';
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,issuer,subject,1,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',sessionId,owner,issuer,subject,1,expiry-28800000,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,1,1,1,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,1,1,1,1,1,1);
 // A retained non-Gateway source plus dependent event/outbox survive migration.
 const prior=JSON.stringify([owner,'task','existing-task']);
 db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(prior,owner,'task','existing-task',1,null,'{"synthetic":true}');
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(prior,owner,recipient,1,1);
 db.prepare('INSERT INTO tx_event VALUES(?,?,?,?)').run(owner,1,prior,'{"synthetic":true}');
 db.prepare('INSERT INTO tx_outbox VALUES(?,?,?)').run(owner,1,prior);
 const retained=()=>['tx_source','tx_retention','tx_event','tx_outbox'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all());
 const before=retained();
 // Active ordinary authority must deny the migration before table rebuild.
 db.exec('BEGIN IMMEDIATE');try{a.throws(()=>db.exec(mig('0009_mvp_gateway_primary.sql')));}finally{db.exec('ROLLBACK');}
 a.deepEqual(retained(),before);
 // Synthetic fixture only: exact disabled/drained authority, then restore the fixture.
 a.equal(Number(db.prepare('UPDATE tx_authority SET enabled=0,reconciled=0 WHERE owner=? AND recipient=? AND enabled=1 AND reconciled=1').run(owner,recipient).changes),1);
 db.exec('BEGIN IMMEDIATE');try{db.exec(mig('0009_mvp_gateway_primary.sql'));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 a.equal(Number(db.prepare('UPDATE tx_authority SET enabled=1,reconciled=1 WHERE owner=? AND recipient=? AND enabled=0 AND reconciled=0').run(owner,recipient).changes),1);
 a.deepEqual(retained(),before);a.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 const {ownerPrimaryGatewayOnboarding}=await import('../scripts/owner-primary-onboarding.mjs'),onboard=ownerPrimaryGatewayOnboarding(cfg);
 db.exec('BEGIN IMMEDIATE');try{db.exec(onboard.initialiseGateway);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 a.equal(db.prepare(onboard.verifyGateway).get().exact_gateway_initial_state,1);
 const policy=parseOwnerPrimaryGatewayPolicy(JSON.stringify({...JSON.parse(onboard.policy),importEnabled:true}),JSON.parse(cfg));a.ok(policy);
 const context={principal:{kind:'owner',ownerId:owner,sessionId,issuer,subject,expiresAtMs:expiry,revoked:false,csrf,elevation:null},recipientScope:recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:expiry};
 let lose=false,after=null,batches=0,signedIn=context;const port={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){batches++;db.exec('BEGIN IMMEDIATE');let out;try{out=stmts.map(({sql,args})=>{a.ok(args.length<=100);a.ok(Buffer.byteLength(sql)<=49152);const q=db.prepare(sql);return sql.startsWith('SELECT')?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}}});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}if(lose&&stmts.some(s=>s.sql.startsWith('INSERT INTO tx_receipt('))){lose=false;throw Error('lost synthetic response');}const then=after;after=null;then?.();return out;}};
 let checks=0,checked=null;const current=async()=>{checks++;const found=signedIn,then=checked;checked=null;then?.();return found;};let route=createOwnerPrimaryGateway(port,policy,current);
 const call=async(p,method='GET',body,key,rev,extra={})=>{const headers={...extra};if(method!=='GET'){headers.Origin=origin;headers['X-CSRF-Token']=csrf;}if(body!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;if(rev!==undefined)headers['If-Match']='"'+rev+'"';const r=await (p==='getApplications'?route.applications:p.startsWith('shortcuts')?route.shortcuts:route.directory)(new Request(origin+'/api/v1/launcher/'+p,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),context,'fixture');return {status:r.status,body:await r.json()};};
 return {call,batches:()=>batches,checks:()=>checks,afterNextCheck:fn=>{checked=fn;},context,signIn:value=>{signedIn=value;},afterNextQuery:fn=>{after=fn;},db:()=>db,lose:()=>{lose=true;},reopen:()=>{db.close();db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON');route=createOwnerPrimaryGateway(port,policy,current);},revoke:()=>db.prepare('UPDATE auth_session SET revoked=1 WHERE session_id=?').run(sessionId)};
}
test('full schema Gateway CRUD, shortcuts, atomic import and undo, retained task and exact receipt after reopen',async t=>{
 const f=await fixture(t);
 const call=async(...args)=>{const r=await f.call(...args);a.equal(r.status,200,JSON.stringify(r.body));return r.body.data;};
 const committed=async(...args)=>{const r=await call(...args);a.equal(r.outcome,'committed');return r.snapshot;};
 const empty=await call('directory');a.deepEqual(empty.projection.categories,[]);a.equal(empty.importReady,true);
 const first=await committed('categories','POST',{label:'Reference',order:0},'cat1'),cat=first.projection.categories[0];
 let next=await committed('links','POST',{label:'Example',url:'https://example.invalid/',order:0,categoryId:cat.id},'link1'),link=next.projection.links[0];
 let prefs=(await call('shortcuts')).preferences;
 await committed('shortcuts','PUT',{kind:'toggle-favourite',link:{id:link.id,revision:link.revision}},'pin1',prefs.revision);
 prefs=(await call('shortcuts')).preferences;await committed('shortcuts','PUT',{kind:'launch',link:{id:link.id,revision:link.revision}},'recent1',prefs.revision);
 f.reopen();prefs=(await call('shortcuts')).preferences;a.equal(prefs.favourites[0].id,link.id);a.equal(prefs.recent[0].id,link.id);
 next=await committed('links/'+link.id,'PATCH',{label:'Changed',url:'https://example.invalid/',order:1,categoryId:cat.id},'edit1',link.revision);
 a.equal(next.projection.links[0].revision,2);
 // The favourite follows the edit. A recent launch records the link as it was opened, so it does not.
 prefs=(await call('shortcuts')).preferences;a.deepEqual([prefs.favourites,prefs.recent],[[{id:link.id,revision:2}],[]]);
 const expected=[...next.projection.categories,...next.projection.links].map(x=>({id:x.id,revision:x.revision})),portable={version:1,categories:[{label:'New category',order:1,links:[{label:'Public link',url:'https://public.invalid/',order:1}]}]};
 f.lose();const imported=await committed('import','POST',{expected,portable},'import1');a.equal(imported.projection.links.length,2);
 f.reopen();const reopened=await call('directory');a.equal(reopened.rollbackKey,'import1');
 a.equal((await call('reconcile','POST',{attemptKey:'import1'})).outcome,'committed');
 a.equal((await call('reconcile','POST',{attemptKey:'wrong'})).outcome,'unresolved');
 a.equal((await call('import','POST',{expected,portable},'import1')).outcome,'committed');a.equal((await call('directory')).projection.links.length,2);
 const undone=await committed('import/rollback','POST',{originalKey:'import1'},'undo1');a.equal(undone.projection.links.length,1);a.equal(undone.projection.categories.length,1);
 await committed('links/'+link.id,'DELETE',undefined,'delete-link',2);a.deepEqual((await call('shortcuts')).preferences.favourites,[]);await committed('categories/'+cat.id,'DELETE',undefined,'delete-cat',1);
 f.reopen();a.deepEqual((await call('directory')).projection.links,[]);a.equal(f.db().prepare("SELECT COUNT(*) n FROM tx_source WHERE kind='task'").get().n,1);
 a.deepEqual(f.db().prepare('PRAGMA foreign_key_check').all(),[]);a.equal(f.db().prepare('SELECT COUNT(*) n FROM tx_batch_guard').get().n,0);
 f.revoke();a.equal((await f.call('directory')).status,503);
});
test('the combined Applications read equals its parts from one query, and releases neither part unless every check passes',async t=>{
 const f=await fixture(t),ok=async(...args)=>{const r=await f.call(...args);a.equal(r.status,200,JSON.stringify(r.body));return r.body.data;},denied=async()=>{const r=await f.call('getApplications');a.equal(r.status,503);a.equal(Object.hasOwn(r.body,'data'),false);};
 const cat=(await ok('categories','POST',{label:'Reference',order:0},'cat1')).snapshot.projection.categories[0],link=(await ok('links','POST',{label:'Example',url:'https://example.invalid/',order:0,categoryId:cat.id},'link1')).snapshot.projection.links[0];
 await ok('shortcuts','PUT',{kind:'toggle-favourite',link:{id:link.id,revision:link.revision}},'pin1',(await ok('shortcuts')).preferences.revision);
 const parts={directory:await ok('directory'),shortcuts:await ok('shortcuts')},before=f.batches();
 a.deepEqual(await ok('getApplications'),parts);a.equal(f.batches()-before,1);a.equal(parts.shortcuts.preferences.favourites[0].id,link.id);
 a.equal((await f.call('getApplications','POST',{},'write1')).status,400);
 // Another owner, scope or generation is refused before release, whether it changed before or during the one read.
 const changes=[null,{...f.context,recipientScope:'other'},{...f.context,authorityEpoch:2},{...f.context,recoveryEpoch:2},{...f.context,configRevision:2},{...f.context,principal:{...f.context.principal,ownerId:'other-owner'}},{...f.context,principal:{...f.context.principal,revoked:true}}];
 for(const changed of changes){
  f.signIn(changed);const reads=f.batches();await denied();a.equal(f.batches(),reads+1);
  f.signIn(f.context);f.afterNextQuery(()=>f.signIn(changed));await denied();f.signIn(f.context);
 }
 // One bad part fails the whole answer: a favourite that is not in the directory.
 const row=f.db().prepare("SELECT payload FROM tx_source WHERE kind='gateway-directory'").get().payload,write=payload=>f.db().prepare("UPDATE tx_source SET payload=? WHERE kind='gateway-directory'").run(payload),bad=JSON.parse(row);
 bad.favourites=[{id:'missing-link',revision:1}];write(JSON.stringify(bad));await denied();write(row);await ok('getApplications');
 f.db().prepare('UPDATE tx_retention SET allowed=0 WHERE source_key=?').run(JSON.stringify([owner,'gateway-link',link.id]));await denied();
 f.revoke();await denied();
});
test('one save asks twice and queries twice, and a session, scope or directory that changes on the way is still caught',async t=>{
 const f=await fixture(t),ok=async(...args)=>{const r=await f.call(...args);a.equal(r.status,200,JSON.stringify(r.body));return r.body.data;};
 const count=table=>f.db().prepare('SELECT COUNT(*) n FROM '+table).get().n,stored=()=>['tx_receipt','tx_attempt','tx_event'].map(count).join();
 const trips=async run=>{const from=[f.checks(),f.batches()],value=await run();return {value,used:[f.checks()-from[0],f.batches()-from[1]]};};
 const cat=(await ok('categories','POST',{label:'Reference',order:0},'cat1')).snapshot.projection.categories[0],url='https://example.invalid/';
 const link=(await ok('links','POST',{label:'Example',url,order:0,categoryId:cat.id},'link1')).snapshot.projection.links[0];
 await ok('shortcuts','PUT',{kind:'toggle-favourite',link:{id:link.id,revision:1}},'pin1',(await ok('shortcuts')).preferences.revision);
 let revision=1;const edit=(key,label,extra)=>f.call('links/'+link.id,'PATCH',{label,url,order:0,categoryId:cat.id},key,revision,extra);
 // One read, one check after it, one write that reads itself back, one check before release.
 const first=await trips(()=>edit('edit1','First',{'X-PCC-Include':'shortcuts'}));a.deepEqual(first.used,[2,2]);revision++;
 a.equal(first.value.body.data.outcome,'committed');a.deepEqual(first.value.body.data.shortcuts.preferences.favourites,[{id:link.id,revision:2}]);a.deepEqual(first.value.body.data.shortcuts,await ok('shortcuts'));a.deepEqual(first.value.body.data.snapshot,await ok('directory'));
 for(const read of ['getApplications','directory','shortcuts'])a.deepEqual((await trips(()=>ok(read))).used,[1,1],read);
 const scoped=await trips(()=>ok('scope'));a.deepEqual(scoped.used,[0,1]);a.deepEqual(scoped.value,first.value.body.data.snapshot.scope);
 // An open tab with older code accepts exactly these parts, so shortcuts are sent only when asked for.
 revision--;a.deepEqual(Object.keys((await edit('edit1','First')).body.data).sort(),['attemptKey','outcome','snapshot']);a.deepEqual((await edit('edit1','Other')).body.data,{attemptKey:'edit1',outcome:'unresolved'});
 const stale=(await edit('stale1','Stale')).body.data;a.deepEqual([stale.outcome,stale.code,stale.snapshot.projection.links[0].label],['not-applied','CONFLICT','First']);revision++;
 const wrong=[null,{...f.context,recipientScope:'other'},{...f.context,configRevision:2},{...f.context,principal:{...f.context.principal,ownerId:'other-owner'}},{...f.context,principal:{...f.context.principal,csrf:'t'.repeat(32)}}];
 for(const [i,changed] of wrong.entries()){
  // Changed before the write: nothing is stored.
  const before=stored();f.afterNextQuery(()=>f.signIn(changed));const early=await edit('early'+i,'Early');a.equal(early.status,503);a.equal(Object.hasOwn(early.body,'data'),false);a.equal(stored(),before);f.signIn(f.context);
  // Changed during the write: the stored save is not released, and its receipt settles it later.
  f.afterNextQuery(()=>f.afterNextQuery(()=>f.signIn(changed)));a.deepEqual((await edit('late'+i,'Late '+i)).body.data,{attemptKey:'late'+i,outcome:'unresolved'});f.signIn(f.context);revision++;
  a.equal((await ok('reconcile','POST',{attemptKey:'late'+i})).outcome,'committed');
 }
 // Changed between the last check and the write: the guard inside the transaction refuses it.
 const during=async(key,sql,undo)=>{const before=stored();f.afterNextCheck(()=>f.db().exec(sql));a.deepEqual((await edit(key,'During')).body.data,{attemptKey:key,outcome:'unresolved'});a.equal(stored(),before);f.db().exec(undo);a.equal((await ok('directory')).projection.links[0].label,'Late 4');};
 await during('during1','UPDATE auth_session SET revoked=1','UPDATE auth_session SET revoked=0');
 await during('during2','UPDATE tx_authority SET enabled=0','UPDATE tx_authority SET enabled=1');
 await during('during3','UPDATE tx_authority SET mutation_epoch=mutation_epoch+1','UPDATE tx_authority SET mutation_epoch=mutation_epoch-1');
 // A lost reply is settled by one further read, never by a second write.
 f.lose();const receipts=count('tx_receipt'),lost=await trips(()=>edit('lost1','After loss'));a.equal(lost.value.body.data.outcome,'committed');a.deepEqual(lost.used,[2,3]);a.equal(count('tx_receipt'),receipts+1);
});
test('every read refuses a session revoked, or a scope changed, after the request was verified',async t=>{
 const f=await fixture(t);a.equal((await f.call('scope')).status,200);
 // The verified context stays as it was, so only the guarded statement of the read itself can see the change.
 const refused=async why=>{for(const read of ['scope','directory','shortcuts','getApplications']){const from=[f.checks(),f.batches()],r=await f.call(read);a.equal(r.status,503,why);a.equal(Object.hasOwn(r.body,'data'),false,why);a.deepEqual([f.checks()-from[0],f.batches()-from[1]],[0,1],why+' '+read);}};
 for(const [change,undo] of [['UPDATE app_owner_scope SET config_revision=2','UPDATE app_owner_scope SET config_revision=1'],['UPDATE tx_authority SET config_revision=2','UPDATE tx_authority SET config_revision=1'],['UPDATE tx_authority SET enabled=0','UPDATE tx_authority SET enabled=1']]){
  f.db().exec(change);await refused(change);f.db().exec(undo);a.equal((await f.call('scope')).status,200,undo);
 }
 f.revoke();await refused('revoked');
});
test('policy denies mismatched origin or generation and absent policy never enables primary Gateway',()=>{const c=JSON.parse(cfg);a.equal(parseOwnerPrimaryGatewayPolicy(undefined,c),null);a.equal(parseOwnerPrimaryGatewayPolicy(JSON.stringify({mode:'owner-primary-gateway-v1',origin:'https://other.pages.dev',ownerId:owner,recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,importEnabled:true}),c),null);});
test('link icons: optional table, owner-only writes, image bytes only, exact-address bulk matching',async t=>{
 const f=await fixture(t),{ICON_PATH,ICON_LIMITS,parseIcon}=require('../.build/packages/shared-core/link-icons'),{parseIconFile,planIcons}=require('../.build/apps/web/src/modules/gateway/link-icons');
 const call=async(...args)=>{const r=await f.call(...args);a.equal(r.status,200,JSON.stringify(r.body));return r.body.data;};
 const uri=(media,bytes)=>'data:'+media+';base64,'+Buffer.from(bytes).toString('base64');
 const png=(size=64)=>{const b=Buffer.alloc(size);b.set([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);return uri('image/png',b);},good=png();
 a.equal(ICON_PATH,'/api/v1/launcher/icons');
 for(const bad of [uri('image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg"/>'),uri('image/png','<svg xmlns="http://www.w3.org/2000/svg"/>'),good.replace('image/png','image/webp'),'https://example.invalid/favicon.ico',png(ICON_LIMITS.bytes+1),good+'"',null])a.equal(parseIcon(bad),null,String(bad).slice(0,60));
 a.ok(parseIcon(png(ICON_LIMITS.bytes)));
 const first=(await call('categories','POST',{label:'Reference',order:0},'cat1').then(()=>call('directory'))).projection.categories[0];
 const link=(await call('links','POST',{label:'Example',url:'https://example.invalid/',order:0,categoryId:first.id},'link1')).snapshot.projection.links[0];
 // Before the owner applies the table nothing else changes.
 const {scope}=await call('directory');
 a.deepEqual(await call('icons'),{scope,available:false,icons:[]});
 a.equal((await f.call('icons','PUT',{icons:[{linkId:link.id,icon:good}]})).status,503);
 f.db().exec(fs.readFileSync(path.join(__dirname,'../migrations/optional/0015_gateway_link_icons.sql'),'utf8'));
 const saved={available:true,icons:[{linkId:link.id,icon:good}]};
 a.deepEqual(await call('icons','PUT',{icons:[{linkId:link.id,icon:good},{linkId:'no-such-link',icon:good}]}),saved);
 const before=f.batches();a.deepEqual(await call('icons'),{scope,...saved});a.equal(f.batches()-before,1,'the table is asked for only after a failed read');
 a.equal((await f.call('icons','PUT',{icons:[{linkId:link.id,icon:uri('image/png','<svg/>')}]})).status,400);
 a.equal((await call('directory')).writeAdmission,'clear');
 a.deepEqual(await call('icons','PUT',{icons:[{linkId:link.id,icon:null}]}),{available:true,icons:[]});
 await call('icons','PUT',{icons:[{linkId:link.id,icon:good}]});
 await call('links/'+link.id,'DELETE',undefined,'delete-link',1);
 a.deepEqual(await call('icons'),{scope,available:true,icons:[]});
 f.revoke();a.equal((await f.call('icons')).status,503);a.equal((await f.call('icons','PUT',{icons:[{linkId:link.id,icon:null}]})).status,503);
 // The bulk file attaches to existing links by exact address only.
 const d={categories:[],links:[{id:'l',url:'https://example.invalid/'},{id:'m',url:'https://example.invalid/b'}]};
 a.equal(parseIconFile([{url:'https://example.invalid/',icon:good,label:'x'}]),null);a.equal(parseIconFile({}),null);
 const plan=planIcons(d,parseIconFile([{url:'https://example.invalid',icon:good},{url:'https://example.invalid/',icon:good},{url:'https://example.invalid/B',icon:good}]));
 a.deepEqual([plan.matches.map(x=>x.link.id),plan.unmatched,plan.repeated],[['l'],['https://example.invalid/B'],1]);
});
// The page's own clients on the real server code. `via` stands in for the network: it may lose or refuse a request.
async function page(t,f,via=(_write,_path,go)=>go()){
 const web='../.build/apps/web/src/modules/',{createSessionClient}=require(web+'workspace/session-client'),{createGatewayHost,openGatewayViews}=require(web+'gateway/gateway-host'),{createGatewayTransport}=require(web+'gateway/transport');
 const names={getApplicationScope:'scope',getApplicationDirectory:'directory'},expiresAtMs=f.context.scopeExpiresAtMs,sent=[];
 const transport=async(path,init)=>{const write=!['GET',undefined].includes(init.method)&&!path.endsWith('/reconcile');if(write)sent.push(path);return via(write,path,async()=>{
  if(path==='/api/v1/auth/session')return Response.json({authenticated:true,csrf,expiresAtMs});
  if(path==='/api/v1/session/getSessionScope')return Response.json({ok:true,data:{csrf,expiresAtMs,capabilities:['gateway','gateway-shortcuts']}});
  const h=new Headers(init.headers),p=path.replace('/api/v1/launcher/',''),rev=h.get('If-Match');
  const r=await f.call(names[p]??p,init.method,init.body===undefined?undefined:JSON.parse(init.body),h.get('Idempotency-Key')??undefined,rev?Number(rev.slice(1,-1)):undefined,h.has('X-PCC-Include')?{'X-PCC-Include':'shortcuts'}:{});
  return Response.json(r.body,{status:r.status});
 });};
 const session=createSessionClient(transport);await session.verify();const host=createGatewayHost(session,session.getSnapshot().instanceKey,transport),opening=await host.open(new AbortController().signal),bound=host.bind(opening.scope);
 const views=openGatewayViews(createGatewayTransport(bound.directory,transport),bound.shortcuts,opening.first,transport);t.after(()=>{views.dispose();session.dispose();});
 const state=()=>{const d=views.controller.getSnapshot(),s=views.shortcuts.getSnapshot();return [d.writeBlocked,d.notice,s.blocked,s.notice];};
 return {...views,sent,state,labels:()=>views.controller.getSnapshot().directory.categories.map(x=>x.label)};
}
const clear=[false,'',false,''],lost=()=>{throw new TypeError('Failed to fetch');},busy=()=>Response.json({ok:false},{status:503}),limit=()=>new Response('<html>limit</html>',{status:503,headers:{'Content-Type':'text/html'}});
test('a save without an answer is found or called not saved, once, and the page can save again',async t=>{
 const waits=quickWaits(t),f=await fixture(t),create=label=>({kind:'createCategory',label,order:0}),rows=()=>f.db().prepare("SELECT COUNT(*) n FROM gateway_directory_rows").get().n;
 let fail=null;const p=await page(t,f,async(write,_path,go)=>write&&fail?fail(go):go());
 fail=async go=>{await go();lost();};a.deepEqual(await p.controller.mutate(create('Stored')),{ok:true});a.deepEqual([p.state(),p.labels(),rows(),p.sent.length],[clear,['Stored'],1,1]);
 for(const [i,answer] of [busy,limit,lost].entries()){
  p.sent.length=0;fail=answer;a.deepEqual(await p.controller.mutate(create('Never '+i)),{ok:false,code:'UNSAVED'});a.deepEqual([p.state(),rows(),p.sent.length],[clear,i+1,1]);
  fail=null;a.deepEqual(await p.controller.mutate(create('Again '+i)),{ok:true});a.equal(rows(),i+2);
 }
 // A refusal of the request itself needs no lookup. It is known at once.
 waits.length=0;fail=()=>new Response(null,{status:413});a.deepEqual([await p.controller.mutate(create('Refused')),waits,p.state(),rows()],[{ok:false,code:'UNSAVED'},[],clear,4]);
 // An answer that the save was not begun speaks for one copy of the request only. The other copy was stored here.
 fail=async go=>{await go();return Response.json({ok:false},{status:503,headers:{'X-PCC-Reason':'NOT_STARTED'}});};a.deepEqual([await p.controller.mutate(create('Twice')),p.state(),rows()],[{ok:true},clear,5]);
});
test('an old page: other rows do not matter, a changed item is refused with its reason, and nothing newer is overwritten',async t=>{
 const f=await fixture(t),ok=async(...args)=>(await f.call(...args)).body.data.snapshot;
 const cat=(await ok('categories','POST',{label:'Reference',order:0},'cat1')).projection.categories[0],fields={label:'Example',url:'https://example.invalid/',order:0,categoryId:cat.id},link=(await ok('links','POST',fields,'link1')).projection.links[0];
 const p=await page(t,f),mine={kind:'editLink',id:link.id,revision:1,...fields,label:'Mine'};
 await ok('categories','POST',{label:'Added elsewhere',order:1},'cat2');await ok('links/'+link.id,'PATCH',{...fields,label:'Theirs'},'edit1',1);
 // The star and the edit both name the older link. Neither lands on the newer one, and each brings the newer list.
 await p.shortcuts.submit({kind:'toggle-favourite',link:{id:link.id,revision:1}});a.match(p.state()[3],/was not saved/);await until(()=>p.labels().length===2);a.deepEqual(p.labels(),['Reference','Added elsewhere']);
 a.deepEqual(await p.controller.mutate(mine),{ok:false,code:'PRECONDITION_FAILED'});a.deepEqual([p.controller.getSnapshot().directory.links[0].label,...p.state().slice(0,2)],['Theirs',false,'']);
 await ok('links/'+link.id,'DELETE',undefined,'delete1',2);a.deepEqual(await p.controller.mutate({...mine,revision:2}),{ok:false,code:'NOT_FOUND'});
 a.deepEqual(await p.controller.mutate({kind:'createCategory',label:'New',order:2}),{ok:true});
});
test('opening a link never blocks the page or says anything, whatever becomes of its record',async t=>{
 quickWaits(t);const f=await fixture(t),ok=async(...args)=>(await f.call(...args)).body.data,cat=(await ok('categories','POST',{label:'Reference',order:0},'cat1')).snapshot.projection.categories[0];
 const link=(await ok('links','POST',{label:'Example',url:'https://example.invalid/',order:0,categoryId:cat.id},'link1')).snapshot.projection.links[0],ref={id:link.id,revision:1},launch={kind:'launch',link:ref},star={kind:'toggle-favourite',link:ref};
 let fail=null;const p=await page(t,f,async(write,_path,go)=>write&&fail?fail(go):go()),seen=new Set(),note=()=>seen.add(JSON.stringify(p.state()));p.shortcuts.subscribe(note);p.controller.subscribe(note);
 for(const answer of [async go=>{await go();lost();},busy,limit,lost]){p.sent.length=0;fail=answer;await p.shortcuts.submit(launch);a.equal(p.sent.length,1);}
 fail=null;await p.shortcuts.submit(launch);a.deepEqual([...seen],[JSON.stringify(clear)]);
 // The next star works at once, though launches here and in another tab have moved the saved revision on.
 await ok('shortcuts','PUT',launch,'other-tab',(await ok('shortcuts')).preferences.revision);await p.shortcuts.submit(star);a.deepEqual(p.state(),clear);a.deepEqual((await ok('shortcuts')).preferences.favourites,[ref]);
 // A save made while a launch is still on its way waits for it, so neither pushes the other out.
 const [,saved]=await Promise.all([p.shortcuts.submit(launch),p.controller.mutate({kind:'createCategory',label:'Next',order:1})]);a.deepEqual([saved,p.state()],[{ok:true},clear]);
 // A star that another tab has already changed is not flipped back.
 const now=(await ok('shortcuts')).preferences.revision;await ok('shortcuts','PUT',star,'other-star',now);await p.shortcuts.submit(star);a.deepEqual((await ok('shortcuts')).preferences.favourites,[]);a.deepEqual(p.state(),[false,'',false,'This application was already removed from your favourites.']);
});
test('Applications clears a planner save that broke off, and leaves any other open attempt alone',async t=>{
 const waits=quickWaits(t),f=await fixture(t),ok=async(...args)=>{const r=await f.call(...args);a.equal(r.status,200,JSON.stringify(r.body));return r.body.data;},add=(key,label)=>ok('categories','POST',{label,order:0},key);
 const left=()=>f.db().prepare("SELECT idem_key FROM tx_attempt WHERE state='open'").all().map(x=>x.idem_key);
 const open=(key,operation)=>f.db().prepare("INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) VALUES(?,?,?,1,1,?,?,?,?,?,?,?,'open')").run(JSON.stringify([owner,recipient,operation,key]),owner,recipient,...(operation.startsWith('POST:task')?['task',null]:['finance','ledger']),operation,key,'a'.repeat(64),operation.startsWith('POST:task')?null:0,'b'.repeat(64));
 open('broken','POST:task:collection');a.equal((await ok('getApplications')).directory.writeAdmission,'clear');a.deepEqual(left(),['broken'],'a read settles nothing');
 a.equal((await add('cat1','Saved')).outcome,'committed');a.deepEqual([left(),waits],[[],[1000,1000]]);
 // Only a task or goal attempt is known to be harmless once it is unused.
 open('foreign','POST:finance:commands');a.equal((await ok('getApplications')).directory.writeAdmission,'blocked');a.deepEqual([(await add('cat2','Held')).outcome,left()],['unresolved',['foreign']]);
});
test('Applications limits count what exists, not what was ever added',async t=>{
 const f=await fixture(t),ok=async(...args)=>{const r=await f.call(...args);a.equal(r.status,200,JSON.stringify(r.body));return r.body.data;},add=(key,label)=>ok('categories','POST',{label,order:0},key);
 for(let i=0;i<700;i++)f.db().prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(JSON.stringify([owner,i<70?'gateway-category':'gateway-link','gone-'+i]),owner,recipient,1,0);
 let last;for(let i=0;i<30;i++){last=await add('cat'+i,'Category '+i);a.equal(last.outcome,'committed');}
 a.equal((await add('over','One too many')).outcome,'not-applied');const gone=last.snapshot.projection.categories[0];
 a.equal((await ok('categories/'+gone.id,'DELETE',undefined,'delete1',1)).outcome,'committed');a.equal((await add('again','Room again')).outcome,'committed');
});
