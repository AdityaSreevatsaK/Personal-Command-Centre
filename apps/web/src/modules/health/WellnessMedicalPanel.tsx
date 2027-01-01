import React,{useState,type FormEvent} from 'react';
import {decodeMedical,MAX_MEDICAL_RECORDS,type Ailment,type MedicalData,type MedicalKind,type MedicalRecord,type Medicine,type WellnessMedical} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {formatDay} from './wellness-series';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {blocked,ChangedNotice,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
type Props={client:WellnessClient;write:WellnessWrite;profileId:string;fresh:boolean};
type Draft=Readonly<{name:string;notes:string;status:string;onset:string;dosage:string;schedule:string;start:string;end:string}>;
const blank:Draft={name:'',notes:'',status:'active',onset:'',dosage:'',schedule:'',start:'',end:''};
const WORDS={'health-condition':{title:'Ailments',one:'ailment',ended:'resolved'},'health-medicine':{title:'Medicines',one:'medicine',ended:'stopped'}} as const;
const isMedicine=(data:MedicalData):data is Medicine=>'dosage' in data;
const draftOf=(data:MedicalData):Draft=>isMedicine(data)?{...blank,...data,start:data.start??'',end:data.end??''}:{...blank,...data,onset:data.onset??''};
function MedicalForm({client,write,profileId,kind,record,onDone}:Omit<Props,'fresh'>&{kind:MedicalKind;record:MedicalRecord|null;onDone:()=>void}){
 const [draft,setDraft]=useState<Draft>(()=>record?draftOf(record.data):blank),[error,setError]=useState(''),first=useOpeningFocus<HTMLInputElement>(),words=WORDS[kind],save=useCheckedSave(client,write,onDone);
 const [shown,setShown]=useState(draft);useUnsavedText(draft,shown);
 // The revision the typed values are based on, not the latest one read.
 const [base,setBase]=useState(record?.revision??0),newer=record&&record.revision!==base?record:null;
 const field=(name:keyof Draft)=>({value:draft[name],onChange:(event:{target:{value:string}})=>{const {value}=event.target;setDraft(d=>({...d,[name]:value}));}});
 async function submit(event:FormEvent){
  event.preventDefault();if(newer)return;const {name,notes,status,onset,dosage,schedule,start,end}=draft,shared={name:name.trim(),status,notes:notes.trim()};
  const data=decodeMedical(kind,kind==='health-condition'?{...shared,onset:onset||null}:{...shared,dosage:dosage.trim(),schedule:schedule.trim(),start:start||null,end:end||null});
  if(!data){setError(!shared.name?'Enter a name.':start&&end&&start>end?'The end date is before the start date.':'Check the dates and the length of each field.');return;}
  setError('');await save({command:'save-medical',profileId,kind,id:record?.id??null,data,expected:base});
 }
 return <form className="wellness-form" noValidate onSubmit={event=>void submit(event)}><h4>{record?'Edit '+words.one:'Add '+(kind==='health-condition'?'an ':'a ')+words.one}</h4><div className="wellness-fields"><label>Name<input ref={first} maxLength={120} required autoComplete="off" {...field('name')}/></label><label>Status<select {...field('status')}><option value="active">Active</option><option value={words.ended}>{words.ended[0]!.toUpperCase()+words.ended.slice(1)}</option></select></label>
  {kind==='health-condition'?<label>Started on<input type="date" {...field('onset')}/></label>:<><label>Dose as prescribed<input maxLength={120} autoComplete="off" {...field('dosage')}/></label><label>When it is taken<input maxLength={120} autoComplete="off" {...field('schedule')}/></label><label>Started on<input type="date" {...field('start')}/></label><label>Ended on<input type="date" {...field('end')}/></label></>}</div>
  <label>Notes<textarea rows={3} maxLength={1200} {...field('notes')}/></label>{newer&&<ChangedNotice saved={summary(newer.data)} onLoad={()=>{const saved=draftOf(newer.data);setDraft(saved);setShown(saved);setBase(newer.revision);setError('');}} onKeep={()=>setBase(newer.revision)}/>}<p className="wellness-error" role="alert">{error}</p><div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||!!newer}>Save</button><button type="button" onClick={onDone}>Cancel</button></div></form>;
}
const details=(data:Ailment|Medicine):readonly (readonly [string,string])[]=>(isMedicine(data)?[['Dose',data.dosage],['Taken',data.schedule],['Started',data.start?formatDay(data.start):''],['Ended',data.end?formatDay(data.end):'']] as const:[['Started',data.onset?formatDay(data.onset):'']] as const).filter(([,value])=>value!=='');
const summary=(data:Ailment|Medicine)=>[data.name,data.status,...details(data).map(([label,value])=>label+': '+value),...(data.notes?['Notes: '+data.notes]:[])].join(' · ');
function MedicalSection({kind,records,...props}:Props&{kind:MedicalKind;records:readonly MedicalRecord[]}){
 const [open,setOpen]=useState<Readonly<{kind:'add'}>|Readonly<{kind:'edit'|'delete';id:string}>|null>(null),{client,write,profileId,fresh}=props,words=WORDS[kind],busy=blocked(write)||!fresh,close=()=>setOpen(null);
 const ordered=[...records].sort((a,b)=>Number(a.data.status!=='active')-Number(b.data.status!=='active')||a.data.name.localeCompare(b.data.name));
 return <section className="wellness-panel" aria-label={words.title}><div className="wellness-heading"><h3>{words.title}</h3><button type="button" disabled={busy||records.length>=MAX_MEDICAL_RECORDS} onClick={()=>setOpen({kind:'add'})}>Add {words.one}</button></div>
  {open?.kind==='add'&&<MedicalForm client={client} write={write} profileId={profileId} kind={kind} record={null} onDone={close}/>}
  {ordered.length===0?open===null&&<p className="wellness-hint">Nothing recorded.</p>:<ul className="wellness-medical">{ordered.map(record=>{const here=open!==null&&open.kind!=='add'&&open.id===record.id?open.kind:null,{name,status,notes}=record.data;return <li key={record.id} data-ended={status!=='active'}>
   {here==='edit'?<MedicalForm client={client} write={write} profileId={profileId} kind={kind} record={record} onDone={close}/>:<><div className="wellness-heading"><h4>{name}</h4><span className="wellness-status">{status[0]!.toUpperCase()+status.slice(1)}</span></div><dl>{details(record.data).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{notes&&<p className="wellness-notes">{notes}</p>}
   {here==='delete'?<ConfirmDelete label={'Delete '+words.one} question={<>Delete {name}? It will be removed for good.</>} busy={busy} onCancel={close} onDelete={()=>void client.write({command:'delete-medical',profileId,kind,id:record.id,expected:record.revision}).then(done=>{if(done)close();})}/>:<div className="wellness-actions"><button type="button" disabled={busy} aria-label={'Edit '+name} onClick={()=>setOpen({kind:'edit',id:record.id})}>Edit</button><button type="button" disabled={busy} aria-label={'Delete '+name} onClick={()=>setOpen({kind:'delete',id:record.id})}>Delete</button></div>}</>}</li>;})}</ul>}</section>;
}
export function WellnessMedicalPanel({data,...props}:Omit<Props,'profileId'>&{data:WellnessMedical}){
 return <><div className="wellness-columns"><MedicalSection {...props} profileId={data.profileId} kind="health-condition" records={data.ailments}/><MedicalSection {...props} profileId={data.profileId} kind="health-medicine" records={data.medicines}/></div><p className="wellness-hint">This page only keeps your own records. It does not check doses or give medical advice.</p></>;
}
