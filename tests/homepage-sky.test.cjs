const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {festivalHref,groupFestivalYear,festivalEnglish,festivalLeave,festivalMatches,festivalTitle,hidingKey,homepageFestivals}=require('../.build/apps/web/src/modules/intelligence/festival-year-model.js');
const {festivalKey,hiddenFestivals}=require('../.build/packages/shared-core/hidden-festivals.js');
const {KANNADA_FESTIVAL_NAMES}=require('../.build/apps/web/src/modules/intelligence/festival-names.js');
const {festivalList,resolveWorkspaceRoute}=require('../.build/apps/web/src/modules/workspace/workspace-navigation.js');
const {festivalImage}=require('../.build/apps/web/src/modules/intelligence/festival-images.js');
const {FESTIVAL_PICTURE_NAMES,festivalAssetPath}=require('../.build/packages/shared-core/festival-assets.js');
const {reviewedKarnatakaCalendar}=require('../.build/apps/api/src/modules/intelligence/reviewed-karnataka-calendar.js');
const {skyAt,sunTimes,moonPhase,moonPath,tithiAt,tithiUntil,clockLabel,skyStyle,greetingAt,greetingEms,sunHeight}=require('../.build/apps/web/src/modules/workspace/sky-model.js');
const {snowShare,besideWords}=require('../.build/apps/web/src/modules/workspace/sky-snow.js');
const {WEATHER,sunThrough}=require('../.build/apps/web/src/modules/workspace/sky-tones.js');
const {homeHeadlines,upcomingFestivals,festivalDay,countdown,newsNotice,newsSwitchedOff}=require('../.build/apps/web/src/modules/workspace/home-briefing.js');
const {createResilientRead,staleNotice}=require('../.build/apps/web/src/modules/workspace/resilient-read.js');
const {createPublicNews}=require('../.build/apps/web/src/modules/workspace/public-news.js');
const {ReadError}=require('../.build/apps/web/src/core/scoped-read.js');
const {bannerWeather,weatherCondition}=require('../.build/packages/shared-core/weather.js');
const {prioritySentence}=require('../.build/apps/web/src/modules/workspace/home-priorities.js');
const ist=(day,time)=>Date.parse(day+'T'+time+':00+05:30'),near=(actual,h,m)=>assert.ok(Math.abs(actual-(h*60+m))<=5,clockLabel(actual));
test('Bengaluru sun times stay within five minutes across the year',()=>{let t=sunTimes(ist('2026-12-22','12:00'));near(t.sunrise,6,37);near(t.sunset,17,59);t=sunTimes(ist('2027-06-21','12:00'));near(t.sunrise,5,54);near(t.sunset,18,48);});
test('sky phases follow the IST clock on any host timezone',()=>{for(const [time,phase] of [['03:00','night'],['06:30','dawn'],['12:00','day'],['17:40','dusk'],['22:00','night']])assert.equal(skyAt(ist('2026-12-22',time)).phase,phase,time);});
test('sun and moon stay inside the banner for every minute',()=>{for(let m=0;m<1440;m++){const s=skyAt(ist('2026-12-22','00:00')+m*60000);assert.equal(s.minute,m);assert.ok(s.left>=3&&s.left<=97);assert.ok(s.top>=14&&s.top<=100,String(s.top));}});
test('the next sun event rolls over to tomorrow after sunset',()=>{assert.equal(skyAt(ist('2026-12-22','05:00')).next.kind,'Sunrise');assert.equal(skyAt(ist('2026-12-22','12:00')).next.kind,'Sunset');assert.equal(skyAt(ist('2026-12-22','20:00')).next.kind,'Sunrise');});
test('the lunar day and the drawn moon match published instants',()=>{
 // US Naval Observatory, UTC. The model may be five minutes out.
 for(const at of ['2026-01-18T19:52','2026-06-15T02:54','2026-08-12T17:37','2027-01-07T20:24'])for(const [side,name] of [[-5,'ಅಮಾವಾಸ್ಯೆ'],[5,'ಶುಕ್ಲ ಪಾಡ್ಯ']])assert.equal(tithiAt(Date.parse(at+'Z')+side*60000).name,name,at);
 for(const at of ['2026-01-03T10:03','2026-08-28T04:18','2026-12-24T01:28','2027-01-22T12:17'])for(const [side,name] of [[-5,'ಹುಣ್ಣಿಮೆ'],[5,'ಕೃಷ್ಣ ಪಾಡ್ಯ']])assert.equal(tithiAt(Date.parse(at+'Z')+side*60000).name,name,at);
 // Ends in a published panchanga, in India time.
 for(const [day,time,name] of [['2026-06-14','12:20','ಕೃಷ್ಣ ಚತುರ್ದಶಿ'],['2026-08-29','09:57','ಕೃಷ್ಣ ಪಾಡ್ಯ'],['2026-12-25','23:26','ಕೃಷ್ಣ ಬಿದಿಗೆ'],['2026-12-30','12:36','ಕೃಷ್ಣ ಸಪ್ತಮಿ'],['2027-01-21','21:30','ಶುಕ್ಲ ಚತುರ್ದಶಿ']]){
  const end=ist(day,time),tithi=tithiAt(end-6*60000);assert.equal(tithi.name,name);assert.ok(Math.abs(tithi.ends-end)<=5*60000,name);assert.notEqual(tithiAt(tithi.ends+1000).name,name);}
 const said=(day,time)=>{const now=ist(day,time);return tithiUntil(tithiAt(now),now);};
 assert.equal(said('2026-12-30','22:00'),'until 12:33 pm tomorrow');assert.equal(said('2026-12-30','09:00'),'until 12:36 pm');
});
test('there is no moon during Amavasya, a full one during Purnima, and a crescent on the right side between',()=>{
 assert.equal(moonPhase(ist('2027-01-07','05:00')),null);assert.equal(moonPhase(ist('2027-01-08','01:30')),null);
 for(const time of ['2027-01-21T22:00','2027-01-22T17:00'])assert.equal(moonPhase(Date.parse(time+':00+05:30')),.5);
 // The first sweep is the lit edge: 1 on the right, 0 on the left. The second bends the inner edge.
 const drawn=day=>{const [,edge,inner,side]=moonPath(moonPhase(ist(day,'22:00'))).match(/^M0 -30A30 30 0 0 ([01]) 0 30A([\d.]+) 30 0 0 ([01]) 0 -30Z$/);return [edge,side,Number(inner)];};
 for(const [day,edge,side] of [['2027-01-08','1','0'],['2027-02-04','0','1']]){const [a,b,inner]=drawn(day);assert.deepEqual([a,b],[edge,side],day);assert.ok(inner>24&&inner<27,'thin, but wide enough to see');}
 assert.deepEqual(drawn('2027-01-18').slice(0,2),['1','1']);assert.deepEqual(drawn('2027-01-25').slice(0,2),['0','0']);
});
test('the banner draws the reported weather, and one rule covers the banner and the weather card',()=>{
 const now=ist('2026-12-24','12:00'),drawn=(code,wind=5)=>bannerWeather({observedAt:new Date(now).toISOString(),current:{code,wind}},now);
 const expected={clear:[0,1],partly:[2],mist:[45,48],light:[51,53,55,56,57,61,63,66,80,81],heavy:[65,67,82,95,96,97,99],overcast:[3,71,73,75,77,85,86,42]};
 for(const [scene,codes] of Object.entries(expected))for(const code of codes)assert.equal(drawn(code),scene,'code '+code);
 for(const code of [0,1])assert.equal(weatherCondition(code).sky,'clear');
 // Wind shows only as faster cloud, so it never hides rain, mist or a grey sky.
 assert.equal(drawn(0,27.9),'clear');for(const code of [0,1,2])assert.equal(drawn(code,28),'wind');for(const [code,scene] of [[3,'overcast'],[45,'mist'],[61,'light'],[95,'heavy']])assert.equal(drawn(code,60),scene);
});
test('no weather hides the sun',()=>{
 for(const [name,look] of Object.entries(WEATHER))if(look.plate||look.deck||look.clouds||look.hazeFar||look.mistFar)assert.ok(sunThrough(look)>=.45,name);
});
test('falling snow is never drawn with rain or behind the greeting',()=>{
 for(const [name,{rain}] of Object.entries(WEATHER))assert.equal(snowShare(rain),name==='light'||name==='heavy'?0:1,name);
 const words=[{left:40,top:40,right:240,bottom:60},{left:40,top:80,right:540,bottom:130}];
 // Not even the edge of a flake touches the words, and away from them it is whole.
 for(const [x,y] of [[100,50],[300,100],[40,130],[245,50],[300,135]])assert.equal(besideWords(x,y,6,words),0,x+','+y);
 assert.equal(besideWords(300,200,6,words),1);assert.equal(besideWords(300,50,6,[]),1);const beside=besideWords(300,160,6,words);assert.ok(beside>0&&beside<1);
});
test('an old, missing or unreadable weather reading gives a clear sky',()=>{
 const now=ist('2026-12-24','12:00'),rain=observedAt=>bannerWeather({observedAt,current:{code:65,wind:5}},now),aged=minutes=>new Date(now-minutes*60000).toISOString();
 assert.equal(bannerWeather(null,now),'clear');assert.equal(rain('not a time'),'clear');assert.equal(rain(aged(181)),'clear');assert.equal(rain(aged(179)),'heavy');
});
test('clock labels and stored banner choice fail safe',()=>{assert.equal(clockLabel(0),'12:00 am');assert.equal(clockLabel(720),'12:00 pm');assert.equal(clockLabel(1061),'5:41 pm');for(const x of [null,'','x'])assert.equal(skyStyle(x),'living');assert.equal(skyStyle('still'),'still');assert.equal(skyStyle('calm'),'calm');});
test('banner sentence never assumes totals',()=>{const s=(o,t,carried)=>prioritySentence({overdue:{total:o},today:{total:t},...(carried===undefined?{}:{carried})});assert.equal(prioritySentence(null),null);assert.equal(s(0,0),'Nothing due today.');assert.equal(s(1,2),'2 due today and 1 carried over.');assert.equal(s(0,2),'2 due today.');assert.equal(s(3,0),'3 carried over, nothing else due today.');assert.equal(s(3,1,2),'2 due today and 2 carried over.','one due earlier today is still today’s');});
test('the greeting changes at midnight, 5 am, noon and 5 pm IST',()=>{for(const [time,greeting] of [['00:00','Good night'],['04:59','Good night'],['05:00','Good morning'],['11:59','Good morning'],['12:00','Good afternoon'],['16:59','Good afternoon'],['17:00','Good evening'],['23:59','Good evening']])assert.equal(greetingAt(ist('2026-12-23',time)),greeting,time);});
test('a longer greeting is sized smaller and the sun warms towards the horizon',()=>{assert.ok(greetingEms('Good afternoon, Aditya.')>greetingEms('Good evening, Aditya.'));assert.ok(greetingEms('Good morning, WWWW.')>greetingEms('Good morning, iiii.'));assert.equal(sunHeight(15),100);assert.ok(sunHeight(skyAt(ist('2026-12-22','07:00')).top)<sunHeight(skyAt(ist('2026-12-22','09:00')).top));assert.equal(sunHeight(100),0);});
const now=ist('2027-01-10','09:00'),headline=(id,category,date,kind='publisher_headline')=>({id,title:'Title '+id,category,date,kind}),festival=(id,date)=>({id,title:id,date,kind:'observance'});
const view=(items,status='fresh',calendar=[])=>({version:2,briefing:items?{freshness:{status,observedAt:new Date(now-3600000).toISOString()},coverage:'partial',data:{items}}:{freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null},calendar:{data:calendar}});
test('a quiet day has no lead instead of filler',()=>{const r=homeHeadlines(view([headline('a','national','2027-01-10')]),now);assert.equal(r.state,'current');assert.equal(r.lead,null);assert.deepEqual(r.more,[]);});
test('old or missing coverage is labelled, never hidden as current',()=>{assert.equal(homeHeadlines(view(null),now),null);assert.equal(homeHeadlines(view([headline('a','national','2027-01-09')],'stale'),now).state,'older');assert.equal(homeHeadlines(view([headline('a','national','2027-01-09')]),now+2*86400000).state,'older');});
test('the festival card lists Hindu festivals only: the next of any size, then major ones',()=>{const card=(rows,at)=>upcomingFestivals(view(null,'fresh',rows),at).map(f=>[f.festival.id,f.days,...f.sameDay]),reviewed=reviewedKarnatakaCalendar(ist('2026-12-24','09:00'));
 assert.deepEqual(card(reviewed,ist('2026-12-23','23:59')),[['datta-jayanti-2026',0],['makara-sankranti',23],['maha-shivaratri',73]]);
 assert.deepEqual(card(reviewed,ist('2026-12-24','00:00')),[['ellu-amavasya',14],['makara-sankranti',22],['maha-shivaratri',72]]);
 // The leave row for Ugadi never leads or repeats the festival, and another religion's never joins a shared day.
 assert.deepEqual(card([festival('ugadi-holiday','2027-04-07'),festival('good-friday','2027-04-07'),festival('huttari','2027-04-07'),festival('yugadi','2027-04-07')],now),[['yugadi',87,'ಹುತ್ತರಿ ಹಬ್ಬ']]);
 assert.deepEqual(card([festival('christmas','2027-12-25'),festival('republic-day','2027-01-26')],now),[]);});
test('a hidden festival leaves the homepage in every year, with its leave row and without its neighbours',()=>{const reviewed=reviewedKarnatakaCalendar(ist('2026-12-24','09:00')),card=(rows,at,...hidden)=>upcomingFestivals(view(null,'fresh',rows),at,3,new Set(hidden)).map(f=>[f.festival.id,...f.sameDay]),names=(date,...hidden)=>homepageFestivals(reviewed,new Set(hidden)).filter(e=>e.date===date).map(e=>e.id);
 assert.deepEqual(card(reviewed,ist('2026-12-23','09:00'),'datta-jayanti','makara-sankranti'),[['ellu-amavasya'],['maha-shivaratri'],['holi-colours']]);
 assert.deepEqual([names('2027-04-07'),names('2027-04-07','yugadi')],[['yugadi'],[]]);
 // The holiday for these two is the day after, under an id of its own. It goes and comes back with the festival, and other festivals on both days stay.
 for(const [festival,holiday,day,after,others] of [['deepavali-observance','deepavali','2027-10-29','2027-10-30',['bali-padyami']],['dasara-observance','vijaya-dashami','2027-10-09','2027-10-10',['mahanavami']]]){
  const both=(...hidden)=>[...names(day,...hidden),...names(after,...hidden)].sort(),row=id=>reviewed.find(e=>e.id===id);
  assert.deepEqual(both(),[festival,holiday,...others].sort());assert.deepEqual(both(festival),others);
  assert.deepEqual([festival,holiday,...others].map(id=>hidingKey(row(id),reviewed)),[festival,festival,...others]);
 }
 // Datta Jayanti comes back a year later under another id. The next festival on a shared day takes the lead.
 assert.deepEqual(['datta-jayanti-2026','datta-jayanti'].map(festivalKey),['datta-jayanti','datta-jayanti']);assert.equal(reviewed.filter(e=>festivalKey(e.id)==='datta-jayanti').length,2);assert.equal(homepageFestivals(reviewed,new Set(['datta-jayanti'])).some(e=>e.id.startsWith('datta')),false);
 const shared=[festival('yugadi','2027-04-07'),festival('huttari','2027-04-07')];assert.deepEqual([card(shared,now,'yugadi'),card(shared,now,'huttari'),card(shared,now,'yugadi','huttari')],[[['huttari']],[['yugadi']],[]]);
 // Dates of one festival share a name, and every id can be saved.
 const keys=[...new Set(reviewed.map(e=>festivalKey(e.id)))];assert.equal(hiddenFestivals(keys)?.length,keys.length);for(const key of keys)assert.equal(new Set(reviewed.filter(e=>festivalKey(e.id)===key).map(festivalTitle)).size,1,key);});
test('next festival counts IST days and skips past rows',()=>{const rows=[festival('ratha-saptami','2027-01-12'),festival('madhva-navami','2027-01-13'),festival('makara-sankranti','2027-01-15')],at=when=>upcomingFestivals(view(null,'fresh',rows),when);let r=at(now)[0];assert.equal(r.festival.id,'ratha-saptami');assert.equal(r.days,2);r=at(now)[1];assert.equal(r.festival.id,'makara-sankranti');assert.equal(r.title,'ಮಕರ ಸಂಕ್ರಾಂತಿ');assert.equal(r.days,5);r=at(ist('2027-01-15','00:01'));assert.equal(r.length,1);assert.equal(r[0].festival.id,'makara-sankranti');assert.equal(r[0].days,0);assert.equal(at(ist('2027-01-16','00:01')).length,0);});
test('the festival card names the full date and adds only a different year',()=>{assert.equal(festivalDay('2027-01-15',now),'Friday, 15 January');assert.equal(festivalDay('2027-01-15',ist('2026-12-23','08:00')),'Friday, 15 January 2027');assert.deepEqual([0,1,23].map(countdown),['Today','Tomorrow','in 23 days']);});
const settled=async(store,done=x=>!x.pending)=>{while(!done(store.getSnapshot()))await new Promise(next=>{const stop=store.subscribe(()=>{stop();next();});});return store.getSnapshot();};
test('a failed summary retries within its budget and keeps the last good value labelled',async()=>{
 let calls=0,current=true,answer=async()=>'first';const read=createResilientRead(()=>{calls++;return answer();},()=>current,[1,1]);
 read.load();assert.equal((await settled(read)).data,'first');assert.equal(staleNotice(read.getSnapshot(),'9:40'),null);
 answer=async()=>{throw new ReadError('timeout');};calls=0;read.load();const failed=await settled(read);assert.deepEqual(failed,{data:'first',pending:false,failure:'timeout'});assert.equal(calls,3);
 assert.equal(staleNotice(failed,'9:40'),'Showing 9:40 data. Couldn’t update: the server took too long to answer.');
 await new Promise(done=>setTimeout(done,20));assert.equal(calls,3,'no retry after the budget');
 answer=async()=>{current=false;throw new ReadError('ended');};calls=0;read.load();await settled(read);assert.equal(calls,1,'an ended session is never retried');
 current=true;answer=async()=>{throw new ReadError('declined');};calls=0;read.load();await settled(read,x=>x.failure!==null);read.cancel();await new Promise(done=>setTimeout(done,20));assert.equal(calls,1,'leaving the page cancels the retry');
});
test('due news is fetched once per window, never in a loop, and is never called retained',async()=>{
 const sources=['ht-india','ht-world','ht-technology'],none={freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
 const empty=nextAttemptAt=>({version:2,briefing:none,calendar:none,sources:sources.map(source=>({source,status:'unavailable',observedAt:null,nextAttemptAt}))});
 let posts=0,pressed=0,saved=empty(null);const session={verifyFeature:async()=>true,invalidate(){},canAccess:()=>true,csrfFor:()=>'csrf',subscribe:()=>()=>{}};
 const news=createPublicNews(session,'instance',async(_path,init)=>{if(init.method==='POST'){posts++;if(init.headers['X-PCC-News-Pressed']==='1')pressed++;assert.equal(init.headers['X-CSRF-Token'],'csrf');return new Response(null,{status:503});}return Response.json({ok:true,data:saved});});
 news.open();await settled(news.briefing);news.refreshIfDue();news.refreshIfDue();assert.match(newsNotice(news.briefing.getSnapshot().data,news.refreshing.getSnapshot(),Date.now()),/Fetching them now/);
 await settled(news.refreshing,x=>!x.running);await settled(news.briefing);news.open();await settled(news.briefing);news.refreshIfDue();news.resume();assert.equal(news.briefing.getSnapshot().pending,false);assert.equal(posts,1);
 const {result}=news.refreshing.getSnapshot(),view=news.briefing.getSnapshot().data;assert.deepEqual(result,{ok:false,failure:'declined'});assert.equal(newsNotice(view,{running:false,automatic:true,result},Date.now()),'Couldn’t fetch headlines: the server declined the request. Nothing is saved yet.');
 // Without a news policy the server names no feeds at all.
 const off={version:2,briefing:none,calendar:none};assert.equal(newsSwitchedOff(off),true);assert.equal(newsSwitchedOff(empty(null)),false);assert.match(newsNotice(off,{running:false,automatic:false,result:null},now),/^News is switched off/);
 assert.match(newsNotice(empty(new Date(now+3600000).toISOString()),{running:false,automatic:true,result:{ok:true,claimed:3,published:0}},now),/tried but returned no headlines\.$/);
 // Saved but older than the interval: refreshed once in the background and silent on failure.
 const observedAt=new Date(Date.now()-10*3600000).toISOString(),title='Synthetic court orders survey',date=new Date(Date.parse(observedAt)+19800000).toISOString().slice(0,10);
 const older=nextAttemptAt=>({...empty(null),sources:sources.map(source=>({source,status:'stale',observedAt,nextAttemptAt})),briefing:{freshness:{status:'stale',observedAt},coverage:'partial',data:{categories:Object.fromEntries(['karnataka','national','international','economy','technology','ai_ml','sport'].map(d=>[d,d==='national'?'partial':'unknown'])),items:[{id:'ht:101797829934101',source:'ht-india',title,category:'national',date,dateKind:'published',publisher:'Hindustan Times',url:'https://www.hindustantimes.com/india-news/story-101797829934101.html',kind:'publisher_headline',observedAt,acquisition:'feed'}]}}});
 saved=older(new Date(Date.now()-3600000).toISOString());news.resume();assert.equal(news.briefing.getSnapshot().pending,false,'nothing new is known yet');
 news.open();await settled(news.briefing);news.refreshIfDue();assert.equal(news.briefing.getSnapshot().data.briefing.data.items[0].title,title,'saved stories stay on screen');
 await settled(news.refreshing,x=>!x.running);await settled(news.briefing);news.refreshIfDue();news.resume();assert.equal(posts,2);assert.equal(newsNotice(news.briefing.getSnapshot().data,news.refreshing.getSnapshot(),Date.now()),null);
 // A recorded attempt opens a new window; one still closed starts nothing.
 saved=older(new Date(Date.now()+3600000).toISOString());news.open();await settled(news.briefing);news.refreshIfDue();assert.equal(posts,2);
 saved=older(new Date(Date.now()-1000).toISOString());news.open();await settled(news.briefing);news.refreshIfDue();await settled(news.refreshing,x=>!x.running);assert.deepEqual([posts,pressed],[3,0],'no automatic refresh counts as a press');
 news.refresh();assert.equal(news.refreshing.getSnapshot().running,true,'manual refresh always works');await settled(news.refreshing,x=>!x.running);assert.match(newsNotice(news.briefing.getSnapshot().data,news.refreshing.getSnapshot(),Date.now()),/Couldn’t refresh/);assert.deepEqual([posts,pressed],[4,1]);
 assert.match(newsNotice(saved,{running:false,automatic:false,result:{ok:true,claimed:0,published:0}},Date.now()),/^The feeds were checked less than five minutes ago\. Showing headlines saved [^.]+\.$/);
});
const {homeTopStories}=require('../.build/apps/web/src/modules/intelligence/public-intelligence-model.js');
const {importFeed,importReaderSnapshot,readerSnapshot,readerFeedUrls,fetchReaderGroup,readerHeadlineLink,readerImage}=require('../.build/apps/api/src/modules/intelligence/upstream/public-feeds.js');
const story=(id,category,title,date='2027-01-10')=>({id,category,title,date});
test('the homepage features real news and never buying advice',()=>{
 const guides=['My work-from-home desk needs a second screen, and these 27-inch monitors fit the budget','Waterproof CCTV cameras with night vision: 8 options for round-the-clock outdoor security and surveillance coverage','No watch face, no notifications, just health tracking: Is Google Fitbit Air the wearable you need?','5 Smart air purifiers under ₹15,000 with real-time AQI displays built for severe North India winter smog','Horoscope today: what the stars say about the budget'].map((t,i)=>story('g'+i,'technology',t));
 assert.deepEqual(homeTopStories(view(guides),now),[]);
 const real=[['international','Argentine court convicts six in Maradona homicide trial, doctor gets 10 years'],['national','Delhi court allows Congress leader P Chidambaram to travel abroad'],['international','Bangladesh bars ministers from making unapproved foreign policy remarks'],['karnataka','Karnataka assembly rejects delimitation-linked Constitution Amendment Bill'],['ai_ml','OpenAI launches GPT-6.2 Cyber, beats Google and Anthropic models in cybersecurity benchmark']].map(([c,t],i)=>story('r'+i,c,t));
 assert.deepEqual(homeTopStories(view([...guides,...real]),now).map(x=>x.id).sort(),['r0','r1','r2','r3','r4']);
 const top=homeTopStories(view([...real,story('dup','international','Bangladesh bars officials from making unapproved foreign policy remarks'),story('i3','international','Iraq drone strike kills 3, government declares emergency'),story('old','economy','RBI raises interest rates, rupee gains','2027-01-06')]),now);
 assert.equal(top.length,5);assert.equal(top.filter(x=>/^Bangladesh bars/.test(x.title)).length,1);assert.ok(top.filter(x=>x.category==='international').length<=2);assert.ok(!top.some(x=>x.id==='old'));
});
test('a full feed is trimmed to the saved size limit, keeps every desk and only a few further reports',()=>{
 const observedAt=new Date(now).toISOString(),policy={source:'ht-india',revision:1,validUntil:new Date(now+86400000).toISOString(),display:true,store:true,firstPartyMetadataOnly:true,allowFetch:true,allowAI:false};
 const titles=[...Array.from({length:90},(_,i)=>'Court orders subject'+i+' region'+i+' matter'+i),'Karnataka cabinet approves dam survey','Karnataka cabinet approves dam survey project','Karnataka cabinet approves dam survey','Dam survey approved by Karnataka cabinet','Cabinet in Karnataka approves dam survey plan','RBI imposes penalty on lender','India clinch series in Colombo ODI: captain shines'];
 const xml='<rss version="2.0"><channel>'+titles.map((t,i)=>'<item><title>'+t+'</title><link>https://www.hindustantimes.com/india-news/'+'long-slug-'.repeat(12)+'-1017978299'+String(1000+i)+'.html</link><pubDate>Sun, 10 Jan 2027 08:00:00 +0530</pubDate></item>').join('')+'</channel></rss>';
 const batch=importFeed('ht-india',xml,policy,observedAt,observedAt,()=>true),saved=readerSnapshot(batch);
 assert.ok(Buffer.byteLength(saved)<=8192);assert.deepEqual(importReaderSnapshot('ht-india',saved,policy,observedAt),batch);
 const kept=batch.items.map(x=>x.title);assert.equal(kept.filter(t=>/dam survey/i.test(t)).length,3,'one report, two further ones and no exact repeat');assert.ok(kept.includes('RBI imposes penalty on lender'));assert.ok(kept.some(t=>t.startsWith('India clinch')));assert.equal(kept.filter(t=>t.startsWith('Court')).length,8);
 assert.equal(importReaderSnapshot('ht-india',saved.replace('hindustantimes.com','example.com'),policy,observedAt),null);
});
test('a reader group merges its feeds, needs its primary one and accepts only its own sections',async()=>{
 const observedAt=new Date(now).toISOString(),policy={source:'ht-technology',revision:1,validUntil:new Date(now+86400000).toISOString(),display:true,store:true,firstPartyMetadataOnly:true,allowFetch:true,allowAI:false};
 const [ht,business,sport]=readerFeedUrls('ht-technology'),picture='https://th-i.thgim.com/public/incoming/a1/article71800001.ece/alternates/LANDSCAPE_1200/A%20photo.jpg';
 const item=(title,link)=>'<item><title>'+title+'</title><link>'+link+'</link><pubDate>Sun, 10 Jan 2027 08:00:00 +0530</pubDate><media:content medium="image" url="'+picture+'"/></item>';
 const rss=(...items)=>'<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>'+items.join('')+'</channel></rss>';
 const feeds={[ht]:rss(item('Chip plant approved','https://www.hindustantimes.com/technology/chip-plant-101797829934001.html')),[business]:rss(item('Lender posts figures','https://www.thehindu.com/business/Industry/lender/article71800001.ece'),item('Out of section','https://www.thehindu.com/news/national/other/article71800002.ece'),item('Lookalike host','https://www.thehindu.com.evil.example/business/x/article71800003.ece'))};
 const read=answers=>fetchReaderGroup('ht-technology',policy,observedAt,new AbortController().signal,async url=>{const r=answers[url]?new Response(answers[url],{headers:{'Content-Type':'application/xml'}}):new Response(null,{status:503});Object.defineProperty(r,'url',{value:url});return r;},url=>readerHeadlineLink('ht-technology',url)?.url===url);
 assert.ok(sport);const batch=await read(feeds);
 assert.deepEqual(batch.items.map(x=>[x.id,x.publisher]).sort(),[['ht:101797829934001','Hindustan Times'],['th:71800001','The Hindu']]);
 assert.equal(batch.items.find(x=>x.id==='th:71800001').image,picture.replace('1200','615'));
 assert.deepEqual(importReaderSnapshot('ht-technology',readerSnapshot(batch),policy,observedAt),batch);
 // Further feeds alone would overwrite the saved primary stories.
 const {[ht]:_primary,...furtherOnly}=feeds;assert.equal(await read(furtherOnly),null);
 assert.equal(await read({}),null);assert.equal(readerImage('ht-technology',picture.replace('th-i.thgim.com','th-i.thgim.com.evil.example')),null);
});
const {quickAddCommand,createQuickAdd}=require('../.build/apps/web/src/modules/productivity/quick-add.js');
test('quick add dates are whole IST days and never in the past',()=>{
 const late=ist('2027-01-10','23:59'),due=(choice,picked,at=late)=>quickAddCommand(' Water plants ',choice,picked??'',at)?.due;
 assert.equal(due('today'),'2027-01-10T18:29:59.999Z');assert.equal(due('today','',late+60000),'2027-01-11T18:29:59.999Z');assert.equal(due('tomorrow'),'2027-01-11T18:29:59.999Z');
 assert.equal(due('none'),null);assert.equal(quickAddCommand('x','pick','2027-01-09',late),null);assert.equal(quickAddCommand('x','pick','',late),null);assert.equal(quickAddCommand('  ','today','',late),null);
});
test('an uncertain quick add is only ever checked with its original key, never sent again',async()=>{
 const keys=[],checks=[];let fail='before',found=false;const form=quickAddCommand('Water plants','none','',now);
 const quick=createQuickAdd(onSend=>({create:async(_kind,_form,{key})=>{keys.push(key);if(fail==='before')throw Error('gate');onSend();if(fail)throw Error('lost');return {id:'t',kind:'task',revision:1};},reconcile:async original=>{checks.push(original.key);if(!found)throw Error('unknown');return {id:'t',kind:'task',revision:1};}}),()=>'key-'+keys.length);
 const run=async action=>{action();await new Promise(done=>setImmediate(done));return quick.getSnapshot();};
 assert.equal((await run(()=>quick.submit(form))).phase,'refused');fail='after';assert.equal((await run(()=>quick.submit(form))).phase,'unconfirmed');
 await run(()=>quick.submit(form));assert.deepEqual(keys,['key-0','key-1']);
 const unsure=await run(quick.check);assert.equal(unsure.phase,'unconfirmed');assert.equal(unsure.checked,true);assert.equal(unsure.saved,0);
 found=true;const done=await run(quick.check);assert.equal(done.phase,'idle');assert.equal(done.saved,1);assert.deepEqual(checks,['key-1','key-1']);
 fail='';quick.submit(form);quick.submit(form);await run(()=>{});assert.equal(keys.length,3,'a double click sends one task');
});
test('major festivals start at the current IST month and keep earlier dates apart',()=>{const rows=reviewedKarnatakaCalendar(ist('2027-01-01','00:30')),ids=months=>months.flatMap(m=>m.rows.map(e=>e.id));
 let y=groupFestivalYear(rows,'major',ist('2027-01-01','00:30'));assert.deepEqual(ids(y.earlier),['vaikuntha-ekadashi-2026','hanumad-vrata-2026','christmas-2026']);assert.equal(y.upcoming[0].month,'2027-01');assert.equal(y.nextId,'makara-sankranti');
 for(const id of ['ramzan-holiday','good-friday','eid-milad','christmas'])assert.ok(ids(y.upcoming).includes(id),id);for(const id of ['republic-day','ugadi-holiday','ratha-saptami'])assert.ok(!ids(y.upcoming).includes(id),id);
 y=groupFestivalYear(rows,'major',ist('2027-03-22','08:00'));assert.deepEqual(y.upcoming[0].rows.map(e=>e.id),['holi-colours','good-friday']);assert.equal(ids(y.earlier).at(-1),'ramzan-holiday');
 y=groupFestivalYear(rows,'major',ist('2028-01-02','09:00'));assert.equal(y.upcoming.length,0);assert.equal(y.nextId,null);});
test('holiday tags are short and untagged government dates stay in the holiday list',()=>{const now=ist('2027-01-01','00:30'),rows=reviewedKarnatakaCalendar(now),row=id=>rows.find(e=>e.id===id);
 const listed=groupFestivalYear(rows,'holiday',now),ids=[...listed.earlier,...listed.upcoming].flatMap(m=>m.rows.map(e=>e.id));
 for(const id of ['christmas','onam','yugadi','madhva-navami','kailpodh'])assert.ok(ids.includes(id),id);
 assert.deepEqual(['republic-day','madhva-navami','christmas'].map(id=>festivalLeave(row(id),'all')),['General holiday','Restricted holiday',null]);
 assert.deepEqual(['republic-day','madhva-navami'].map(id=>festivalLeave(row(id),'holiday')),[null,'Restricted holiday']);
 assert.equal(festivalEnglish(row('ugadi-holiday')),'Ugadi');
 // Leave under the festival's own name is one row that keeps both facts, and no date is named twice.
 for(const filter of ['holiday','hindu','all']){const {earlier,upcoming}=groupFestivalYear(rows,filter,now),all=[...earlier,...upcoming].flatMap(m=>m.rows),april=all.filter(e=>e.date==='2027-04-07');
  assert.deepEqual(april.map(e=>[e.id,e.kind,e.sources.length,festivalLeave(e,'all')]),[['yugadi','public_holiday',3,'General holiday']],filter);assert.equal(new Set(all.map(e=>e.date+festivalTitle(e))).size,all.length);}});
test('a festival link opens the list of its own kind, and that list holds the festival',()=>{const now=ist('2027-01-01','00:30'),rows=reviewedKarnatakaCalendar(now),row=id=>rows.find(e=>e.id===id);
 assert.deepEqual(['makara-sankranti','republic-day','christmas'].map(id=>festivalHref(row(id))),['/festivals/hindu/day/2027-01-15','/festivals/holidays/day/2027-01-26','/festivals/other/day/2027-12-25']);
 for(const e of rows){const {focus}=resolveWorkspaceRoute({pathname:festivalHref(e),hash:''},['calendar']),{earlier,upcoming}=groupFestivalYear(rows,festivalList(focus),now);
  assert.ok([...earlier,...upcoming].some(m=>m.rows.some(x=>x.date===focus.date&&festivalTitle(x)===festivalTitle(e))),e.id);}});
test('every Hindu festival is named in Kannada, and of the other dates only four leave rows',()=>{const rows=reviewedKarnatakaCalendar(ist('2027-01-01','00:30')),hindu=rows.filter(e=>festivalMatches(e,'hindu'));
 assert.deepEqual([...KANNADA_FESTIVAL_NAMES.keys()].sort(),[...hindu.map(e=>e.id),'ugadi-holiday','mahanavami','vijaya-dashami','deepavali'].sort());
 // Kannada words only, and one name for two festivals only when they are a year apart.
 for(const [id,name] of KANNADA_FESTIVAL_NAMES)assert.match(name,/^[\u0C80-\u0CFF]+(,? [\u0C80-\u0CFF]+)*$/,id);
 assert.equal(new Set(hindu.map(e=>festivalTitle(e)+e.date.slice(0,4))).size,hindu.length);
 assert.equal(festivalTitle({id:'a-later-festival',title:'A Later Festival'}),'A Later Festival');});
test('every calendar date has a shipped picture that matches its pinned digest',async()=>{const {festivalAssets}=await import('../scripts/pcc-festival-assets.mjs'),dir=path.join(__dirname,'../apps/web/public'),names=FESTIVAL_PICTURE_NAMES.map(festivalAssetPath);
 assert.deepEqual(Object.keys(festivalAssets).map(n=>'/assets/'+n).sort(),[...names].sort());assert.deepEqual(fs.readdirSync(path.join(dir,'assets')).filter(n=>n.startsWith('festival-')).sort(),Object.keys(festivalAssets).sort());
 for(const [name,digest] of Object.entries(festivalAssets))assert.equal(createHash('sha256').update(fs.readFileSync(path.join(dir,'assets',name))).digest('hex'),digest,name);
 for(const e of reviewedKarnatakaCalendar(ist('2027-01-01','00:30')))assert.ok(names.includes(festivalImage(e.id)?.src),e.id);assert.equal(festivalImage('unreviewed-date'),null);});
test('homepage list colours stay readable in every theme',()=>{
 const css=name=>fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/workspace/',name),'utf8'),home=css('workspace-home.css');
 const rgb=hex=>hex.slice(1).replace(/^(.)(.)(.)$/,'$1$1$2$2$3$3').match(/../g).map(x=>parseInt(x,16));
 const lum=c=>c.reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*(v<=10?v/3294.6:((v/255+.055)/1.055)**2.4),0);
 const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 const share=name=>Number(home.match(new RegExp('--'+name+':color-mix\\(in srgb,var\\(--[\\w-]+\\) (\\d+)%'))[1])/100;
 const mix=(a,b,p)=>a.map((v,i)=>v*p+b[i]*(1-p));
 const [,lightWarm]=home.match(/\.pcc-workspace\{--warm:(#\w+)/),[,darkThemes,darkWarm]=home.match(/\.pcc-workspace:is\(([^)]*)\)\{--warm:(#\w+)/);
 const palettes=[...css('workspace.css').matchAll(/\.pcc-workspace\[data-theme=(\w+)\]\{([^}]*)\}/g)];assert.ok(palettes.length>=6);
 for(const [,theme,body] of palettes){
  const t=Object.fromEntries([...body.matchAll(/--([\w-]+):(#[0-9a-f]+)/g)].map(x=>[x[1],rgb(x[2])]));
  const warm=rgb(darkThemes.includes('data-theme='+theme+']')?darkWarm:lightWarm);
  for(const [name,fore,back] of [['repeat',t.text,t.pale],['when it repeats',t.subtext,t.pale],['festival',warm,t.surface],['ticked',t['accent-ink'],t.accent]])assert.ok(ratio(fore,back)>=4.5,theme+' '+name);
  for(const [name,mark] of [['tick',mix(t.subtext,t.surface,share('line'))],['calendar mark',t.accent]])assert.ok(ratio(mark,t.surface)>=3,theme+' '+name);
 }
});
test('graph colours stand out from the panel and from each other, also with colour blindness',()=>{
 const css=fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/workspace/workspace.css'),'utf8'),sets=[['data','second','third','average','target','highlight'],['reading','reading-second','reading-third']];
 const linear=hex=>hex.slice(1).replace(/^(.)(.)(.)$/,'$1$1$2$2$3$3').match(/../g).map(x=>{const v=parseInt(x,16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
 const times=(m,v)=>m.map(row=>row.reduce((sum,x,i)=>sum+x*v[i],0)),lum=c=>times([[.2126,.7152,.0722]],c)[0];
 const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 // OKLab, scaled to 0-100.
 const lab=c=>times([[21.04542553,79.3617785,-.40720468],[197.79984951,-242.8592205,45.05937099],[2.59040371,78.27717662,-80.8675766]],times([[.4122214708,.5363325363,.0514459929],[.2119034982,.6806995451,.1073969566],[.0883024619,.2817188376,.6299787005]],c).map(Math.cbrt));
 // Machado, Oliveira and Fernandes (2009), full severity, applied to linear RGB.
 const sight={normal:[[1,0,0],[0,1,0],[0,0,1]],protanopia:[[.152286,1.052583,-.204868],[.114503,.786281,.099216],[-.003882,-.048116,1.051998]],deuteranopia:[[.367322,.860646,-.227968],[.280085,.672501,.047413],[-.01182,.04294,.968881]],tritanopia:[[1.255528,-.076749,-.178779],[-.078411,.930809,.147602],[.004733,.691367,.3039]]};
 const palettes=[...css.matchAll(/\.pcc-workspace\[data-theme=(\w+)\]\{([^}]*)\}/g)];assert.ok(palettes.length>=6);
 for(const [,theme,body] of palettes){
  const token=name=>linear(body.match(new RegExp('--'+name+':(#[0-9a-f]+)'))[1]);
  for(const role of sets.flat())assert.ok(ratio(token('chart-'+role),token('surface'))>=3,theme+' '+role+' on the panel');
  // Step bars also cross the two shaded areas.
  for(const name of ['green','orange'])assert.ok(ratio(token('chart-data'),token('chart-band-'+name))>=3,theme+' step bars on '+name);
  for(const roles of sets)for(const [name,matrix] of Object.entries(sight)){
   const seen=roles.map(role=>lab(times(matrix,token('chart-'+role)).map(v=>Math.min(1,Math.max(0,v)))));
   seen.forEach((a,i)=>seen.slice(0,i).forEach((b,j)=>assert.ok(Math.hypot(...a.map((v,k)=>v-b[k]))>=8,[theme,name,roles[i],roles[j]].join(' '))));
  }
 }
});
test('theme colour pairs stay readable and hover never removes a button fill',()=>{
 const css=fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/workspace/workspace.css'),'utf8');
 const lum=hex=>hex.slice(1).replace(/^(.)(.)(.)$/,'$1$1$2$2$3$3').match(/../g).reduce((sum,x,i)=>{const v=parseInt(x,16)/255;return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);},0);
 const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 for(const [,theme,body] of css.matchAll(/\.pcc-workspace\[data-theme=(\w+)\]\{([^}]*)\}/g)){
  const t=Object.fromEntries([...body.matchAll(/--([\w-]+):(#[0-9a-f]+)/g)].map(x=>[x[1],x[2]]));
  for(const back of ['bg','surface','pale','surface-soft'])for(const fore of ['text','subtext','accent'])assert.ok(ratio(t[fore],t[back])>=4.5,theme+' '+fore+' on '+back);
  assert.ok(ratio(t['accent-ink'],t.accent)>=4.5,theme+' ink on accent');
 }
 // The shared hover rule outranks selected and primary rules, so it may only lay a wash over them.
 const [,hover]=css.match(/button:not\(\.ws-sidebar button\):hover:not\(:disabled\)\{([^}]*)\}/);
 assert.match(hover,/^background-image:/);
});
// One card per news event.
const {groupNews}=require('../.build/packages/shared-core/news-groups.js');
let nextId=100;
const report=(title,date='2027-01-10',more={})=>({id:'ht:'+nextId++,title,date,category:'national',...more});
const cards=(...stories)=>groupNews(stories).map(e=>[e.lead,...e.others].map(h=>h.title));
// Invented headlines. [same event?, days apart, one, other]
const PAIRS=[
 [true,0,'14 killed in harvest crowd crush as Zambia sees second stampede in 3 days','Harvest charity event in Zambia turns deadly as stampede kills at least 13'],
 [true,0,'Bridge collapse in Patna kills six workers','Six workers dead after bridge collapses in Patna'],
 [true,0,'Tariff truce between Canada and Mexico extended by 90 days','Canada, Mexico extend tariff ceasefire for three months'],
 [true,0,'Colour ban at Vellore temple organised by trustees sparks protest','Vellore temple trustees organizing color ban face protest'],
 [true,0,'Fuel tanker explosion on Pune highway kills three','Three killed in fuel tanker blast on highway near Pune'],
 [true,1,'Magnitude 6.8 earthquake strikes Chile, tsunami alert issued','Chile hit by 6.8 magnitude earthquake; tsunami alert lifted'],
 [false,2,'Bridge collapse in Patna kills six workers','Six workers dead after bridge collapses in Patna'],
 // Two accidents: other places, or only the city and common words in common.
 [false,0,'Two killed as bus falls into gorge in Mandi','Four dead as bus plunges into gorge in Chamba'],
 [false,0,'Two students killed as car rams divider on Tilak Road in Bengaluru','Biker killed as lorry hits scooter near Yelahanka in Bengaluru'],
 [false,0,'Fire breaks out at garment factory in Surat, two dead','Fire at Surat chemical godown injures four'],
 // Two matches.
 [false,0,'India beat Kenya by six wickets in second T20I','India beat Kenya by 20 runs in third T20I'],
 [false,1,'India women beat Kenya to level hockey series','India women lose to Kenya in hockey series decider'],
 [false,0,'Mehta ton powers Mumbai past Kerala in Hazare Trophy','Rao ton powers Bengal past Kerala in Hazare Trophy'],
 // Two statements by one politician.
 [false,0,'Farmers will get loan relief by March, says Asha Rao','Asha Rao says new metro line will open by March'],
 // A new development on a later day.
 [false,1,'Jewellery heist at Kolar showroom','Three held over Kolar jewellery heist'],
 [false,1,'Hikers missing after avalanche near Manali','Hikers rescued a day after avalanche near Manali'],
 // Reports written every day, opposite rulings, and one frame around two subjects.
 [false,1,'Rupee falls 13 paise to 92.95 against U.S. dollar in early trade','Rupee rises 8 paise to 92.71 against U.S. dollar in early trade'],
 [false,0,'Court grants bail to Nandipur councillor in land case','Court rejects bail plea of Nandipur contractor in land case'],
 [false,0,'Water supply to be disrupted in Bengaluru on Monday','Power supply to be disrupted in Bengaluru on Monday'],
 [false,0,'BJP names candidates for Goa assembly polls','BJP names candidates for Punjab assembly polls'],
];
test('one event is one card, and two events stay two',()=>{
 for(const [same,days,one,other] of PAIRS){
  const pair=[report(one),report(other,'2027-01-'+(10+days))];
  assert.equal(groupNews(pair).length,same?1:2,one+' / '+other);assert.equal(groupNews(pair.reverse()).length,same?1:2,'the order given does not matter');
 }
});
test('stories are not chained through a third one, and none is lost',()=>{
 const a='Ferry sinks off Kochi harbour',b='Ferry sinks off Kochi harbour as dockers block fuel depot',c='Dockers block fuel depot in Kochi';
 assert.equal(cards(report(a),report(b)).length,1);assert.equal(cards(report(b),report(c)).length,1);
 const all=cards(report(a),report(b),report(c));assert.equal(all.length,2);assert.deepEqual(all.flat().sort(),[a,b,c].sort());
});
test('the newest report is the card, a picture decides within a day, and the more specific desk keeps it',()=>{
 const one='Bridge collapse in Patna kills six workers',two='Six workers dead after bridge collapses in Patna',lead=(...s)=>groupNews(s)[0].lead;
 assert.equal(lead(report(one),report(two)).title,two);
 assert.equal(lead(report(one,'2027-01-10',{image:'ht_1'}),report(two)).title,one);
 assert.equal(lead(report(one,'2027-01-09',{image:'ht_1'}),report(two)).title,two);
 assert.equal(lead(report(one,'2027-01-10',{category:'economy'}),report(two)).category,'economy');
});
