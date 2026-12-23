// Deterministic desks and importance for public headlines. Uses the title and the
// source feed only: no AI, no network, no reader data. Subject matter and stakes
// decide the score, never a party, person or viewpoint.
export const NEWS_DESKS=['karnataka','national','international','economy','technology','ai_ml','sport'] as const;
export type NewsDesk=typeof NEWS_DESKS[number];
// A headline needs an institution or a serious subject plus a concrete event.
export const HOME_NEWS_THRESHOLD=4,HOME_NEWS_LIMIT=5;
const any=(...terms:string[])=>new RegExp('\\b(?:'+terms.join('|')+')\\b','i');
const SIGNALS:readonly (readonly [RegExp,number])[]=[
 // Institutions of state and law.
 [any('parliament','lok sabha','rajya sabha','supreme court','high court','hc','courts?','tribunal','judges?','cabinet','(?:prime|chief) minister','president','government','govt','centre','ministry','ministers?','senate','congress(?: passes| approves)','white house','us house','election commission','eci','electoral','elections?','assembly','legislature','constitution(?:al)?','lokayukta','cbi','nia','interpol','bill','policy','regulators?','watchdog'),2],
 // A decision or a change, not a remark about one.
 [any('approves?','approved','passes','passed','rejects?','rejected','bans?','banned','bars?','barred','allows?','rules?','ruled','orders?','ordered','convicts?','convicted','sentenced?','jailed','acquits?','commutes?','upholds?','quashe[sd]','revokes?','tightens?','eases?','suspends?','suspended','grounded','declares?','signs?','signed','launch(?:es|ed)?','unveils?','releases?','acquires?','acquisition','merger','imposes?','penalty','introduces?','clears?','nod','green signal','recognition','resigns?','sacks?','appointed','summons','raids?','charges','files?','strikes? down','publishes','reports first','sues','delays?','withdraws?','reverses?','surrender','announces?'),2],
 // Diplomacy, security and conflict.
 [any('foreign policy','diploma(?:cy|tic|ts?)','geopolitic(?:s|al)','treaty','ceasefire','sanctions?','tariffs?','trade (?:deals?|pacts?|truce|war)','export controls?','visas?','immigration','refugees','war','air ?strikes?','drone strikes?','missiles?','troops','military','navy','army','borders?','nuclear','chemical weapons?','national security','mea','united nations','terror(?:ists?|ism)?','hostages?','delimitation'),2],
 // Disasters, outbreaks and loss of life.
 [any('killed','kills?','dead','deaths?','die[sd]?','landslide','mudslide','earthquake','floods?','cyclone','avalanches?','stampede','tsunami','wildfires?','explosion','(?:mine|car) blast','mine tragedy','outbreak','virus cases','epidemic','emergency','evacuat(?:ed|ion)'),2],
 // Many people affected.
 [/\b(?:\d{2,}|dozens|hundreds|thousands|lakhs?)\s+(?:[\w’'-]+\s+){0,2}(?:killed|dead|miners|people|passengers|missing|injured|still)\b|\bkill(?:s|ed)?\s+(?:at least\s+|over\s+)?\d{2,}\b/i,2],
 // Economy and business.
 [any('rbi','sebi','gst','inflation','gdp','interest rates?','central bank','budget','fiscal','economy','economic','exports?','imports?','rupee','sensex','nifty','stock markets?','crude oil','fuel shortage','layoffs?','bankrupt(?:cy)?','ipo','fdi','core sector','unemployment','subsid(?:y|ies)'),2],
 [/(?:₹|\$|\brs\.?\s?)\s?[\d,.]+\s?-?(?:lakh crore|crore|billion|bn|trillion)\b/i,2],
 // Technology, science and AI with consequences beyond a purchase.
 [any('cyber ?(?:attacks?|security|fraud|incident)','cyberattacks?','data breach','semiconductors?','chip(?:s|makers?)?','data cent(?:re|er)s?','spacex','isro','nasa','satellite','orbit','artificial intelligence','ai (?:models?|labs?|agents?|safety|law|rules?)','(?:new|claude|gemini|gpt) models?','gpt-[\\d.]+','openai','anthropic','deepmind','nvidia','antitrust','competition regulator','outage'),2],
 // Public welfare.
 [any('healthcare','vaccines?','hospitals?','neet(?:-ug)?','reservation','caste survey','pollution','aqi','climate','heatwave','water scarcity','drinking water','railways?','metro','airports?','road safety','statutory'),1],
 // Sport with a result or a consequence.
 [any('wins? (?:gold|title|final|series|test)','clinch(?:es)? (?:gold|title|series)','world (?:cup|champions?(?:hip)?)','olympics?','test win','(?:t20i|odi|test)[:,]','grand slam','border-gavaskar','captain for','retires?'),2],
 // Buying advice and product round-ups.
 [any('best\\s+\\d+','top\\s+\\d+','\\d+\\s+(?:best|options|picks|smart|compact|budget|affordable|stylish|must-have|ai voice)\\b[^.]*','buy(?:ing)? guide','deals? (?:on|of the day)','discounts?','(?:amazon|flipkart|festive|clearance) sale','shopping','price (?:drop|cut)','gift (?:guide|ideas)','must-have','(?:hands-on|product) review','review:','worth (?:buying|it|the money)','(?:the )?(?:wearable|phone|laptop|one|gadget|tv) (?:you|for you)','fits? (?:the|your|any) budget','budget (?:phones?|laptops?|vacuum|tvs?|earbuds)','looking for a','want to see your','i\'d (?:consider|buy|pick)','air (?:fryers?|purifiers?)','vacuum cleaners?','coffee machines?','monitors fit','cctv cameras','earbuds','smartwatch(?:es)?','power banks?','geysers?','(?:room )?heaters?'),-9],
 [/\bunder\s+(?:rs\.?\s*|₹\s*|\$)\s*[\d,]+(?![\d.]|,\d|\s*(?:bn|billion|m|million|crore|lakh)\b)|\bvs\.?\s+iphone\b|\bdo (?:you|i) (?:really )?need\b|\byou need\?$|\bneeds a second screen\b/i,-9],
 // Lifestyle, astrology, celebrity and games.
 [any('horoscopes?','astrolog(?:y|er|ical)','zodiac','tarot','numerology','vastu','quiz','crossword','wordle','recipes?','skincare','fashion','red carpet','dating','box office','reality show','trailer','royal wedding','celebrit(?:y|ies)','weight loss','beauty queen','spotted with','cameo','virtual wedding','webcast','photos','in pics','year in review'),-6],
 // Curiosities that carry a serious word but no public consequence.
 [any('viral','netizens','internet reacts','quarrel','dinosaur','shipwreck','archaeologists?','gold hunter','hamster','nugget','ancient','optical illusion','magic mushroom','coal in his stocking'),-4],
 // Advice, explainers and rolling recaps.
 [any('how to','here’s what to know','here\'s what to know','step-by-step','steps to','check who','how many','your money','what to know','big stories','explained','meet the','lessons'),-3],
 [/\bLIVE\b/,-3],
 // Race cards and form guides.
 [/\b(?:races|track):|\bfeature event\b|\brace club cup\b/i,-6],
 // Reaction and rhetoric: someone said something.
 [any('slams?','mocks?','mocking','ridicules?','jibe','(?:veiled )?dig','hits back','flak','hails?','shake hands','hug','renews','jungle raj','memes?','offers full-day','plays down','laid to rest','tributes','calls it','brain fever'),-3],
 // Individual crime, grave but rarely national news.
 [any('wife','husband','father','mother','son','campground','\\d+-year-old (?:son|daughter|girl|boy|man|woman)','girlfriend','boyfriend','daughter','mom','rape[d]?','gang-raped','raped','robbers?','stolen','stealing','jewellery','trash bags','hit-and-run','semi-naked','peddler','red-handed','teen','missing woman'),-3],
];
export function newsImportance(title:string):number{
 let score=0;for(const [pattern,weight] of SIGNALS)if(pattern.test(title))score+=weight;
 return score;
}
// Below zero is buying advice, lifestyle or trivia: listed last, never featured.
export const lowImportance=(title:string)=>newsImportance(title)<0;

const SPORT=any('cricket','t20is?','odis?','ipl','bcci','wpl','fifa','isl','olympics?','world cup','premier league','grand slam','test series','hazare trophy','ranji','wrestling','badminton','kabaddi','grandmaster');
const KARNATAKA=any('karnataka','kannada','bengaluru','bangalore','mysuru','mysore','mangaluru','mangalore','hubballi','dharwad','belagavi','kalaburagi','shivamogga','davangere','ballari','tumakuru','udupi','hassan district','kodagu','vijayapura','raichur','mekedatu','siddaramaiah','shivakumar','bbmp','bmtc','ksrtc','bescom');
const AI=any('ai','artificial intelligence','machine learning','llms?','openai','chatgpt','gpt-[\\d.]+','anthropic','claude','deepmind','gemini','copilot','chatbots?');
const TECHNOLOGY=any('cyber ?attacks?','cyberattacks?','cyber incident','cybersecurity','data breach','software','semiconductors?','chip(?:s|makers?)?','nvidia','microsoft','xbox','iphone','spacex','starship','isro','quantum','robots?','data cent(?:re|er)s?','apple warns');
const ECONOMY=any('inflation','central bank','rbi','sebi','gst','gdp','interest rates?','sensex','nifty','rupee','stock markets?','financial markets','banking','monetary policy','fiscal','budget deficit','trade (?:deals?|pacts?|deficit)','ipo','fdi','crude oil prices','economy raced','financial stress','hospitality investments','crore plan','cash withdrawals');
const FEED_DESK:Readonly<Record<string,NewsDesk>>=Object.freeze({'ht-india':'national','ht-world':'international','ht-technology':'technology'});
// A publisher's own section settles these desks when the title alone would not.
const SECTION_DESKS:readonly (readonly [RegExp,NewsDesk])[]=[
 [/^https:\/\/www\.thehindu\.com\/sport\//,'sport'],
 [/^https:\/\/www\.thehindu\.com\/business\//,'economy'],
 [/^https:\/\/www\.thehindu\.com\/news\/(?:national\/karnataka|cities\/(?:bangalore|mangalore|mysuru))\//i,'karnataka'],
];
// Politics stays with its feed (India or International) instead of emptying it.
export function newsDesk(source:string,title:string,url=''):NewsDesk|null{
 const home=FEED_DESK[source];if(!home)return null;
 const section=SECTION_DESKS.find(([pattern])=>pattern.test(url))?.[1];
 if(section)return section==='economy'&&AI.test(title)?'ai_ml':section;
 if(home==='technology')return AI.test(title)&&!lowImportance(title)?'ai_ml':home;
 if(SPORT.test(title))return 'sport';
 if(home==='national'&&KARNATAKA.test(title))return 'karnataka';
 if(AI.test(title))return 'ai_ml';
 if(TECHNOLOGY.test(title))return 'technology';
 return ECONOMY.test(title)?'economy':home;
}

const COMMON=new Set(['about','after','against','ahead','amid','another','before','between','could','first','from','have','into','latest','more','over','report','reports','says','than','that','their','this','through','under','what','when','where','which','while','will','with','would','years','year','people','minister','government','india','indian']);
const words=(title:string)=>new Set(title.toLowerCase().normalize('NFKD').replace(/[’']s\b/g,'').replace(/[^\p{L}\p{N}\s-]/gu,' ').split(/[\s-]+/).filter(w=>w.length>=4&&!COMMON.has(w)).map(w=>w.replace(/(?:ies|es|s)$/,'')));
// The same event told twice: the same headline, or at least three shared
// significant words that make up half of the shorter one. Different stories about one person stay separate.
function sameStory(x:ReadonlySet<string>,y:ReadonlySet<string>):boolean{
 const smaller=Math.min(x.size,y.size);let shared=0;for(const w of x)if(y.has(w))shared++;
 return shared>=3&&shared/smaller>=0.5;
}
// True for the first telling of each story, so offer the best ranked one first.
export function firstTelling():(title:string)=>boolean{
 const titles=new Set<string>(),seen:ReadonlySet<string>[]=[];
 return raw=>{const title=raw.toLowerCase();if(titles.has(title))return false;const w=words(title);if(seen.some(x=>sameStory(x,w)))return false;titles.add(title);seen.push(w);return true;};
}
export function distinctNews<T extends Readonly<{title:string}>>(items:readonly T[]):T[]{const first=firstTelling();return items.filter(h=>first(h.title));}
type Rankable=Readonly<{id:string;title:string;date:string}>;
const age=(date:string,today:string)=>Math.max(0,Math.round((Date.parse(today)-Date.parse(date))/86400000));
// Most important first, one point lost per day of age, stable on any host. Each
// title is scored once: a feed can hold a hundred headlines.
export function rankNews<T extends Rankable>(items:readonly T[],today:string):T[]{
 return items.map(h=>({h,score:newsImportance(h.title)-Math.min(age(h.date,today),6)}))
  .sort((a,b)=>b.score-a.score||(a.h.date<b.h.date?1:a.h.date>b.h.date?-1:a.h.id<b.h.id?-1:a.h.id>b.h.id?1:0)).map(x=>x.h);
}
// At most five stories, each above the threshold and no more than two days old.
// The first pass takes one per desk; a second story from a desk only fills gaps.
export function topNews<T extends Rankable&Readonly<{category:string}>>(items:readonly T[],today:string,limit=HOME_NEWS_LIMIT):readonly T[]{
 const eligible=distinctNews(rankNews(items.filter(h=>h.date<=today&&age(h.date,today)<=2&&newsImportance(h.title)>=HOME_NEWS_THRESHOLD),today)),chosen=new Set<T>();
 for(const perDesk of [1,2])for(const h of eligible)if(chosen.size<limit&&[...chosen].filter(x=>x.category===h.category).length<perDesk)chosen.add(h);
 return eligible.filter(h=>chosen.has(h));
}
