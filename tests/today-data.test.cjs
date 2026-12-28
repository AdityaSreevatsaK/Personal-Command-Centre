const {test}=require('node:test');const assert=require('node:assert/strict');
const {fetchForecast,readForecast,forecastUrl,airQualityUrl}=require('../.build/apps/api/src/modules/weather/open-meteo.js');
const {decodeWeather,umbrellaAdvice,airQualityBand,uvBand}=require('../.build/packages/shared-core/weather.js');
const {longWeekends}=require('../.build/packages/shared-core/long-weekends.js');
const {reviewedKarnatakaCalendar}=require('../.build/apps/api/src/modules/intelligence/reviewed-karnataka-calendar.js');
const {sunDay,nextMoons,calendarProgress}=require('../.build/apps/web/src/modules/workspace/sky-model.js');
const ist=(day,time)=>Date.parse(day+'T'+time+':00+05:30');

test('air quality and UV are extras that never cost the forecast',async()=>{
 const now=ist('2026-12-23','10:00'),at=now/1000,midnight=ist('2026-12-23','00:00')/1000,list=(n,f)=>Array.from({length:n},(_,i)=>f(i));
 const forecast=()=>({utc_offset_seconds:19800,current_units:{temperature_2m:'°C',wind_speed_10m:'km/h'},current:{time:at,temperature_2m:24,apparent_temperature:25,relative_humidity_2m:60,wind_speed_10m:9,weather_code:2,is_day:1,uv_index:6.4},
  hourly:{time:list(72,i=>midnight+i*3600),temperature_2m:list(72,()=>23),precipitation_probability:list(72,i=>i===14?80:0),weather_code:list(72,()=>1),is_day:list(72,()=>1)},
  daily:{time:list(3,i=>midnight+i*86400),temperature_2m_max:[28,29,27],temperature_2m_min:[17,18,16],precipitation_probability_max:[80,10,null],weather_code:[61,2,3],uv_index_max:[8,7,null]}});
 const air={utc_offset_seconds:19800,current:{time:at,us_aqi:72,pm2_5:22.5,pm10:null}},place={label:'Sample',latitude:12.97,longitude:77.59};
 const read=(airReply,body=forecast())=>fetchForecast(place,async url=>{
  const isAir=url===airQualityUrl(place);if(isAir&&airReply===null)throw Error('offline');
  return Object.defineProperty(Response.json(isAir?airReply:body),'url',{value:url});
 },()=>now,new AbortController().signal);
 const full=await read(air);
 assert.deepEqual(full.air,{observedAt:new Date(now).toISOString(),usAqi:72,pm25:22.5,pm10:null});
 assert.equal(full.current.uv,6.4);assert.deepEqual(full.days.map(d=>d.uv),[8,7,null]);assert.deepEqual(decodeWeather(full),full);assert.equal(umbrellaAdvice(full,now),'take');
 for(const bad of [null,{},{...air,current:{...air.current,us_aqi:'72'}},{...air,current:{...air.current,time:at-86400}}]){const w=await read(bad);assert.equal(w.air,null);assert.equal(w.current.temperature,24);}
 const bare=forecast();delete bare.current.uv_index;delete bare.daily.uv_index_max;const w=await read(air,bare);assert.equal(w.current.uv,null);assert.deepEqual(w.days.map(d=>d.uv),[null,null,null]);
  // A provider that rejects the UV names still gets the earlier request answered.
 const asked=[],plain=await fetchForecast(place,async url=>{
  asked.push(url);const reply=url===airQualityUrl(place)?Response.json(air):url.includes('uv_index')?Response.json({error:true},{status:400}):Response.json(bare);
  return Object.defineProperty(reply,'url',{value:url});
 },()=>now,new AbortController().signal);
 assert.equal(plain.current.temperature,24);assert.equal(plain.air.usAqi,72);assert.deepEqual(asked.filter(u=>u!==airQualityUrl(place)),[forecastUrl(place),forecastUrl(place,false)]);assert.ok(!forecastUrl(place,false).includes('uv_index'));
 // Air that never answers is dropped before the forecast's own deadline.
 const started=Date.now(),waited=await fetchForecast(place,(url,init)=>url===airQualityUrl(place)
  ?new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason)))
  :Promise.resolve(Object.defineProperty(Response.json(forecast()),'url',{value:url})),()=>now,new AbortController().signal);
 assert.equal(waited.air,null);assert.equal(waited.current.temperature,24);assert.ok(Date.now()-started<3500);
 assert.ok(airQualityUrl(place).startsWith('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=12.97&longitude=77.59&'));
 assert.deepEqual([50,51,151].map(airQualityBand),['Good','Moderate','Unhealthy']);assert.deepEqual([2.4,2.5,11].map(uvBand),['Low','Moderate','Extreme']);
});

test('high and low carry the IST hour of the same reading, across the whole day',()=>{
 const now=ist('2026-12-23','14:10'),midnight=ist('2026-12-23','00:00')/1000,list=(n,f)=>Array.from({length:n},(_,i)=>f(i));
 const temperature=list(72,()=>22);
 // Today: the low has already passed, and the high is tied between 1 pm and 3 pm.
 temperature[5]=15.6;temperature[13]=28.4;temperature[15]=28.4;
 // Tomorrow: midnight and 11 pm belong to the day. The third day has a gap.
 temperature[24]=14;temperature[47]=30;temperature[50]=null;
 const body={utc_offset_seconds:19800,current_units:{temperature_2m:'°C',wind_speed_10m:'km/h'},current:{time:now/1000,temperature_2m:27,apparent_temperature:27,relative_humidity_2m:60,wind_speed_10m:9,weather_code:2,is_day:1},
  hourly:{time:list(72,i=>midnight+i*3600),temperature_2m:temperature,precipitation_probability:list(72,()=>0),weather_code:list(72,()=>1),is_day:list(72,()=>1)},
  daily:{time:list(3,i=>midnight+i*86400),temperature_2m_max:[29,30,27],temperature_2m_min:[15,14,16],precipitation_probability_max:[0,0,0],weather_code:[1,1,1]}};
 const weather=readForecast(body,'Sample',now),at=(day,time)=>new Date(ist(day,time)).toISOString();
 assert.equal(weather.hours[0].at,at('2026-12-23','14:00'));assert.equal(weather.hours.length,24);assert.equal(weather.hours[23].at,at('2026-12-24','13:00'));
 const [today,tomorrow,third]=weather.days;
 assert.deepEqual([today.high,today.highAt,today.low,today.lowAt],[28.4,at('2026-12-23','13:00'),15.6,at('2026-12-23','05:00')]);
 assert.deepEqual([tomorrow.high,tomorrow.highAt,tomorrow.low,tomorrow.lowAt],[30,at('2026-12-24','23:00'),14,at('2026-12-24','00:00')]);
 assert.deepEqual([third.high,third.low,'highAt' in third,'lowAt' in third],[27,16,false,false]);
 assert.deepEqual(decodeWeather(weather),weather);
 // A time outside its day, or only one of the pair, is refused.
 const {lowAt,...half}=today;
 for(const day of [{...today,highAt:at('2026-12-24','13:00')},half])assert.equal(decodeWeather({...weather,days:[day]}),null);
});

test('long weekends use only listed public holidays and at most one leave day',()=>{
 const row=(date,kind='public_holiday')=>({id:'h'+date,title:date,date,kind}),span=x=>[x.start,x.end,x.days,x.leave];
 // Thursday holiday: Friday off joins the weekend. Observances never count.
 const thursday=[row('2027-01-14'),row('2027-01-20','observance')],now=ist('2027-01-01','09:00');
 assert.deepEqual(longWeekends(thursday,now).map(span),[['2027-01-14','2027-01-17',4,'2027-01-15']]);
 assert.deepEqual(longWeekends(thursday,ist('2027-01-15','09:00')),[]);
 assert.deepEqual(longWeekends([row('2027-01-20','observance')],now),[]);
 // 16 January is a third Saturday, so it is a working day in the government pattern.
 assert.deepEqual(longWeekends([row('2027-01-15')],now,'second-fourth').map(span),[['2027-01-15','2027-01-17',3,'2027-01-16']]);
 assert.deepEqual(longWeekends([row('2027-01-15')],now).map(span),[['2027-01-15','2027-01-17',3,null]]);
 const at=ist('2026-12-23','09:00'),calendar=reviewedKarnatakaCalendar(at),found=longWeekends(calendar,at);
 assert.deepEqual(span(found[0]),['2026-12-25','2026-12-27',3,null]);
 for(const w of found){assert.ok(w.holidays.length>0);for(const h of w.holidays)assert.ok(calendar.some(r=>r.id===h.id&&r.date===h.date&&r.kind==='public_holiday'));}
});

test('moon dates, golden hour and calendar progress follow IST',()=>{
 // Published instants: new moon 8 April 2024 18:21 UTC (still 8 April in India), full moon 18 September 2024 02:34 UTC.
 assert.equal(nextMoons(ist('2024-04-01','12:00')).new,'2024-04-08');assert.equal(nextMoons(ist('2024-09-10','12:00')).full,'2024-09-18');
 assert.equal(nextMoons(ist('2024-09-18','23:00')).full,'2024-09-18');assert.equal(nextMoons(ist('2024-09-19','00:10')).full,'2024-10-17');
 const d=sunDay(ist('2026-12-23','12:00'));assert.equal(d.length,d.sunset-d.sunrise);
 for(const g of [d.morningGolden,d.eveningGolden])assert.ok(g.to-g.from>20&&g.to-g.from<45,String(g.to-g.from));
 assert.deepEqual(calendarProgress(ist('2027-01-01','00:00')),{year:{day:1,days:365,percent:0},month:{day:1,days:31,percent:0}});
 assert.deepEqual(calendarProgress(ist('2028-12-31','23:59')).year,{day:366,days:366,percent:99});
});
