import React,{useEffect,useRef,useState,type MouseEvent} from 'react';
import {FormattedTitle} from '../../core/FormattedText';
import {goBack} from '../workspace/PageBar';
import {useRouteFocus} from '../workspace/route-focus';
import {plainWorkspaceClick,workspaceHref} from '../workspace/workspace-navigation';
import {LearningAnswer} from './LearningAnswer';
import {fitRound,newRound,nextOf,placeOf,previousOf,shuffledAgain,type Round} from './learning-practice';
import {questions,type SavedQuestion} from './learning-model';
export type PracticeState=Readonly<{round:Round;inView:(id:string)=>boolean;chosen:ReadonlySet<string>;choose:(topics:ReadonlySet<string>)=>void;turn:(round:Round)=>void}>;
// Held by the page, so practice goes on where it was after a look at another page. Nothing of it is stored.
export function usePractice(items:readonly SavedQuestion[],topics:readonly string[],on:boolean):PracticeState{
 const [round,turn]=useState(newRound),[picked,choose]=useState<ReadonlySet<string>>(new Set());
 // None chosen means all. A topic that is gone no longer counts.
 const chosen=new Set(topics.filter(topic=>picked.has(topic))),view=new Set(items.filter(({content})=>!chosen.size||chosen.has(content.topic)).map(({id})=>id)),inView=(id:string)=>view.has(id);
 const fitted=on?fitRound(round,items.map(({id})=>id),inView):round;
 if(fitted!==round)turn(fitted);
 return {round:fitted,inView,chosen,choose,turn};
}
function Topics({items,topics,chosen,choose,done}:{items:readonly SavedQuestion[];topics:readonly string[];chosen:ReadonlySet<string>;choose:PracticeState['choose'];done:()=>void}){
 const [open,setOpen]=useState(false),count=chosen.size?items.filter(({content})=>chosen.has(content.topic)).length:items.length;
 const pick=(topic:string)=>{const next=new Set(chosen);if(!next.delete(topic))next.add(topic);choose(next);};
 return <details className="lc-topics" open={open} onToggle={event=>setOpen(event.currentTarget.open)}><summary>Topics: <span>{chosen.size?[...chosen].join(', '):topics.length===1?topics[0]:'all '+topics.length}</span></summary>
  <div><div className="lib-filter" role="group" aria-label="Topics to practise"><button type="button" aria-pressed={!chosen.size} onClick={()=>choose(new Set())}>All {items.length}</button>{topics.map(topic=><button key={topic} type="button" aria-pressed={chosen.has(topic)} onClick={()=>pick(topic)}>{topic} {items.filter(({content})=>content.topic===topic).length}</button>)}</div>
   <div className="lib-actions"><button type="button" onClick={()=>{setOpen(false);done();}}>Done</button><span className="lib-muted" role="status">{questions(count)} chosen</span></div></div></details>;
}
export function LearningPractice({items,topics,practice:{round,inView,chosen,choose,turn},busy,answer}:{items:readonly SavedQuestion[];topics:readonly string[];practice:PracticeState;busy:boolean;answer:(item:SavedQuestion)=>void}){
 const {active}=useRouteFocus(),card=useRef<HTMLElement>(null),[turns,setTurns]=useState(0),[step,setStep]=useState<Readonly<{id:string|null;to:'answer'|'detail'}>|null>(null);
 const item=items.find(({id})=>id===round.now),q=item?.content,opened=step!==null&&step.id===round.now?step.to:null,title=item?'lc-q-'+item.id:'lc-seen';
 const {at,total}=placeOf(round,inView);
 // The new question takes the focus, so a screen reader reads it, and it is brought into sight.
 const showQuestion=()=>{
  const heading=card.current?.querySelector<HTMLElement>('h3');heading?.focus({preventScroll:true});
  const box=card.current?.getBoundingClientRect();if(box&&(box.top<60||box.top>window.innerHeight/2))card.current!.scrollIntoView({block:'start',behavior:'instant'});
 };
 // On arriving, only when what led here is gone.
 useEffect(()=>{if(turns>0||!document.activeElement||document.activeElement===document.body)showQuestion();},[turns]);
 const go=(next:Round)=>{if(next===round)return;setStep(null);turn(next);setTurns(n=>n+1);};
 const next=()=>go(nextOf(round,inView)),previous=()=>go(previousOf(round,inView));
 // The button that was pressed is gone, so the answer takes the focus.
 const answerBox=useRef<HTMLDivElement>(null),reveal=(to:'answer'|'detail')=>setStep({id:round.now,to});
 useEffect(()=>{if(opened==='answer')answerBox.current?.focus({preventScroll:true});},[opened==='answer',step?.id]);
 const showMore=()=>{if(!q?.short)return;if(!opened)reveal('answer');else if(q.more)reveal('detail');};
 const latest=useRef({next,previous,showMore});latest.current={next,previous,showMore};
 useEffect(()=>{
  if(!active)return;
  const press=(event:KeyboardEvent)=>{
   const at=event.target instanceof Element?event.target:null;
   if(event.defaultPrevented||event.repeat||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||document.querySelector('dialog:modal'))return;
   // Where the key has a meaning of its own: typing, choosing topics, wide code or a table to scroll.
   if(at?.closest('input,textarea,select,[contenteditable],.lc-topics,pre,.ft-table'))return;
   const act=event.key==='ArrowRight'?latest.current.next:event.key==='ArrowLeft'?latest.current.previous:event.key==='Enter'&&!at?.closest('button,a,summary')?latest.current.showMore:null;
   if(act){event.preventDefault();act();}
  };
  document.addEventListener('keydown',press);return()=>document.removeEventListener('keydown',press);
 },[active]);
 const end=(event:MouseEvent)=>{if(plainWorkspaceClick(event)&&goBack())event.preventDefault();};
 return <><div className="lc-practice-top"><Topics items={items} topics={topics} chosen={chosen} choose={choose} done={showQuestion}/><a className="ws-view" href={workspaceHref('learning')!} onClick={end}>End practice</a></div>
  <section ref={card} className="lib-panel lc-practice" aria-labelledby={title}>
   <div className="lc-place"><p className="lib-muted" id="lc-place">{at} of {total.toLocaleString('en-IN')}{item?', in random order':''}</p><div aria-hidden="true"><span style={{width:at/total*100+'%'}}/></div></div>
   {item&&q?<><div className="lc-ask"><span className="lc-topic" id="lc-place-topic">{q.topic}</span><h3 id={title} tabIndex={-1} aria-describedby="lc-place-topic lc-place"><FormattedTitle text={q.question} links={false}/></h3></div>
     {!q.short?<div className="lc-foot"><p className="lib-muted">No answer yet.</p><button type="button" id={'lc-edit-'+item.id} disabled={busy} aria-describedby={title} onClick={()=>answer(item)}>Add answer</button></div>
      :opened?<div ref={answerBox} className="lc-answer" role="group" aria-label="Answer" tabIndex={-1}><LearningAnswer content={q} longer={opened==='detail'} title={title} more={()=>reveal(opened==='detail'?'answer':'detail')}/></div>
      :<button type="button" className="lib-primary lc-reveal" aria-keyshortcuts="Enter" aria-describedby={title} onClick={()=>reveal('answer')}>Show answer</button>}</>
    :<div className="lc-ask"><h3 id={title} tabIndex={-1}>{total===1?'That was the only question':'You have seen all '+questions(total)}{chosen.size?chosen.size===1?' in this topic':' in these topics':''}</h3><p className="lib-muted">Go through {total===1?'it':'them'} again in a new order, or choose other topics.</p><button type="button" className="lib-primary lc-reveal" onClick={()=>go(shuffledAgain(round,inView))}>Shuffle again</button></div>}
   <div className="lc-turn"><button type="button" aria-keyshortcuts="ArrowLeft" disabled={item!==undefined&&at===1} onClick={previous}>Previous</button>{item&&<button type="button" className={opened||!q!.short?'lib-primary':undefined} aria-keyshortcuts="ArrowRight" onClick={next}>Next</button>}</div>
   {item&&<p className="lc-keys lib-muted">Keys: <kbd>Enter</kbd> shows the answer, then the detail. <kbd>→</kbd> next, <kbd>←</kbd> previous.</p>}
  </section></>;
}
