const test=require('node:test'),assert=require('node:assert/strict');
const {create,mutate}=require('../.build/apps/api/src/modules/productivity/domain');
const A='2026-01-01T00:00:00.000Z',B='2026-01-02T00:00:00.000Z',C='2026-01-03T00:00:00.000Z';
const ctx={ownerScope:'fixture-owner',recipientScope:'fixture-recipient',now:A};
function fixture(kind,state){
 const created=create(ctx,'fixture-id',{kind,title:'Synthetic item',due:B,priority:'normal',category:null});assert.equal(created.ok,true);
 const armed=mutate(ctx,created.data.item,1,{op:'arm',confirmDuplicateRisk:false},null);assert.equal(armed.ok,true);
 return {item:armed.data.item,occ:{...armed.data.intent,state}};
}
test('claimed generation rejects explicit reissue for task and goal even with confirmation',()=>{
 for(const kind of ['task','goal'])for(const confirmDuplicateRisk of [false,true]){
  const {item,occ}=fixture(kind,'claimed');const snapshot=JSON.stringify([item,occ]);
  assert.deepEqual(mutate(ctx,item,item.revision,{op:'arm',confirmDuplicateRisk},occ),{ok:false,code:'CONFLICT'});
  assert.equal(JSON.stringify([item,occ]),snapshot);
 }
});
test('ordinary claimed correction still invalidates without replacement',()=>{
 const {item,occ}=fixture('task','claimed');const r=mutate(ctx,item,item.revision,{op:'edit',title:item.title,due:C,priority:item.priority,category:item.category},occ);
 assert.equal(r.ok,true);assert.equal(r.data.effects[0].action,'invalidate_claim');assert.equal(r.data.intent,null);assert.equal(r.data.item.generation,0);assert.equal(occ.scheduledForUtc,B);
});
test('settled or pending generation permits confirmed reissue only',()=>{
 for(const state of ['pending','cancelled','accepted','delivered','failed','uncertain']){
  const {item,occ}=fixture('task',state);assert.equal(mutate(ctx,item,item.revision,{op:'arm',confirmDuplicateRisk:false},occ).code,'CONFLICT');
  const r=mutate(ctx,item,item.revision,{op:'arm',confirmDuplicateRisk:true},occ);assert.equal(r.ok,true);assert.equal(r.data.intent.identity.generation,1);assert.equal(r.data.effects.length,state==='pending'?1:0);assert.equal(occ.scheduledForUtc,B);
 }
});
test('clearing due cancels pending or invalidates claimed without mutating schedule',()=>{
 for(const state of ['pending','claimed','accepted','uncertain']){
  const {item,occ}=fixture('task',state);const r=mutate(ctx,item,item.revision,{op:'edit',title:item.title,due:null,priority:item.priority,category:item.category},occ);
  assert.equal(r.ok,true);assert.equal(r.data.item.due,null);assert.equal(r.data.item.generation,0);assert.equal(r.data.intent,null);assert.equal(occ.scheduledForUtc,B);
  if(state==='pending'||state==='claimed'){assert.equal(r.data.effects.length,1);assert.equal(r.data.effects[0].action,state==='pending'?'cancel_pending':'invalidate_claim')}else assert.deepEqual(r.data.effects,[]);
 }
});
