const test=require('node:test'),a=require('node:assert/strict');
const {milestoneTitleCommand:make}=require('../.build/apps/web/src/modules/productivity/milestone-title');
test('renaming preserves completed milestone identity and never allocates',()=>{a.deepEqual(make('  Renamed  ',{id:'old',title:'Original',done:true},()=>{throw Error('unexpected allocation')}),{op:'milestone',id:'old',title:'Renamed',done:true});});
test('renaming preserves incomplete milestone identity and state',()=>{a.deepEqual(make('Rename',{id:'old',title:'Original',done:false},()=>{throw Error('unexpected allocation')}),{op:'milestone',id:'old',title:'Rename',done:false});});
test('creation allocates once and begins incomplete',()=>{let n=0;a.deepEqual(make('  New  ',null,()=>{n++;return 'new-id'}),{op:'milestone',id:'new-id',title:'New',done:false});a.equal(n,1);});
test('invalid or unchanged title never emits a mutation or allocates',()=>{for(const t of [' ','x'.repeat(201),'a\nb','Original',' Original '])a.equal(make(t,{id:'old',title:'Original',done:true},()=>{throw Error('unexpected allocation')}),null);});
