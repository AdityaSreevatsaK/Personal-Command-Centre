import type {Festival} from './public-intelligence-model';
import {KANNADA_FESTIVAL_NAMES} from './festival-names';
import {festivalKey} from '../../../../../packages/shared-core/hidden-festivals';
import {workspaceHref} from '../workspace/workspace-navigation';
export type FestivalFilter='major'|'hindu'|'other'|'holiday'|'all';
type Detail=readonly [Exclude<FestivalFilter,'major'|'all'>,string];
const DETAILS:Readonly<Record<string,Detail>>={
  "makara-sankranti": [
    "hindu",
    "Harvest and solar transition into Makara; Kannada families often exchange ellu-bella."
  ],
  "republic-day": [
    "holiday",
    "Marks the adoption of India's Constitution in 1950."
  ],
  "maha-shivaratri": [
    "hindu",
    "Night of Shiva worship, fasting and vigil."
  ],
  "ramzan-holiday": [
    "other",
    "Eid al-Fitr marks the close of Ramadan; actual date depends on moon sighting."
  ],
  "good-friday": [
    "other",
    "Christian remembrance of Jesus' crucifixion."
  ],
  "ugadi-holiday": [
    "holiday",
    "Kannada lunar New Year."
  ],
  "ambedkar-jayanti": [
    "holiday",
    "Honours B R Ambedkar, jurist and architect of the Constitution."
  ],
  "may-day": [
    "holiday",
    "International Workers' Day recognises labour and workers' rights."
  ],
  "bakrid-holiday": [
    "other",
    "Eid al-Adha recalls Ibrahim's devotion; local moon sighting applies."
  ],
  "muharram-holiday": [
    "other",
    "Ashura remembrance during Muharram; local moon sighting applies."
  ],
  "vinayaka-vrata": [
    "hindu",
    "Ganesha Chaturthi honours Ganesha with home and community puja."
  ],
  "mahalaya": [
    "hindu",
    "New-moon remembrance of ancestors at the end of Pitru Paksha."
  ],
  "gandhi-jayanti": [
    "holiday",
    "Honours Mahatma Gandhi and his legacy of non-violence."
  ],
  "valmiki-jayanti": [
    "hindu",
    "Honours the sage traditionally credited with composing the Ramayana."
  ],
  "naraka-chaturdashi": [
    "hindu",
    "Deepavali observance associated with Narakasura's defeat; early oil baths and lamps are customary."
  ],
  "deepavali": [
    "holiday",
    "Lakshmi Puja is on 29 October."
  ],
  "kannada-rajyotsava": [
    "holiday",
    "Celebrates Karnataka's formation in 1956 and Kannada culture."
  ],
  "kanakadasa-jayanti": [
    "hindu",
    "Honours Kannada Haridasa poet and devotional composer Kanakadasa."
  ],
  "mahavira-jayanti": [
    "other",
    "Jain celebration of Mahavira's birth and teachings of non-violence."
  ],
  "basaveshwara-jayanti": [
    "hindu",
    "Honours Basavanna, Lingayat philosopher and social reformer; traditions vary."
  ],
  "eid-milad": [
    "other",
    "Commemorates Prophet Muhammad's birth in traditions that observe it; moon sighting applies."
  ],
  "mahanavami": [
    "holiday",
    "Regional Navami is 8 October."
  ],
  "vijaya-dashami": [
    "holiday",
    "Regional Dasara is 9 October."
  ],
  "christmas": [
    "other",
    "Christian celebration of Jesus' birth."
  ],
  "rama-navami": [
    "hindu",
    "Celebrates Rama's birth; Bengaluru has a longstanding Rama Navami music tradition."
  ],
  "hanuman-jayanti": [
    "hindu",
    "Chaitra Hanuman observance; Karnataka also observes a distinct Margashirsha date."
  ],
  "guru-purnima": [
    "hindu",
    "Full-moon day honouring teachers and spiritual gurus."
  ],
  "nagara-panchami": [
    "hindu",
    "Shravana serpent worship, including prayers at Naga shrines."
  ],
  "varalakshmi-vrat": [
    "hindu",
    "Friday before Shravana Hunnime devoted to Lakshmi and family wellbeing."
  ],
  "raksha-bandhan": [
    "hindu",
    "Celebrates sibling bonds through the tying of rakhi."
  ],
  "krishna-janmashtami": [
    "hindu",
    "Krishna's birth. Some traditions observe it on 24 August."
  ],
  "yugadi": [
    "hindu",
    "Kannada lunar New Year; bevu-bella symbolises accepting joy and hardship."
  ],
  "vasant-panchami": [
    "hindu",
    "Honours Saraswati, deity of learning and the arts."
  ],
  "ratha-saptami": [
    "hindu",
    "Surya worship, often with sunrise prayers."
  ],
  "madhva-navami": [
    "hindu",
    "Remembers Madhvacharya, whose Dvaita tradition has strong roots in Udupi."
  ],
  "kamana-habba": [
    "hindu",
    "Regional bonfire observance before the festival of colours."
  ],
  "holi-colours": [
    "hindu",
    "Spring festival celebrating renewal and fellowship."
  ],
  "bengaluru-karaga": [
    "hindu",
    "Dharmaraya Swamy Temple procession honours Draupadi as Shakti. Expected traditional date; confirm temple announcement."
  ],
  "akshaya-tritiya": [
    "hindu",
    "Associated with enduring merit, charity and auspicious beginnings."
  ],
  "narasimha-jayanti": [
    "hindu",
    "Celebrates Vishnu's Narasimha incarnation and protection of Prahlada."
  ],
  "buddha-purnima": [
    "other",
    "Buddhist commemoration of the Buddha's birth, enlightenment and passing in many traditions."
  ],
  "kara-hunnime": [
    "hindu",
    "North Karnataka full-moon farming observance honouring cattle and the sowing season."
  ],
  "devshayani-ekadashi": [
    "hindu",
    "Vishnu worship and fasting mark the traditional beginning of Chaturmas."
  ],
  "gowri-habba": [
    "hindu",
    "Swarna Gowri worship for family wellbeing, commonly before Ganesha Habba."
  ],
  "onam": [
    "hindu",
    "Malayali harvest festival remembering Mahabali, observed in Bengaluru as well."
  ],
  "ananta-vrata": [
    "hindu",
    "A vow dedicated to Vishnu as Ananta."
  ],
  "vishwakarma": [
    "hindu",
    "Honours the divine architect and the tools of craftspeople and workers."
  ],
  "navaratri": [
    "hindu",
    "Nine nights of Devi worship, including dolls displays and music in many southern homes."
  ],
  "ayudha-observance": [
    "hindu",
    "Honours tools, vehicles and instruments."
  ],
  "dasara-observance": [
    "hindu",
    "Victory of good over evil and auspicious learning. Official Mysuru procession date needs confirmation."
  ],
  "kaveri-sankramana": [
    "hindu",
    "Sacred river observance in Kodagu, especially Talakaveri."
  ],
  "deepavali-observance": [
    "hindu",
    "Festival of lights and Lakshmi worship."
  ],
  "bali-padyami": [
    "hindu",
    "Karnataka Deepavali observance remembering King Bali and Vamana."
  ],
  "tulasi-habba": [
    "hindu",
    "Ceremonial marriage of Tulasi and Vishnu in many Kannada households."
  ],
  "karthika-hunnime": [
    "hindu",
    "Kartika full-moon observance with lamps and temple worship."
  ],
  "guru-nanak-jayanti": [
    "other",
    "Honours Guru Nanak with prayer, kirtan and community meals."
  ],
  "kadalekai-parishe": [
    "hindu",
    "Basavanagudi groundnut fair near the Bull Temple. Expected traditional date; confirm organiser announcement."
  ],
  "hanumad-vrata": [
    "hindu",
    "Margashirsha Hanuman observance in Karnataka, distinct from Chaitra Hanuman Jayanti."
  ],
  "datta-jayanti": [
    "hindu",
    "Honours Dattatreya, a revered guru figure."
  ],
  "huttari": [
    "hindu",
    "Kodagu harvest festival."
  ],
  "independence-day": [
    "holiday",
    "Commemorates India's independence in 1947; falls on Sunday."
  ],
  "shab-e-barat": [
    "other",
    "Night of prayer and remembrance in many Muslim communities; lunar date may vary."
  ],
  "monthi-fest": [
    "other",
    "Christian feast with harvest traditions among coastal Karnataka Catholic communities."
  ],
  "christmas-eve": [
    "other",
    "Christian preparation for Christmas."
  ],
  "champa-shashti-2026": [
    "hindu",
    "Honours Subrahmanya, with Naga worship at shrines such as Kukke Subramanya."
  ],
  "dhanu-sankramana-2026": [
    "hindu",
    "Solar transition into Dhanu; begins Dhanurmasa, a month of early-morning Vishnu worship."
  ],
  "vaikuntha-ekadashi-2026": [
    "hindu",
    "Vishnu worship, fasting and temple visits through the Vaikuntha Dwara. There is none in 2027; the next is 8 January 2028."
  ],
  "hanumad-vrata-2026": [
    "hindu",
    "Margashirsha Hanuman observance in Karnataka, distinct from Chaitra Hanuman Jayanti."
  ],
  "datta-jayanti-2026": [
    "hindu",
    "Honours Dattatreya, a revered guru figure."
  ],
  "christmas-eve-2026": [
    "other",
    "Christian preparation for Christmas."
  ],
  "christmas-2026": [
    "other",
    "Christian celebration of Jesus' birth."
  ],
  "new-years-day": [
    "holiday",
    "First day of the Gregorian calendar year."
  ],
  "ellu-amavasya": [
    "hindu",
    "North Karnataka farm festival; families offer food to the fields and share a meal there."
  ],
  "jumat-ul-vida": [
    "other",
    "Last Friday of Ramadan, marked with congregational prayer; local moon sighting applies."
  ],
  "easter-sunday": [
    "other",
    "Christian celebration of Jesus' resurrection."
  ],
  "ramanujacharya-jayanti": [
    "hindu",
    "Honours Ramanujacharya, teacher of Vishishtadvaita, who has a long association with Melukote."
  ],
  "shankaracharya-jayanti": [
    "hindu",
    "Honours Adi Shankaracharya, teacher of Advaita. Some panchangs give 10 May."
  ],
  "bhimana-amavasya": [
    "hindu",
    "Kannada observance with Shiva and Parvati worship for the wellbeing of husbands and brothers."
  ],
  "rig-upakarma": [
    "hindu",
    "Rigvedic renewal of the sacred thread and of Vedic study."
  ],
  "yajur-upakarma": [
    "hindu",
    "Yajurvedic renewal of the sacred thread and of Vedic study."
  ],
  "kailpodh": [
    "hindu",
    "Kodava festival honouring weapons and farm tools after the paddy transplanting season."
  ],
  "narayana-guru-jayanti": [
    "hindu",
    "Honours Narayana Guru, spiritual teacher and social reformer."
  ],
  "dhanteras": [
    "hindu",
    "Opens the Deepavali season with Lakshmi and Dhanvantari worship."
  ],
  "champa-shashti": [
    "hindu",
    "Honours Subrahmanya, with Naga worship at shrines such as Kukke Subramanya. Some calendars give 3 December."
  ]
};
// The default list: widely celebrated festivals only, one row for each, under
// its everyday name. Leave rows that repeat a festival stay out, and so does the
// Chaitra Hanuman Jayanti, because Karnataka keeps the Margashirsha one.
// Festivals of other religions are here when they are Karnataka public holidays,
// including those that fall on a weekly holiday in 2027.
const MAJOR:ReadonlyMap<string,string>=new Map([
 ['vaikuntha-ekadashi-2026','Vaikuntha Ekadashi'],
 ['hanumad-vrata-2026','Hanuma Jayanti'],
 ['makara-sankranti','Makara Sankranti'],
 ['maha-shivaratri','Maha Shivaratri'],
 ['holi-colours','Holi'],
 ['yugadi','Ugadi'],
 ['rama-navami','Rama Navami'],
 ['akshaya-tritiya','Akshaya Tritiya'],
 ['guru-purnima','Guru Purnima'],
 ['nagara-panchami','Nagara Panchami'],
 ['varalakshmi-vrat','Varalakshmi Vrata'],
 ['raksha-bandhan','Raksha Bandhan'],
 ['krishna-janmashtami','Krishna Janmashtami'],
 ['gowri-habba','Gowri Habba'],
 ['vinayaka-vrata','Ganesha Chaturthi'],
 ['navaratri','Navaratri begins'],
 ['ayudha-observance','Ayudha Puja'],
 ['dasara-observance','Vijayadashami'],
 ['naraka-chaturdashi','Naraka Chaturdashi'],
 ['deepavali-observance','Deepavali'],
 ['bali-padyami','Bali Padyami'],
 ['hanumad-vrata','Hanuma Jayanti'],
 ['christmas-2026','Christmas'],
 ['ramzan-holiday','Eid al-Fitr'],
 ['good-friday','Good Friday'],
 ['mahavira-jayanti','Mahavira Jayanti'],
 ['bakrid-holiday','Eid al-Adha (Bakrid)'],
 ['muharram-holiday','Muharram'],
 ['eid-milad','Eid-Milad'],
 ['christmas','Christmas']
]);
export const isMajorFestival=(e:Pick<Festival,'id'>):boolean=>MAJOR.has(e.id);
// Source titles carry notes such as "(notified date)" that are not part of the name.
export const festivalName=(title:string):string=>title.replace(/ \(notified (?:date|holiday)\)$/,'');
// The everyday English name of a major festival; any other row keeps its reviewed name.
export const festivalEnglish=(e:Pick<Festival,'id'|'title'>):string=>MAJOR.get(e.id)??festivalName(e.title);
// The name to show, everywhere: in Kannada for a Hindu festival and its leave row, otherwise in English.
export const festivalTitle=(e:Pick<Festival,'id'|'title'>):string=>KANNADA_FESTIVAL_NAMES.get(e.id)??festivalEnglish(e);
const RESTRICTED=new Set(['madhva-navami','rama-navami','buddha-purnima','varalakshmi-vrat','gowri-habba','ananta-vrata','vishwakarma','kaveri-sankramana','huttari','monthi-fest','christmas-eve','christmas-eve-2026','new-years-day','jumat-ul-vida','ramanujacharya-jayanti','shankaracharya-jayanti','rig-upakarma','yajur-upakarma','narayana-guru-jayanti']);
const WEEKLY=new Set(['mahavira-jayanti','basaveshwara-jayanti','eid-milad','mahanavami','vijaya-dashami','independence-day','guru-nanak-jayanti','shab-e-barat','onam','kamana-habba']);
export function festivalDetail(e:Pick<Festival,'id'>):Detail{return DETAILS[e.id]??['other','Consult the reviewed source for observance details.'];}
// Opens a festival on its date, in the list of its own kind, so that it is always in that list.
export const festivalHref=(e:Pick<Festival,'id'|'date'>):string=>workspaceHref('calendar',{view:'day',date:e.date,filter:festivalDetail(e)[0]})!;
const GENERAL='General holiday';
// An empty tag is a date on the government list with no leave of its own: it
// stays under Government holidays without a tag.
function leaveTag(e:Festival):string|null{
 if(e.kind==='public_holiday')return GENERAL;
 if(e.id==='krishna-janmashtami')return 'Restricted holiday 24 Aug';
 if(e.id==='christmas')return '';
 if(e.id==='kailpodh')return 'Kodagu holiday';
 if(e.id==='kaveri-sankramana'||e.id==='huttari')return 'Restricted holiday · general in Kodagu';
 if(RESTRICTED.has(e.id))return 'Restricted holiday';
 if(WEEKLY.has(e.id))return '';
 return null;
}
// The Government holidays list already says a date is a holiday, so only the other kinds are tagged there.
export function festivalLeave(e:Festival,filter:FestivalFilter):string|null{
 const tag=leaveTag(e);
 return !tag||(filter==='holiday'&&tag===GENERAL)?null:tag;
}
export function festivalMatches(e:Festival,filter:FestivalFilter):boolean{if(filter==='major')return isMajorFestival(e);const [kind]=festivalDetail(e);return filter==='all'||(filter==='holiday'?(kind==='holiday'||leaveTag(e)!==null):kind===filter);}
// A leave row that says no more than a festival's name on its own date is that festival's day off, so
// the two are one row: the festival, as a public holiday, with the sources of both.
export function withLeave(rows:readonly Festival[]):readonly Festival[]{
 const same=(a:Festival,b:Festival)=>a.date===b.date&&festivalTitle(a)===festivalTitle(b),festivals=rows.filter(e=>e.kind!=='public_holiday');
 return rows.flatMap((e):readonly Festival[]=>{
  if(e.kind==='public_holiday')return festivals.some(x=>same(x,e))?[]:[e];
  const leave=rows.find(x=>x.kind==='public_holiday'&&same(x,e));
  return [leave?{...e,kind:leave.kind,sources:[...new Set([...e.sources,...leave.sources])]}:e];
 });
}
// The government list can give a festival's holiday on a day near it, as a row with an id of its own.
// That row is hidden and shown with the festival. A year apart, the same name is another row.
const HOLIDAY_WITHIN=3*86400000;
export function hidingKey(e:Festival,rows:readonly Festival[]):string{
 const listed=(x:Festival)=>festivalDetail(x)[0]==='holiday',near=(x:Festival)=>Math.abs(Date.parse(x.date)-Date.parse(e.date))<=HOLIDAY_WITHIN;
 const festival=listed(e)?rows.find(x=>!listed(x)&&near(x)&&festivalTitle(x)===festivalTitle(e)):undefined;
 return festivalKey((festival??e).id);
}
// The festivals the homepage may name. A leave row goes with the festival it is one row with.
export const homepageFestivals=(rows:readonly Festival[],hidden:ReadonlySet<string>):readonly Festival[]=>withLeave(rows).filter(e=>!hidden.has(hidingKey(e,rows)));
const MONTHS=['2026-12',...Array.from({length:12},(_,i)=>'2027-'+String(i+1).padStart(2,'0'))];
const istDay=(now:number)=>new Date(now+330*60000).toISOString().slice(0,10);
export type FestivalMonth=Readonly<{month:string;label:string;rows:readonly Festival[]}>;
export type FestivalYearView=Readonly<{earlier:readonly FestivalMonth[];upcoming:readonly FestivalMonth[];nextId:string|null}>;
export const festivalMonthLabel=(month:string):string=>new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z'));
// Starts at the current IST month and goes forward. Dates before today, including
// those earlier this month, are kept apart. Months with nothing in the chosen list are left out.
export function groupFestivalYear(rows:readonly Festival[],filter:FestivalFilter,now:number):FestivalYearView{
 const today=istDay(now),sorted=withLeave(rows).filter(e=>festivalMatches(e,filter)).sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
 const months=(dates:readonly Festival[]):readonly FestivalMonth[]=>MONTHS.map(month=>({month,label:festivalMonthLabel(month),rows:dates.filter(e=>e.date.startsWith(month+'-'))})).filter(m=>m.rows.length>0);
 const ahead=sorted.filter(e=>e.date>=today);
 return {earlier:months(sorted.filter(e=>e.date<today)),upcoming:months(ahead),nextId:ahead[0]?.id??null};
}
export const FESTIVAL_RANGE_END=festivalMonthLabel(MONTHS.at(-1)??'2027-12');
export function festivalDaysAway(date:string,now:number):string{
 const days=Math.round((Date.parse(date)-Date.parse(istDay(now)))/86400000);
 return days<0?'Past':days===0?'Today':days===1?'Tomorrow':'In '+days+' days';
}
const datePart=(date:string,options:Intl.DateTimeFormatOptions):string=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
export const festivalDateParts=(date:string)=>({day:datePart(date,{day:'numeric'}),month:datePart(date,{month:'short'}),weekday:datePart(date,{weekday:'long'})});
export const festivalPast=(date:string,now:number):boolean=>date<istDay(now);
const DRIK_KANNADA="https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=";
const SOURCE_LABELS:ReadonlyMap<string,string>=new Map([
 ['drikpanchang.com','Drik Panchang'],
 ['mypanchang.com','MyPanchang'],
 ['cosmapath.com','Cosmapath Kannada calendar'],
 ['stutimandir.com','Stuti Mandir'],
 ['sakshipost.com','Sakshi Post: Karnataka holidays 2026'],
 ['karnatakacalendar.in','Karnataka Calendar: government holidays 2027'],
 ['calendarkannada.com','Calendar Kannada'],
 ['dharmayana.in','Dharmayana'],
 ['prokerala.com','Prokerala']
]);
function sourceHost(url:string):string{try{return new URL(url).hostname.replace(/^www\./,'');}catch{return '';}}
export function festivalSourceLabel(url:string):string{
 if(url===DRIK_KANNADA+'2026')return 'Drik Panchang Kannada calendar 2026';
 if(url===DRIK_KANNADA+'2027')return 'Drik Panchang Kannada calendar 2027';
 return SOURCE_LABELS.get(sourceHost(url))??(url.endsWith('.pdf')?'Karnataka notification':'Reviewed source');
}
export function festivalContextLinks(e:Festival):readonly {url:string;label:string}[]{return e.id==='bengaluru-karaga'?[{url:'https://bengaluruurban.nic.in/en/festival/karaga/',label:'Bengaluru Urban district: Karaga'}]:e.id==='dasara-observance'?[{url:'https://www.incredibleindia.gov.in/en/festivals-and-events/mysuru-dasara',label:'Incredible India: Mysuru Dasara'}]:[];}
