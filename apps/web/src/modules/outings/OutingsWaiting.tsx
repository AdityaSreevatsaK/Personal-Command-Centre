import React from 'react';
import {outingContent,type OutingItem} from '../../../../../packages/shared-core/outings';
import type {Stop,Waiting} from '../../offline/outings-waiting';
import {plural} from '../bills/bills-model';
import {differences,isReadable} from './outings-model';
import type {Decision,Outings} from './outings-client';
const REFUSED:Readonly<Record<Exclude<Stop,'changed'>,string>>={full:'There is no room for another outing. Delete one, then send this again.',refused:'The server did not accept it. Send it again, or open the outing and change it.'};
type Props=Readonly<{outings:Outings;waiting:readonly Waiting[];items:readonly OutingItem[];
 // The saved versions on screen are the newest known, so a choice between two is about what is there now.
 fresh:boolean;focus:(id:string)=>void}>;
// What waits on this device and is not a card in the list: the count, deletes, and what needs a decision.
export function WaitingChanges({outings,waiting,items,fresh,focus}:Props){
 if(!waiting.length)return null;
 const saved=(w:Waiting)=>items.find(item=>item.id===w.id)??null,mine=(w:Waiting)=>w.content&&outingContent(w.content);
 const title=(w:Waiting)=>{const item=saved(w);return (mine(w)??(w.prior&&outingContent(w.prior))??(item&&isReadable(item)?item.content:null))?.title??'An outing';};
 const decide=(w:Waiting,how:Decision)=>{outings.decide(w,how);focus('out-top');};
 const going=waiting.filter(w=>w.stop===null),deleted=going.filter(w=>w.content===null),refused=waiting.filter(w=>w.stop==='full'||w.stop==='refused'),changed=waiting.filter(w=>w.stop==='changed');
 return <section className="wellness-panel out-waiting" aria-labelledby="out-waiting-title"><h3 id="out-waiting-title">Waiting on this device</h3>
  {going.length>0&&<p role="status"><strong>{plural(going.length,'change')} waiting to send.</strong> {going.length===1?'It goes':'They go'} out by {going.length===1?'itself':'themselves'} when the connection and your sign-in are back.</p>}
  {deleted.length>0&&<ul className="out-plain">{deleted.map(w=><li key={w.id}><p>Deleted: <strong>{title(w)}</strong></p><button type="button" aria-label={'Bring back '+title(w)} onClick={()=>decide(w,'back')}>Bring back</button></li>)}</ul>}
  {refused.length>0&&<ul className="out-plain">{refused.map(w=><li key={w.id}><p><strong>{title(w)}</strong> was not {w.content?'saved':'deleted'}. {REFUSED[w.stop as keyof typeof REFUSED]}</p><button type="button" aria-label={'Send '+title(w)+' again'} onClick={()=>decide(w,'again')}>Send again</button><button type="button" aria-label={'Drop the change to '+title(w)} onClick={()=>decide(w,'saved')}>Drop my change</button></li>)}</ul>}
  {changed.map(w=><Choice key={w.id} title={title(w)} waiting={w} saved={saved(w)} fresh={fresh&&outings.canChoose(w)} decide={how=>decide(w,how)}/>)}</section>;
}
function Choice({title,waiting,saved,fresh,decide}:{title:string;waiting:Waiting;saved:OutingItem|null;fresh:boolean;decide:(how:Decision)=>void}){
 const mine=waiting.content&&outingContent(waiting.content),theirs=saved&&isReadable(saved)?saved.content:null,id='out-choose-'+waiting.id;
 const rows=mine&&theirs?differences(mine,theirs):[];
 const what=!fresh?'':!saved?' There it was deleted.':!theirs?' The saved version can’t be opened here.':!mine?' You deleted it here.':rows.length?'':' Both versions hold the same.';
 return <div className="wellness-confirm" role="group" aria-labelledby={id}><p id={id}><strong>{title}</strong> was also changed elsewhere, so your change was not sent. Nothing was overwritten.{what}</p>
  {fresh&&rows.length>0&&<table className="out-versions"><thead><tr><th scope="col"><span className="out-sr">What</span></th><th scope="col">Your change</th><th scope="col">Saved version</th></tr></thead><tbody>{rows.map(({name,mine,saved})=><tr key={name}><th scope="row">{name}</th><td>{mine||'Nothing'}</td><td>{saved||'Nothing'}</td></tr>)}</tbody></table>}
  <div className="wellness-actions"><button type="button" disabled={!fresh} onClick={()=>decide('mine')}>{!mine?'Delete it anyway':fresh&&!saved?'Add mine again':'Use my change'}</button><button type="button" disabled={!fresh} onClick={()=>decide('saved')}>{fresh&&!saved?'Leave it deleted':'Use the saved version'}</button>{!fresh&&<small>You can choose once the saved version is loaded.</small>}</div></div>;
}
