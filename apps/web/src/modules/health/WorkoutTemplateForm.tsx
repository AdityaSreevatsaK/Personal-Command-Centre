// The form for one workout of the plan. Each line shows its exercise and target; the rest is behind
// "More". The lines of a circuit stand in one box, which holds their time, rests and rounds.
import React,{useRef,useState,type FormEvent} from 'react';
import {stageOn,WORKOUT_LIMITS,type Section,type Template} from '../../../../api/src/modules/health/workouts';
import {OddQuestion,useOddQuestion,type Odd} from './OddQuestion';
import {LoadBox,NoteField,NumberBox,PaceFields,RestField,SectionField,TargetFields} from './PlanFields';
import {blocked,ChangedNotice,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {paceText,SECTIONS} from './workout-lines';
import {listed,plural,targetText,UNIT_NAMES} from './workout-model';
import {oddTarget} from './workout-outliers';
import {addLine,blocksOf,changeCircuit,changeLine,circuitIsFull,draftOf,moveCircuit,moveLine,pickExercise,readDraft,readPace,readRest,removeLine,secondsText,setCircuit,setSection,buildUpWords,withTemplate,type Draft,type DraftCircuit,type DraftLine} from './workout-plan-edit';
import {ArrowButton} from './WorkoutParts';
import type {PlanProps} from './WorkoutsPlan';
const describe=({name,lines,circuits}:Template)=>name+', '+plural(lines.length,'exercise')+(circuits.length?' and '+plural(circuits.length,'circuit'):'')+(lines.length?': '+listed(lines.map(line=>line.name+' ('+targetText(line)+')')):'');
// What stands behind "More", in a few words, so that it does not have to be opened to be seen.
function moreText({section,pace:typedPace,rest:typedRest,note,circuit}:DraftLine):string{
 const pace=readPace(typedPace,''),rest=circuit===null?readRest(typedRest,''):null;
 return [...(section!=='main'&&circuit===null?[SECTIONS[section].toLowerCase()]:[]),...(pace&&!('wrong' in pace)?[paceText(pace).toLowerCase()]:[]),...(typeof rest==='number'?['rest '+secondsText(rest)]:[]),...(note.trim()?['a note']:[])].join(', ');
}
export function WorkoutTemplateForm({profileId,data:{plan,planRevision,library,today},client,write,fresh,id,onDone,toExercises}:PlanProps&{id:string;onDone:()=>void;toExercises:()=>void}){
 const saved=plan?.templates.find(x=>x.id===id)??null,[existing]=useState(saved!==null),[draft,setDraft]=useState(()=>draftOf(saved,library)),[was,setWas]=useState(()=>JSON.stringify(saved)),[error,setError]=useState(''),form=useRef<HTMLFormElement>(null),first=useOpeningFocus<HTMLInputElement>();
 const save=useCheckedSave(client,write,onDone),{odd,withdraw,asks}=useOddQuestion(),busy=blocked(write)||!fresh,changed=JSON.stringify(saved)!==was&&!blocked(write),{lines,circuits}=draft,stage=stageOn(plan?.buildUp??null,today)?.stage,now=stage&&buildUpWords(draft.steady?{...stage,mainSets:null,rounds:null}:stage);
 // A box behind "More" is opened first, or it could not be reached.
 const go=(field:string)=>{const box=form.current?.querySelector<HTMLElement>('[data-field='+field+']'),more=box?.closest('details');if(more&&box?.tagName!=='SUMMARY')more.open=true;box?.focus();},later=(field:string)=>requestAnimationFrame(()=>go(field));
 // What becomes the neck part moves to the front, so the page follows it.
 const place=(key:DraftLine['key'],section:Section)=>{edit(setSection(draft,key,section));if(section==='neck')requestAnimationFrame(()=>document.activeElement?.scrollIntoView({block:'center'}));};
 const edit=(next:Draft)=>{setDraft(next);setError('');withdraw();};
 const add=(circuit:string|null)=>{const entry=library.find(x=>!lines.some(line=>line.from.exerciseId===x.id))??library[0];if(!entry)return;edit(addLine(draft,entry,circuit));later('exercise-'+draft.next);};
 // The line moves to another box when it joins or leaves a circuit, so the focus goes with it.
 const join=(key:number,to:string)=>{edit(setCircuit(draft,key,to||null,()=>crypto.randomUUID()));later('more-'+key);};
 function submit(sure:boolean){
  const template=readDraft(draft,id);if('wrong' in template){setError(template.text);go(template.wrong);return;}
  const found=template.lines.flatMap((line,i):readonly Odd[]=>{
   const {key,circuit}=lines[i]!,before=saved?.lines.find(x=>x.exerciseId===line.exerciseId)?.target??null;
   // The times and rounds of a circuit have boxes of their own, so only the weight is asked about.
   return oddTarget(line.name,line,line.target,circuit===null?before:{...line.target,loadG:before?.loadG??null},box=>box+'-'+key);
  });
  setError('');if(!sure&&asks(found))return;
  void save({command:'save-workout-plan',profileId,plan:withTemplate(plan,template),expected:planRevision});
 }
 const line=(own:DraftLine)=>{
  const {key,from,typed,circuit}=own,at=lines.indexOf(own),weighted=from.load==='weight'||typed.load!=='',up=moveLine(draft,key,-1),down=moveLine(draft,key,1),words=moreText(own),change=(more:Parameters<typeof changeLine>[2])=>edit(changeLine(draft,key,more));
  return <li key={key} className="wk-plan-line"><label>Exercise {at+1}<select data-field={'exercise-'+key} value={from.exerciseId} onChange={event=>{const entry=library.find(x=>x.id===event.target.value);if(entry)edit(pickExercise(draft,key,entry));}}>{!library.some(x=>x.id===from.exerciseId)&&<option value={from.exerciseId}>{from.name}</option>}{library.map(entry=><option key={entry.id} value={entry.id}>{entry.data.name}</option>)}</select></label>
   {circuit===null?<TargetFields id={'-'+key} typed={typed} unit={UNIT_NAMES[from.unit]} weighted={weighted} onChange={more=>change({typed:{...typed,...more}})}>{from.unit==='climbs'&&<NumberBox field={'steps-'+key} label="Steps each" spoken="Steps in one climb, optional" value={own.steps} onType={steps=>change({steps})}/>}</TargetFields>
    :<div className="wk-numbers"><NumberBox field={'seconds-'+key} label="Time, s" spoken={'Own time of '+from.name+' in seconds, optional'} hint={circuits.find(({id})=>id===circuit)?.work} value={own.seconds} onType={seconds=>change({seconds})}/>{weighted&&<LoadBox id={'-'+key} value={typed.load} onType={load=>change({typed:{...typed,load}})}/>}</div>}{from.side&&<small>Counted for each {from.side}.</small>}
   {/* Moving keeps the focus on the same arrow of the same line. */}
   <div className="wellness-actions"><ArrowButton to="up" label={'Move '+from.name+' up'} disabled={up===draft} onClick={()=>edit(up)}/><ArrowButton to="down" label={'Move '+from.name+' down'} disabled={down===draft} onClick={()=>edit(down)}/><button type="button" aria-label={'Remove '+from.name} onClick={()=>{edit(removeLine(draft,key));later('add');}}>Remove</button></div>
   <details className="wk-more"><summary data-field={'more-'+key}><span>More{words&&<small>: {words}</small>}</span></summary><div className="wellness-form">
    <div className="wellness-fields">{circuit===null&&<SectionField value={own.section} onPick={section=>place(key,section)}/>}
     <label>Circuit<select value={circuit??''} onChange={event=>join(key,event.target.value)}><option value="">Not in a circuit</option>{circuits.map(({id,name})=><option key={id} value={id} disabled={id!==circuit&&circuitIsFull(draft,id)}>{name||'Circuit without a name'}</option>)}{circuits.length<WORKOUT_LIMITS.circuits&&<option value="new">New circuit</option>}</select></label>
     {circuit===null&&<RestField id={'-'+key} value={own.rest} onType={rest=>change({rest})}/>}</div>
    <PaceFields id={'-'+key} typed={own.pace} onChange={more=>change({pace:{...own.pace,...more}})}/><NoteField field={'note-'+key} value={own.note} onType={note=>change({note})}/></div></details></li>;
 };
 const round=({id,name,work,rest,roundRest,rounds}:DraftCircuit,inside:readonly DraftLine[])=>{
  const change=(more:Partial<Omit<DraftCircuit,'id'>>)=>edit(changeCircuit(draft,id,more)),up=moveCircuit(draft,id,-1),down=moveCircuit(draft,id,1),called=name.trim()||'the circuit',same=inside.every(x=>x.section===inside[0]!.section);
  return <li key={id} className="wk-circuit" role="group" aria-label={'Circuit: '+called}><div className="wk-line-head"><label>Circuit<input data-field={'circuit-name-'+id} value={name} maxLength={60} autoComplete="off" onChange={event=>change({name:event.target.value})}/></label><ArrowButton to="up" label={'Move '+called+' up'} disabled={up===draft} onClick={()=>edit(up)}/><ArrowButton to="down" label={'Move '+called+' down'} disabled={down===draft} onClick={()=>edit(down)}/></div>
   <div className="wk-numbers"><NumberBox field={'rounds-'+id} label="Rounds" value={rounds} most={2} onType={rounds=>change({rounds})}/><NumberBox field={'work-'+id} label="Work, s" spoken="Seconds of work for each exercise without an own time" value={work} onType={work=>change({work})}/><NumberBox field={'circuit-rest-'+id} label="Rest, s" spoken="Seconds of rest after each exercise" value={rest} onType={rest=>change({rest})}/><NumberBox field={'round-rest-'+id} label="Round rest, s" spoken="Seconds of rest after each round" value={roundRest} onType={roundRest=>change({roundRest})}/></div>
   <SectionField value={same?inside[0]!.section:''} onPick={section=>place(inside[0]!.key,section)}/>
   <ol className="wk-plain wk-inside">{inside.map(line)}</ol>
   {lines.length<WORKOUT_LIMITS.lines&&!circuitIsFull(draft,id)&&library.length>0&&<div><button type="button" onClick={()=>add(id)}>Add to {called}</button></div>}</li>;
 };
 return <form ref={form} className="wellness-form wk-edit" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();submit(false);}}><h4>{existing?'Edit workout':'New workout'}</h4>
  <label>Name<input ref={first} data-field="name" value={draft.name} maxLength={60} autoComplete="off" onChange={event=>edit({...draft,name:event.target.value})}/></label>
  {now&&<p className="wellness-hint">These are the numbers of the workout itself. The build-up now makes them {now}.</p>}
  <ol className="wk-plain wk-lines">{blocksOf(lines).map(block=>{const circuit=circuits.find(x=>x.id===block[0].circuit);return circuit?round(circuit,block):line(block[0]);})}</ol>
  {!library.length?<><p className="wellness-hint">{fresh?'There are no exercises to choose yet. Add some to the list first. What you typed here stays.':'Your exercises are not loaded yet.'}</p><div className="wellness-actions"><button type="button" onClick={toExercises}>Go to Exercises</button></div></>:lines.length<WORKOUT_LIMITS.lines&&<div><button type="button" data-field="add" onClick={()=>add(null)}>Add an exercise</button></div>}
  {(plan?.buildUp||draft.steady)&&<label className="wk-check"><input type="checkbox" checked={draft.steady} onChange={event=>edit({...draft,steady:event.target.checked})}/><span>The build-up does not change the sets and rounds of this workout</span></label>}
  {changed&&<ChangedNotice saved={saved?describe(saved)+'.':'deleted.'} onLoad={()=>{setWas(JSON.stringify(saved));if(!saved){onDone();return;}edit(draftOf(saved,library));}} onKeep={()=>{setWas(JSON.stringify(saved));withdraw();}}/>}
  <p className="wellness-error" role="alert">{error}</p>{odd.length>0&&!changed?<OddQuestion odd={odd} busy={busy} onSave={()=>submit(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={busy||changed}>Save workout</button><button type="button" onClick={onDone}>Cancel</button></div>}</form>;
}
