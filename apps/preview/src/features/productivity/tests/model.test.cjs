// Compile model + published pure domain into .build-preview-productivity first.
const test=require('node:test'),a=require('node:assert/strict');
const {createPreviewStore,emptyForm,selectItems,summary,progress,formFor,deadline}=require('../../../../../../.build-preview-productivity/apps/preview/src/features/productivity/model');
const form=(title,day='',priority='normal',category='')=>({...emptyForm(),title,day,priority,category});
const filters=(kind='task')=>({kind,query:'',status:'all',priority:'all',category:'',sort:'due'});
test('create/edit/complete/reopen/trash/restore use domain revisions and update live counts',()=>{
 const s=createPreviewStore(),initial=summary(s.getSnapshot());let notified=0;const stop=s.subscribe(()=>notified++);
 a.equal(s.save('task',form('  Example task  ','2026-12-20','high','Example')).ok,true);
 let i=s.getSnapshot().items.find(x=>x.title==='Example task');a.ok(i);a.equal(i.revision,1);
 a.equal(s.save('task',{...formFor(i),title:'Edited task'},i).ok,true);a.equal(s.change(i,'complete').ok,false);
 const read=()=>s.getSnapshot().items.find(x=>x.id===i.id);
 a.equal(s.change(read(),'complete').ok,true);a.equal(summary(s.getSnapshot()).completed,initial.completed+1);
 a.equal(s.change(read(),'reopen').ok,true);a.equal(s.change(read(),'delete').ok,true);
 a.equal(selectItems(s.getSnapshot(),{...filters(),status:'deleted'}).length,1);a.equal(summary(s.getSnapshot()).open,initial.open);
 a.equal(s.change(read(),'restore').ok,true);a.equal(summary(s.getSnapshot()).open,initial.open+1);a.equal(notified,6);stop();
});
test('search, status, priority, category, due sort and invalid form feedback',()=>{
 const s=createPreviewStore(),state=s.getSnapshot();a.equal(selectItems(state,{...filters(),query:'project',priority:'high',category:'Work'})[0].id,'task-1');
 a.equal(selectItems(state,{...filters(),status:'complete'}).length,1);a.match(deadline(selectItems(state,filters())[0]),/^Overdue/);
 a.equal(s.save('task',form(' ')).ok,false);a.equal(s.save('task',form('Bad date','2026-02-30')).ok,false);a.equal(s.getSnapshot(),state);
});
test('goal milestones add/toggle and equal-count progress, zero milestones unavailable',()=>{
 const s=createPreviewStore();a.equal(s.save('goal',form('Sample goal')).ok,true);
 const read=()=>s.getSnapshot().items.find(i=>i.title==='Sample goal');a.equal(progress(read()).percent,null);
 a.equal(s.addMilestone(read(),'First step').ok,true);a.equal(progress(read()).percent,0);
 let g=read();a.equal(s.milestone(g,{...g.milestones[0],done:true}).ok,true);a.equal(progress(read()).percent,100);
 a.equal(s.addMilestone(read(),'Second step').ok,true);a.equal(progress(read()).percent,50);
 a.equal(s.change(read(),'complete').ok,true);a.equal(s.change(read(),'reopen').ok,true);
});
test('quick notes create/edit/delete, immutable snapshots, independent instances and reset',()=>{
 const s=createPreviewStore(),other=createPreviewStore(),before=s.getSnapshot();
 a.equal(s.saveNote('  Example note  ').ok,true);let n=s.getSnapshot().notes[0];a.equal(n.body,'Example note');
 a.equal(s.saveNote('Edited note',n.id).ok,true);a.equal(s.getSnapshot().notes[0].body,'Edited note');
 a.equal(s.deleteNote(n.id).ok,true);a.equal(s.saveNote(' ').ok,false);a.ok(Object.isFrozen(s.getSnapshot().items[0]));
 a.deepEqual(other.getSnapshot(),before);s.reset();a.deepEqual(s.getSnapshot(),before);
});
