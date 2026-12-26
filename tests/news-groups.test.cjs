const {test}=require('node:test'),assert=require('node:assert/strict');
const {groupNews}=require('../.build/packages/shared-core/news-groups.js');
let next=100;
const story=(title,date='2027-01-10',more={})=>({id:'ht:'+next++,title,date,category:'national',...more});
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
  const pair=[story(one),story(other,'2027-01-'+(10+days))];
  assert.equal(groupNews(pair).length,same?1:2,one+' / '+other);assert.equal(groupNews(pair.reverse()).length,same?1:2,'the order given does not matter');
 }
});
test('stories are not chained through a third one, and none is lost',()=>{
 const a='Ferry sinks off Kochi harbour',b='Ferry sinks off Kochi harbour as dockers block fuel depot',c='Dockers block fuel depot in Kochi';
 assert.equal(cards(story(a),story(b)).length,1);assert.equal(cards(story(b),story(c)).length,1);
 const all=cards(story(a),story(b),story(c));assert.equal(all.length,2);assert.deepEqual(all.flat().sort(),[a,b,c].sort());
});
test('the newest report is the card, a picture decides within a day, and the more specific desk keeps it',()=>{
 const one='Bridge collapse in Patna kills six workers',two='Six workers dead after bridge collapses in Patna',lead=(...s)=>groupNews(s)[0].lead;
 assert.equal(lead(story(one),story(two)).title,two);
 assert.equal(lead(story(one,'2027-01-10',{image:'ht_1'}),story(two)).title,one);
 assert.equal(lead(story(one,'2027-01-09',{image:'ht_1'}),story(two)).title,two);
 assert.equal(lead(story(one,'2027-01-10',{category:'economy'}),story(two)).category,'economy');
});
