const {test}=require('node:test');const assert=require('node:assert/strict');
const {isSnowSeason,snowShown}=require('../.build/packages/shared-core/snow-season.js');
const ist=(day,time)=>Date.parse(day+'T'+time+'+05:30');
test('snow lasts from 1 December to 31 January by the date in India',()=>{
 for(const [day,time,expected] of [
  ['2026-11-30','23:59:59',false],['2026-12-01','00:00:00',true],['2026-12-31','23:59:59',true],['2027-01-01','00:00:00',true],
  // Early morning in India is still the evening before in UTC.
  ['2027-01-01','05:00:00',true],['2027-01-31','23:59:59',true],['2027-02-01','00:00:00',false],['2027-02-01','05:00:00',false],['2027-07-15','12:00:00',false]
 ])assert.equal(isSnowSeason(ist(day,time)),expected,day+' '+time);
});
test('snow is never shown when switched off or out of season, and is on by default',()=>{
 const winter=ist('2026-12-24','12:00:00'),summer=ist('2027-05-01','12:00:00');
 assert.equal(snowShown(winter,'off'),false);
 for(const stored of [null,'on','','x']){assert.equal(snowShown(winter,stored),true);assert.equal(snowShown(summer,stored),false);}
});
