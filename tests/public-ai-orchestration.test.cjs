const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {technicalTopics,invokePublicProvider,providerEndpoint,validatePublicOrder}=require('../.build/apps/api/src/modules/intelligence/public-ai-providers');
const {parsePublicAIConfig,rankPublicResearch,readPublicAIUsage}=require('../.build/apps/api/src/modules/intelligence/public-ai-orchestration');
const now=Date.now(),key='fixture-only-token',account='1'.repeat(32);
const policy=(lanes=['groq-oss20','cf-oss20'])=>parsePublicAIConfig(JSON.stringify({mode:'public-ai-rank-v1',source:'arxiv-ai',rights:'arxiv-cc0-descriptive-metadata-ranking',newsRevision:1,validUntilMs:now+60000,rightsUntilMs:now+60000,lanes:lanes.map(id=>({id,requests24h:4,tokens24h:16384,requestsMinute:1,tokensMinute:4096,verifiedUntilMs:now+60000,freeOnly:true}))}),now);
const response=(url,model,order=[1,0],status=200)=>{const r=new Response(JSON.stringify({model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({order})}}],usage:{total_tokens:100}}),{status,headers:{'Content-Type':'application/json'}});Object.defineProperty(r,'url',{value:url});return r;};
const h=(id,title)=>({id:'arxiv:'+id,source:'arxiv-ai',title,category:'ai_ml',date:new Date(now).toISOString().slice(0,10),dateKind:'first_submitted',publisher:'arXiv',url:'https://arxiv.org/abs/'+id,kind:'research_preprint',observedAt:new Date(now).toISOString()});
const headlines=[h('2612.00001','Evaluation of language models by Private Person alice@example.invalid'),h('2612.00002','Efficient retrieval and inference')];
const foreign={...headlines[0],source:'ht-india',title:'DO NOT TRANSMIT PRIVATE FOREIGN HEADLINE'};
function fixture(t){const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot/0010_mvp_public_ai_attempt.sql'),'utf8'));const port={prepare(sql){return{bind(...args){return{sql,args}}}},async batch(xs){return xs.map(x=>({success:true,results:db.prepare(x.sql).all(...x.args)}))}};return{db,port};}
const options=(f,fetcher,config=policy())=>({db:f.port,config,keys:{groq:key,cloudflare:key,cloudflareAccount:account},guard:{sql:'1=1',args:[]},fresh:async()=>{},clock:Date.now,signal:new AbortController().signal,fetcher});
test('only fixed non-personal topic vocabulary and source indices reach providers',async()=>{a.deepEqual(technicalTopics(headlines[0].title),['language-models','evaluation']);let calls=0;const input=headlines.map((h,i)=>({i,topics:technicalTopics(h.title)}));for(const [model,expected] of [['groq-oss20','openai/gpt-oss-20b'],['cf-oss20','@cf/openai/gpt-oss-20b']]){const result=await invokePublicProvider(model,input,{groq:key,cloudflare:key,cloudflareAccount:account},new AbortController().signal,async(url,init)=>{calls++;a.equal(url,providerEndpoint(model,{groq:key,cloudflare:key,cloudflareAccount:account}).url);a.equal(init.redirect,'error');a.equal(init.credentials,'omit');a.equal(init.headers.Authorization,'Bearer '+key);a.ok(!init.body.includes('Private Person')&&!init.body.includes('example.invalid')&&!init.body.includes('arxiv.org'));const payload=JSON.parse(init.body);a.equal(payload.model,expected);a.deepEqual(JSON.parse(payload.messages[1].content),input);return response(url,expected)});a.deepEqual(result,{state:'complete',order:[1,0],tokens:100});}a.equal(calls,2);a.equal(providerEndpoint('cf-oss20',{cloudflare:key,cloudflareAccount:'bad'}),null);a.equal((await invokePublicProvider('groq-oss20',[{i:0,topics:['private name']},{i:1,topics:['other']}],{groq:key},new AbortController().signal,async()=>{throw Error('must not call')})).state,'unknown');});
test('validate strict permutations, reject invented facts, missing indices and duplicate IDs',()=>{a.deepEqual(validatePublicOrder({order:[1,0]},2),[1,0]);for(const x of [{order:[0,0]},{order:[2,0]},{order:[0]},{order:[0,1],summary:'invented'}])a.equal(validatePublicOrder(x,2),null);a.equal(policy(['gemini-lite']),null);a.equal(policy(['nvidia-trial']),null);});
test('real SQLite reservation, cached rank, cross-provider 429 fallback and no raw publisher metadata',async t=>{const f=fixture(t),calls=[],input=[foreign,...headlines],o=options(f,async(url,init)=>{calls.push(url);a.ok(!init.body.includes('Private Person')&&!init.body.includes('FOREIGN HEADLINE'));return url.includes('groq.com')?response(url,'openai/gpt-oss-20b',[1,0],429):response(url,'@cf/openai/gpt-oss-20b')});const ranked=await rankPublicResearch(input,o);a.deepEqual(ranked,[foreign,headlines[1],headlines[0]]);a.equal(calls.length,2);a.deepEqual(await rankPublicResearch(input,o),ranked);a.equal(calls.length,2);const rows=f.db.prepare('SELECT state,model_id,output_json FROM pcc_public_ai_attempt ORDER BY ordinal').all();a.deepEqual(rows.map(x=>[x.state,x.model_id]),[['rejected','groq-oss20'],['complete','cf-oss20']]);a.equal(rows[1].output_json,'{"order":[1,0]}');const usage=await readPublicAIUsage(o);a.equal(usage.length,2);});
test('unknown response cannot trigger retry or fall through to a different provider',async t=>{const f=fixture(t);let calls=0;const o=options(f,async()=>{calls++;throw Error('network ambiguity')});a.deepEqual(await rankPublicResearch(headlines,o),headlines);a.deepEqual(await rankPublicResearch(headlines,o),headlines);a.equal(calls,1);a.equal(f.db.prepare('SELECT state FROM pcc_public_ai_attempt').get().state,'unknown');});
test('expired policy and failed durable admission never dispatch',async t=>{const f=fixture(t);const o=options(f,async()=>{throw Error('must not call')});a.deepEqual(await rankPublicResearch(headlines,{...o,config:{...o.config,validUntilMs:now-1}}),headlines);a.deepEqual(await rankPublicResearch(headlines,{...o,guard:{sql:'0=1',args:[]}}),headlines);a.equal(f.db.prepare('SELECT COUNT(*) n FROM pcc_public_ai_attempt').get().n,0);});

test('Cloudflare uses documented fail-fast capacity option without changing Groq contract',async()=>{
 const input=[{i:0,topics:['security']},{i:1,topics:['other']}],keys={groq:key,cloudflare:key,cloudflareAccount:account};
 for(const model of ['groq-oss20','cf-oss20']){
  const got=await invokePublicProvider(model,input,keys,new AbortController().signal,async(url,init)=>{
   const payload=JSON.parse(init.body);
   if(model==='cf-oss20'){a.deepEqual(payload.options,{rejectIfBusy:true});a.equal(payload.max_tokens,256);a.equal(payload.response_format.type,'json_object');}
   else{a.equal(payload.options,undefined);a.equal(payload.service_tier,'on_demand');a.equal(payload.response_format.json_schema.strict,true);}
   return response(url,payload.model);
  });a.equal(got.state,'complete');
 }
});
test('local daily intelligence groups only exact duplicates, retains source links and does not require AI',()=>{
 const {buildDailyPublicBrief}=require('../.build/apps/web/src/modules/intelligence/public-intelligence-model');
 const at=Date.parse('2026-12-21T10:15:00.000Z'),observedAt=new Date(at-1000).toISOString();
 const entry=(id,category,title,extra={})=>({id,category,title,date:'2026-12-21',kind:'publisher_headline',url:'https://fixture.invalid/'+id,observedAt,...extra});
 const items=[entry('a','national','A   headline'),entry('b','national','a headline'),entry('c','national','A headline',{date:'2026-12-20'}),entry('d','international','A headline'),entry('e','technology','A different headline'),entry('f','ai_ml','A headline',{kind:'research_preprint'}),entry('g','national','A headline',{kind:'official_release'}),entry('expired','national','Expired',{observedAt:new Date(at-86400000).toISOString()}),entry('future','national','Future',{observedAt:new Date(at+1).toISOString()})];
 const events=[{id:'b',date:'2027-01-15'},{id:'a',date:'2027-01-01'},{id:'c',date:'2027-01-16'},{id:'d',date:'2027-02-01'},{id:'past',date:'2026-12-20'}];
 const view={briefing:{data:{items}},calendar:{data:events}},got=buildDailyPublicBrief(view,at);
 a.equal(got.day,'2026-12-21');a.equal(got.categories.length,6);a.equal(got.headlineCount,7);a.equal(got.distinctCount,6);
 a.equal(got.categories[0].entries[0].alternatives[0].url,items[1].url);a.equal(got.categories[0].today,2);a.equal(got.categories[1].entries.length,1);a.equal(got.categories[3].entries.length,1);a.equal(got.categories[4].entries.length,1);
 a.deepEqual(got.upcoming.map(x=>x.id),['a','b','c']);
 a.deepEqual(buildDailyPublicBrief({briefing:{data:{items:items.slice().reverse()}},calendar:{data:events.slice().reverse()}},at),got);
 a.equal(items.length,9);a.equal(items[0].title,'A   headline');
 a.equal(buildDailyPublicBrief({briefing:{data:null},calendar:{data:null}},at).distinctCount,0);
 a.equal(buildDailyPublicBrief(view,NaN),null);
 a.equal(buildDailyPublicBrief({briefing:{data:null},calendar:{data:null}},Date.parse('2026-12-20T20:00:00Z')).day,'2026-12-21');
});
