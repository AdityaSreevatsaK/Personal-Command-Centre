import test from 'node:test';
import a from 'node:assert/strict';
import {importFeed,preparePublicRefresh,FEEDS} from '../apps/api/src/modules/intelligence/upstream/public-feeds.ts';
const now='2026-12-17T07:00:00.000Z',ms=Date.parse(now);
const url='https://www.nist.gov/news-events/news/2026/12/synthetic-ai-standard';
const p={source:'nist-it',revision:1,validUntil:'2026-12-18T07:00:00.000Z',display:true,store:true,firstPartyMetadataOnly:true,allowFetch:true,allowAI:false};
const item=(link=url,title='Synthetic AI standard',date='Wed, 16 Dec 2026 12:00:00 GMT')=>'<item><title>'+title+'</title><link>'+link+'</link><pubDate>'+date+'</pubDate><description>SECRET_BODY</description></item>';
const rss=(...items)=>'<rss version="2.0"><channel>'+items.join('')+'</channel></rss>';
function inspect(raw,rights=()=>true){const e=[];const value=importFeed('nist-it',raw,p,now,now,rights,x=>e.push(x));a.equal(e.length,1);a.ok(!JSON.stringify(e).includes('SECRET_BODY'));a.ok(!JSON.stringify(e).includes('https:'));return {value,event:e[0]};}
test('distinguish XML, RSS root, item fields and entry cap without leaking content',()=>{for(const [raw,outcome] of [['<rss><channel>SECRET_BODY','xml_structure'],['<html>SECRET_BODY</html>','root_format'],['<rss version="2.0"><channel><item><title>SECRET_BODY</title></item></channel></rss>','item_fields'],[rss(...Array(49).fill(item())),'entry_cap']]){const {value,event}=inspect(raw);a.equal(value,null);a.equal(event.outcome,outcome);}});
test('separate invalid canonical metadata from independent rights rejection and accepted items',()=>{const {event,value}=inspect(rss(item('https://else.invalid/x'),item()),()=>false);a.equal(value,null);a.deepEqual(event,{stage:'parse',outcome:'no_eligible_items',entries:2,invalidMetadata:1,provenanceDenied:1,eligible:0});const ok=inspect(rss(item()));a.equal(ok.event.eligible,1);a.equal(ok.event.outcome,'accepted');a.equal(ok.value.items.length,1);a.ok(importFeed('nist-it',rss(item()),p,now,now,()=>true,()=>{throw Error('SECRET_BODY')}));});
test('transport distinguishes HTTP429, MIME, UTF8 and complete body before parser; one request only',async()=>{for(const [status,type,body,outcome] of [[429,'application/rss+xml','SECRET_BODY','rate_limited'],[200,'text/html','SECRET_BODY','unexpected_response'],[200,'application/rss+xml',new Uint8Array([255]),'utf8_failure'],[200,'application/rss+xml',rss(item()),'body_complete']]){const events=[];let calls=0;const value=await preparePublicRefresh('nist-it',p,null,()=>ms,new AbortController().signal,async link=>{calls++;a.equal(link,FEEDS['nist-it'].url);const response=new Response(body,{status,headers:{'content-type':type}});Object.defineProperty(response,'url',{value:link});return response;},()=>true,event=>events.push(event));a.equal(calls,1);a.equal(events[0].outcome,outcome);a.ok(!JSON.stringify(events).includes('SECRET_BODY'));a.equal(!!value,outcome==='body_complete');if(value)a.equal(events[1].outcome,'accepted');}});

test('observed 40-entry NIST envelope reaches exact provenance and keeps four selected items',()=>{
 const links=Array.from({length:40},(_,i)=>url.replace('synthetic-ai-standard','synthetic-ai-standard-'+String(i).padStart(2,'0')));
 const events=[];const eligible=new Set(links.slice(0,6));
 const batch=importFeed('nist-it',rss(...links.map(link=>item(link))),p,now,now,link=>eligible.has(link),event=>events.push(event));
 a.ok(batch);a.equal(batch.items.length,4);a.ok(batch.items.every(h=>eligible.has(h.url)));a.deepEqual(events,[{stage:'parse',outcome:'accepted',entries:40,invalidMetadata:0,provenanceDenied:34,eligible:6}]);
 const denied=[];a.equal(importFeed('nist-it',rss(...links.map(link=>item(link))),p,now,now,()=>false,event=>denied.push(event)),null);a.equal(denied[0].provenanceDenied,40);
 const other=[];a.equal(importFeed('pib',rss(...Array(33).fill(item())),{...p,source:'pib'},now,now,()=>true,event=>other.push(event)),null);a.equal(other[0].outcome,'entry_cap');a.equal(other[0].entries,33);
});
