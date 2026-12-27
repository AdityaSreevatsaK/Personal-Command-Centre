const {test}=require('node:test');const assert=require('node:assert/strict');
const {createGitHubRead,readSearch}=require('../.build/apps/api/src/modules/github/github-route.js');
const {GITHUB_LOGIN,byRepository,decodeGitHubAttention,isCompleteList,isOwnRepository}=require('../.build/packages/shared-core/github-attention.js');
const {authoredPart,createGitHubClient,emptyLine,problem,reviewLine}=require('../.build/apps/web/src/modules/github/github-client.js');
// Made-up data only. GitHub is never called.
const row=(extra={})=>({number:7,title:'Sample <b>title</b>\u202e',html_url:'https://github.com/sample-org/sample.repo/pull/7',created_at:'2027-01-01T00:00:00Z',draft:true,body:'dropped',...extra});
const found=(...items)=>({total_count:items.length,incomplete_results:false,items});
const reply=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8',...headers}});

test('only github.com issue and pull request rows are accepted, and one bad row refuses the list',()=>{
 assert.deepEqual(readSearch(found(row())).items,[{repo:'sample-org/sample.repo',number:7,kind:'pr',title:'Sample <b>title</b>',url:'https://github.com/sample-org/sample.repo/pull/7',createdAt:'2027-01-01T00:00:00Z',draft:true}]);
 for(const html_url of ['javascript:alert(1)','http://github.com/a/b/pull/7','https://github.com.invalid/a/b/pull/7','https://user@github.com/a/b/pull/7','https://github.com/a/../pull/7','https://github.com/a/b/pull/7?x=1','https://github.com/a/b/pull/8'])assert.equal(readSearch(found(row(),row({html_url}))),null,html_url);
 for(const bad of [null,{},{message:'no'},found(row({created_at:'yesterday'})),found(row({title:5})),{...found(),items:Array(31).fill(row())}])assert.equal(readSearch(bad),null);
});

test('a failed or rate limited read is marked, never reported as nothing open, and GitHub is left alone',async()=>{
 let now=Date.parse('2027-01-10T00:00:00Z'),answer=()=>reply({message:'slow down'},403,{'X-RateLimit-Remaining':'0','Retry-After':'120'});
 const calls=[],read=createGitHubRead(async(url,init)=>{calls.push([url,init]);return answer();},()=>now);
 const groups=async()=>{const body=await(await read(new Request('https://example.invalid/x'))).json();assert.deepEqual(decodeGitHubAttention(body.data),body.data);return body.data.groups;};
 const state=rows=>rows.map(g=>[g.observedAt!==null,g.failure,g.items.length]);
 assert.deepEqual(state(await groups()),Array(3).fill([false,'rate_limited',0]));
 assert.equal(calls.length,1);
 assert.equal(new URL(calls[0][0]).origin,'https://api.github.com');assert.equal('Authorization' in calls[0][1].headers,false);
 now+=60000;await groups();assert.equal(calls.length,1);
 now+=120000;answer=()=>reply(found(row()));
 assert.deepEqual(state(await groups()),Array(3).fill([true,null,1]));assert.equal(calls.length,4);
 await groups();assert.equal(calls.length,4);
 now+=300000;answer=()=>reply({message:'down'},500);
 assert.deepEqual(state(await groups()),Array(3).fill([true,'unavailable',1]));
 now+=3600000;
 assert.deepEqual(state(await groups()),Array(3).fill([false,'unavailable',0]));
});

test('the owner\'s repositories are told apart whatever the capitals, and only a complete list allows an exact count',()=>{
 for(const login of [GITHUB_LOGIN,GITHUB_LOGIN.toLowerCase(),GITHUB_LOGIN.toUpperCase()])assert.equal(isOwnRepository(login+'/sample-fork'),true,login);
 for(const repo of [GITHUB_LOGIN+'-team/sample','sample-org/'+GITHUB_LOGIN,'sample-org/sample'])assert.equal(isOwnRepository(repo),false,repo);
 const at=(repo,number)=>({repo,number}),items=[at('a/one',3),at('b/two',9),at('a/one',1)];
 assert.deepEqual(byRepository(items),[{repo:'a/one',items:[items[0],items[2]]},{repo:'b/two',items:[items[1]]}]);
 const group={id:'authored',observedAt:'2027-01-01T00:00:00.000Z',failure:null,total:3,incomplete:false,items};
 assert.equal(isCompleteList(group),true);
 for(const change of [{total:4},{incomplete:true},{observedAt:null,failure:'unavailable',total:0,items:[]}])assert.equal(isCompleteList({...group,...change}),false);
});

test('the homepage card and the GitHub page share one read, and only a failed or old answer is asked for again',async()=>{
 let now=0,reads=0,failure=null;const list=id=>({id,observedAt:'2027-01-01T00:00:00.000Z',failure,total:0,incomplete:false,items:[]});
 const client=createGitHubClient(async()=>{reads++;return Response.json({ok:true,data:{groups:['authored','review','assigned'].map(list)}});},()=>now);
 const visit=async()=>{client.open();for(let i=0;i<200&&client.getSnapshot().pending;i++)await new Promise(r=>setImmediate(r));assert.equal(client.getSnapshot().pending,false);};
 // The homepage is left while its read is under way: the page takes that read over.
 client.open();client.close();await visit();assert.equal(reads,1);
 client.close();now+=299999;await visit();assert.equal(reads,1);
 now+=1;failure='rate_limited';await visit();assert.equal(reads,2);
 // An open view does not press GitHub after a failure, but the next view asks again.
 now+=60000;await visit();assert.equal(reads,2);
 client.close();await visit();assert.equal(reads,3);
});

test('the homepage card claims no more than was read, and never calls an unread list empty',()=>{
 const item=(repo,number)=>({repo,number,kind:'pr'}),mine=[1,2,3,4,5,6].map(n=>item(GITHUB_LOGIN+'/sample',n)),group={id:'authored',observedAt:'2027-01-01T00:00:00.000Z',failure:null,total:6,incomplete:false,items:mine};
 const said=(change,own)=>{const {count,items,more}=authoredPart({...group,...change},own,4);return [count,items.length,more];};
 assert.deepEqual([said({},true),said({},false)],[['6',4,'and 2 more'],['0',0,null]]);
 for(const change of [{total:40},{incomplete:true}]){assert.deepEqual([said(change,true),said(change,false)],[['at least 6',4,'and at least 2 more'],[null,0,null]]);assert.equal(emptyLine({...group,...change}),'None among those read.');}
 const unread={observedAt:null,failure:'unavailable',total:0,items:[]};
 assert.deepEqual(said(unread,true),[null,0,null]);assert.match(problem({...group,...unread},'these lists','Try again'),/so there may be open items\..*Press Try again/);
 const review=change=>reviewLine({...group,...change});
 assert.deepEqual([review({}),review({total:1,items:[mine[0]]}),review({incomplete:true}),review({failure:'unavailable'})],['6 pull requests are waiting for your review.','1 pull request is waiting for your review.','At least 6 pull requests are waiting for your review.','6 pull requests were waiting for your review when last read.']);
 for(const change of [unread,{total:0,items:[]},{total:0,items:[],incomplete:true}])assert.equal(review(change),null);
});
