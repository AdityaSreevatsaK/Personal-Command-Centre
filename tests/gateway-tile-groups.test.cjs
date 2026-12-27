const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {packGroups,STEPS,PAGE_COLUMNS}=require('../.build/apps/web/src/modules/gateway/tile-groups.js');
const groups=counts=>counts.map((count,i)=>({label:'Sample group '+i,count}));
const rowsOf=places=>places.reduce((rows,p)=>{if(p.start===1)rows.push([]);rows.at(-1).push(p);return rows;},[]);
const width=row=>row.reduce((n,p)=>n+p.span,0);

test('application panels fill every row, end level and hold all their links',()=>{
 for(const counts of [[7,1,10,3,2,8,4,6,1,5],[3,8,1,10,2,6,1,7,5,2,9,4],[2,6,1,3,10,1,4,7,2,8,3,1,5],[12,1,12],[7,7,7],[30,2,8,1,1,3],[3,2,1,3,2,1],[300]])for(const step of STEPS)for(const managing of [false,true]){
  const places=packGroups(groups(managing?[...counts,0]:counts),step,managing),at=`${counts} at ${step}rem`;
  places.slice(0,counts.length).forEach((p,i)=>assert.ok(p.columns*p.rows>=counts[i]&&p.columns*(p.rows-1)<counts[i],at));
  for(const row of rowsOf(places)){
   assert.equal(new Set(row.map(p=>p.rows)).size,1,at+' is level');assert.equal(width(row),PAGE_COLUMNS,at+' is full');
   row.reduce((start,p)=>{assert.equal(p.start,start,at);return start+p.span;},1);
  }
 }
 // A few search results keep a normal size on a wide page.
 for(const counts of [[1],[1,1,1],[2,1]]){const [row,...more]=rowsOf(packGroups(groups(counts),98));assert.equal(more.length,0);assert.ok(width(row)<PAGE_COLUMNS);}
 assert.deepEqual(packGroups([],98),[]);
});

test('the styles have a query for every width step',()=>{
 const css=fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/gateway/gateway.css'),'utf8');
 const queries=[...css.matchAll(/@container \(min-width:(\d+)rem\)\{\.gateway \.gateway-category\{--gw-at:var\(--gw-at(\d+)\);--gw-across:var\(--gw-across\2\);--gw-down:var\(--gw-down\2\)\}/g)];
 assert.deepEqual(queries.map(q=>[Number(q[1]),Number(q[2])]),STEPS.map((step,i)=>[step,i]).slice(1));
 assert.ok(css.includes('repeat('+PAGE_COLUMNS+','));
});
