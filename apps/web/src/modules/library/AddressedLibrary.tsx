import React,{useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {plainWorkspaceClick,workspaceHref} from '../workspace/workspace-navigation';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {draftDirty,isOpen,type Library} from './library-client';
import {LibraryPage,type LibraryPlace} from './LibraryPage';
const addresses=(page:'notes'|'prompts')=>{
 const list=workspaceHref(page)!;
 return {list,create:workspaceHref(page,{view:'new-record'})!,of:(id:string,editing=false)=>workspaceHref(page,{view:'record',id,editing})??list};
};
const places=Object.freeze({note:addresses('notes'),prompt:addresses('prompts')});
type Entries=Readonly<{currentEntry:{index:number}|null;entries:()=>readonly Readonly<{url:string|null;sameDocument:boolean}>[]}>;
// Whether the browser's own Back would open this address. Unknown in older browsers, which counts as no.
function isBehind(href:string):boolean{
 const {navigation}=window as unknown as {navigation?:Entries},index=navigation?.currentEntry?.index??0;
 const entry=index>0?navigation?.entries()[index-1]:undefined;
 return !!entry?.url&&entry.sameDocument&&entry.url===window.location.origin+href;
}
// Notes or the Prompt Library with an address for each record, for its form and for a new one. The address
// carries the record id only. The text typed into a form stays in page memory, never in the address.
export function AddressedLibrary({library}:{library:Library}){
 const {list:LIST,create:NEW,of:address}=places[library.kind];
 const {focus}=useRouteFocus(),{data,pending}=useSyncExternalStore(library.reading.subscribe,library.reading.getSnapshot);
 const {draft,write}=useSyncExternalStore(library.editing.subscribe,library.editing.getSnapshot);
 const id=focus?.view==='record'?focus.id:null,creating=focus?.view==='new-record',form=creating||focus?.view==='record'&&focus.editing;
 const here=creating?NEW:id===null?LIST:address(id,form),editing=form&&draft!==null&&(creating?draft.revision===null:draft.id===id);
 const listed=id===null&&!editing,opening=form&&id!==null&&draft===null&&pending;
 const root=useRef<HTMLDivElement>(null),leaving=useRef<unknown>(null),shown=useRef<string|null>(null),listTop=useRef(0);
 // The draft whose form was open at an address, to tell a finished form from one still to be opened.
 const formAt=useRef<{here:string;draft:string}|null>(null);
 const [removing,setRemoving]=useState<string|null>(null);
 // Steps back when that is where the target lies, so finishing a form adds no entry to press Back through.
 const leave=(href:string,replace:boolean)=>{
  const state:unknown=window.history.state;
  // The step finishes later, so a second call before then must not add another one.
  if(state!==null&&leaving.current===state)return;
  if(isBehind(href)){leaving.current=state;window.history.back();}else navigate(href,replace);
 };
 useLayoutEffect(()=>{
  // Read now: an earlier run of this effect may just have changed it.
  const now=library.editing.getSnapshot(),open=now.draft,mine=open!==null&&(creating?open.revision===null:open.id===id);
  if(formAt.current?.here!==here)formAt.current=null;
  if(removing!==null){
   if(removing!==id)setRemoving(null);
   else if(data?.available&&!now.write&&!data.items.some(item=>item.id===id))leave(LIST,true);
  }
  if(form&&open&&mine){formAt.current={here,draft:open.id};return;}
  // A form that was opened and not typed in leaves nothing to keep.
  if(open&&!draftDirty(open)){library.discard();return;}
  // A conflicting edit saved as a new copy goes on as a new record.
  if(form&&open&&formAt.current&&open.revision===null){navigate(NEW,true);return;}
  if(!form||open)return;
  if(formAt.current){
   const saved=now.openId===formAt.current.draft?now.openId:null;
   leave(saved!==null?address(saved):creating?LIST:address(id!),true);return;
  }
  const {data:held,pending:rereading}=library.reading.getSnapshot();
  if(!held?.available)return;
  if(creating){library.create();return;}
  // The list held from an earlier visit may carry an older text, so the form waits for the new read.
  if(rereading)return;
  const item=held.items.find(item=>item.id===id);
  if(item&&isOpen(item))library.edit(item);
 },[library,here,data,pending,draft,write,removing]);
 // A result that was reported on one record does not follow to the next.
 useLayoutEffect(()=>{library.open(id);},[library,id]);
 useLayoutEffect(()=>{
  if(!listed)return;
  const keep=()=>{listTop.current=window.scrollY;};
  window.addEventListener('scroll',keep,{passive:true});return()=>window.removeEventListener('scroll',keep);
 },[listed]);
 // A record opens at its top, and the list returns to where it was left. The browser keeps the
 // place only for its own Back, and the element that was pressed is gone, so focus moves along.
 useLayoutEffect(()=>{
  // The form appears a moment after its address, so it counts as a view of its own.
  // While it waits for the list there is nothing to move the focus to.
  if(opening&&shown.current!==null)return;
  const before=shown.current,view=here+(editing?' form':'');shown.current=view;
  if(before===null||before===view)return;
  window.scrollTo({top:listed?listTop.current:0,behavior:'instant'});
  if(document.activeElement&&document.activeElement!==document.body)return;
  const target=listed?[...root.current?.querySelectorAll<HTMLElement>('a.lib-open')??[]].find(link=>before.startsWith(link.getAttribute('href')!)):root.current?.querySelector<HTMLElement>('h3[tabindex]');
  (target??root.current?.closest('main'))?.focus({preventScroll:true});
 },[here,listed,editing,opening]);
 const place:LibraryPlace={
  // Until the step back has finished, a deleted record already shows the list.
  id:removing!==null&&removing===id&&!write&&!data?.items.some(item=>item.id===id)?null:id,editing,opening,listHref:LIST,itemHref:address,
  toList:event=>{if(!plainWorkspaceClick(event))return;event.preventDefault();leave(LIST,false);},
  create:()=>navigate(NEW),edit:item=>navigate(address(item,true)),
  resume:()=>{if(draft)navigate(draft.revision===null?NEW:address(draft.id,true));},
  remove:item=>{setRemoving(item.id);library.remove(item);}
 };
 return <div ref={root}><LibraryPage library={library} place={place}/></div>;
}
