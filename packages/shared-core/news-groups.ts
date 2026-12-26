// Which headlines report the same event. Plain word rules on the title and date: no AI,
// no network, no reader data. A wrong match is worse than a missed one, so every rule in
// `match` has to hold. docs/modules/feature-tranche.md explains them in plain words.
type Dated=Readonly<{title:string;date:string}>;
type Story=Dated&Readonly<{id:string;category:string;image?:string}>;
export type NewsEvent<T>=Readonly<{lead:T;others:readonly T[]}>;
// Points of a shared word. A name is a word the publisher capitalises inside a sentence.
const NAME=2,PLAIN=1,COMMON=0.5;
// Points needed from shared words that are not names, and how much of the shorter
// headline both must share. Without a shared name only near copies pass.
const ENOUGH=2,ENOUGH_WITHOUT_NAME=4,SAME_DAY_SHARE=0.5,NEXT_DAY_SHARE=0.7;
const list=(text:string)=>text.split(' ');
const stem=(word:string):string=>{
 let w=word;
 if(w.length>3)w=w.replace(/ies$/,'y').replace(/(ss|us|sh|ch|x|z)es$/,'$1').replace(/([^su])s$/,'$1');
 if(w.length>5)w=w.replace(/ian$/,'ia');
 if(w.length>5&&/(?:ed|ing)$/.test(w)){const base=w.replace(/(?:ed|ing)$/,'');if(base.length>3)w=base.replace(/([^aeiouls])\1$/,'$1');}
 // One form for colour and color, organise and organize, raise and raised.
 return w.length>4?w.replace(/our$/,'or').replace(/is(e?)$/,'iz$1').replace(/e$/,''):w;
};
const stems=(text:string):ReadonlySet<string>=>new Set(list(text).map(stem));
// Different words for one thing.
const SAME=new Map(list('dead:kill death:kill die:kill deadly:kill fatal:kill toll:kill truce:ceasefire explosion:blast explode:blast poll:election crush:stampede jet:aircraft cop:police shot:shoot govt:government centre:center diplomatic:diplomat').map(pair=>{const [from='',to='']=pair.split(':');return [stem(from),stem(to)] as const;}));
const IGNORED=stems('a about across after again against ahead all along also amid among an and another any are around as at away back be because been before behind being between both but by call can come could day did do does down during each early ever few first for from get give go had has have he her here his how i if in into is it its just keep key know last late latest least leave like made make may me might more most much must my near never new next no not now of off old on once one only or other our out over own per put report said say see seen set she should show since so some still such take tell than that the their them then there these they this those through till time to today too turn two three four five six under until up us very via want was way we week well were what when where which while who whom why will with within without would year yet yesterday you your chief cm dr minister mr mrs pm president prime u.s monday tuesday wednesday thursday friday saturday sunday january february april june july august september october november december');
// Said so often that sharing them proves little. Market words are here because the same
// report is written every day.
const OFTEN=stems('accuse action aircraft announce approve arrest attack ban bangalore bank bengaluru big bill bjp body boy budget case center charge christmas city claim clear concern congress country court crisis cup deal delhi demand district dollar drop election end event face fall family fear film final fire fund game girl government group head high hindu hit hold home hospital house incident india injure issue join karnataka kill launch lead leader life lose low major man march market match medal meet meeting men message military minority model modi month move national nifty offer office officer official open operation opposition order paise party people pilgrim plan player point police potential price probe propose protest race raise record release rescue result return review right rise road rule rupee rush sai school score season security seek sensex series session share sign speak special stage start state statement stock stop strike student supporter t20i team tension test threat title top tour trade tribute trophy trump unveil urge user victim victory village visit vote warn win woman women work worker world yatra young youth');
// On a later day, one of these in only one headline is a new development, not a repeat.
const DEVELOPMENT=stems('acquit arrest bail charge confess convict detain exhume find found held hold identify jail nab quash recover remand resume rescue sentence surrender suspend trace verdict');
// One headline says the first and the other the second: two rulings, two matches, two days.
const UP=stems('accept allow approve beat gain grant jump rally rise surge win'),DOWN=stems('crash decline deny drop fall lose refuse reject slide slip slump tumble');
const ORDINALS=list('first second third fourth fifth sixth seventh eighth ninth tenth');
type Words=Readonly<{title:string;points:ReadonlyMap<string,number>;openers:ReadonlySet<string>;ordinal:string|null;direction:number;developments:string}>;
function read(title:string):Words{
 const text=title.normalize('NFKD').replace(/\p{M}/gu,'').replace(/[’‘]/g,"'").replace(/'s\b/g,'');
 const found=[...text.matchAll(/[A-Za-z](?:[A-Za-z0-9]|\.(?=[A-Za-z]))*/g)];
 // A Headline In Capitals Like This says nothing about which words are names.
 const long=found.filter(m=>m[0].length>3),capitals=long.filter(m=>/^[A-Z]/.test(m[0])).length>long.length*0.75;
 const points=new Map<string,number>(),openers=new Set<string>(),developments=new Set<string>();
 let ordinal:string|null=null,up=0,down=0;
 for(const m of found){
  const lower=m[0].toLowerCase(),base=stem(lower),word=SAME.get(base)??base;
  if(ORDINALS.includes(lower)){ordinal=lower;continue;}
  if(UP.has(word))up=1;
  if(DOWN.has(word))down=1;
  if(DEVELOPMENT.has(word))developments.add(word);
  if(word.length<2||IGNORED.has(base))continue;
  // The first word is capitalised anyway, so it is a name only before another ("Asha Rao").
  const opens=/(?:^|[:.?!|;–—]\s*|(?:^|\s)["'“])$/.test(text.slice(0,m.index))&&!/^ [A-Z]/.test(text.slice(m.index+m[0].length));
  if(opens)openers.add(word);
  const value=OFTEN.has(word)?COMMON:!capitals&&!opens&&/^[A-Z]/.test(m[0])?NAME:PLAIN;
  points.set(word,Math.max(value,points.get(word)??0));
 }
 return {title:title.toLowerCase().replace(/\s+/g,' ').trim(),points,openers,ordinal,direction:up-down,developments:[...developments].sort().join()};
}
const daysApart=(a:Dated,b:Dated)=>Math.abs(Date.parse(a.date)-Date.parse(b.date))/86400000;
function match(a:Words,b:Words,days:number):boolean{
 if(days>1)return false;
 if(a.title===b.title)return true;
 // "Second Test" and "third Test" are two matches.
 if(a.ordinal&&b.ordinal&&a.ordinal!==b.ordinal)return false;
 if(a.direction*b.direction<0||days>0&&a.developments!==b.developments)return false;
 // Each names a person or place that the other does not: two accidents, two teams.
 const alone=(x:Words,y:Words)=>[...x.points].some(([word,value])=>value===NAME&&!y.points.has(word));
 if(alone(a,b)&&alone(b,a))return false;
 const worth=(word:string)=>Math.max(a.points.get(word)??0,b.points.get(word)??0);
 const size=(x:Words)=>[...x.points.keys()].reduce((sum,word)=>sum+worth(word),0);
 let names=0,happening=0,telling=false;
 for(const word of a.points.keys())if(b.points.has(word)){
  const value=worth(word);
  // A word that opens both may be a name, so it does not show that the same thing happened.
  if(value===NAME||a.openers.has(word)&&b.openers.has(word))names+=value;
  else{happening+=value;telling||=value===PLAIN;}
 }
 return telling&&happening>=(names?ENOUGH:ENOUGH_WITHOUT_NAME)&&(names+happening)/Math.min(size(a),size(b))>=(days?NEXT_DAY_SHARE:SAME_DAY_SHARE);
}
// Newest first. On one day a story with a picture comes first, then the later article number.
const byNewest=(a:Story,b:Story)=>b.date.localeCompare(a.date)||Number(!a.image)-Number(!b.image)||b.id.length-a.id.length||(a.id<b.id?1:a.id>b.id?-1:0);
// An event on two desks goes to the more specific one, as single headlines are filed.
const HOMES=['sport','karnataka','ai_ml','technology','economy','politics','national','international'];
// One entry per event, in the order the first of its reports was given. A report joins only
// if it matches every report already there, so unlike stories are never linked by a third.
export function groupNews<T extends Story>(items:readonly T[]):readonly NewsEvent<T>[]{
 const groups:{story:T;words:Words}[][]=[];
 for(const story of [...items].sort(byNewest)){
  const entry={story,words:read(story.title)},group=groups.find(g=>g.every(x=>match(x.words,entry.words,daysApart(x.story,story))));
  if(group)group.push(entry);else groups.push([entry]);
 }
 const place=new Map(items.map((story,i)=>[story.id,i])),first=(event:NewsEvent<T>)=>Math.min(...[event.lead,...event.others].map(h=>place.get(h.id)??0));
 return groups.flatMap(group=>{
  const [lead,...others]=group.map(x=>x.story);if(!lead)return [];
  const category=group.map(x=>x.story.category).sort((a,b)=>HOMES.indexOf(a)-HOMES.indexOf(b))[0];
  return [{lead:category===lead.category?lead:{...lead,category},others}];
 }).sort((a,b)=>first(a)-first(b));
}
// For a desk with a fixed number of places: true if the story should have one. A further
// report of a kept event may use up to `limit` of them. The rest, and a publisher's exact
// repeats, leave their place to another story, so offer the best ranked one first.
export function deskPlaces(limit:number):(story:Dated&Readonly<{publisher:string}>,desk:string|null)=>boolean{
 const kept:{story:Dated;words:Words}[]=[],repeats=new Set<string>(),further=new Map<string|null,number>();
 return (story,desk)=>{
  const words=read(story.title),repeat=story.publisher+'|'+words.title;if(repeats.has(repeat))return false;
  if(kept.some(x=>match(x.words,words,daysApart(x.story,story)))){const used=further.get(desk)??0;if(used>=limit)return false;further.set(desk,used+1);}
  repeats.add(repeat);kept.push({story,words});return true;
 };
}
