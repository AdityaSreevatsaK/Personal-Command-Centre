import React,{useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {Directory,Link} from '../../../../api/src/modules/gateway/domain';
import type {ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import {ICON_LIMITS,type IconChange} from '../../../../../packages/shared-core/link-icons';
import {iconsIn,parseIconFile,planIcons,shrinkIcon,shrinkIconUrl,ICON_FILE_LIMIT,type IconPlan,type IconWrite,type LinkIconState,type LinkIconStore} from './link-icons';
import {tileHue,tileInitials} from './tile-icon';
import {showToast} from '../../core/toast-store';
export type LinkIcons=LinkIconState&Readonly<{save:(changes:readonly IconChange[])=>Promise<boolean>}>;
// Asks for the icons of a list only once that list is on screen (`listed`).
export function useSharedIcons(store:LinkIconStore,scope:ViewScope|null,listed:boolean):LinkIconState|undefined{
 const held=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 useEffect(()=>{if(scope&&listed)void store.load(scope);},[store,scope,listed]);
 return iconsIn(held,scope);
}
export function useLinkIcons(store:LinkIconStore,scope:ViewScope,listed:boolean,write:IconWrite|undefined):LinkIcons|undefined{
 const state=useSharedIcons(store,scope,listed);
 return useMemo(()=>state&&write?{...state,save:changes=>store.save(scope,changes,write)}:undefined,[state,store,scope,write]);
}
// The initials stay whenever there is no icon or the browser cannot draw it.
export function TileIcon({name,src,className='gw-icon',letters=tileInitials(name)}:{name:string;src:string|undefined;className?:string;letters?:string|undefined}){
 const [broken,setBroken]=useState<string|null>(null),shown=src&&broken!==src?src:null;
 return <span className={className+(shown?' gw-logo':'')} aria-hidden="true" style={{'--gw-hue':tileHue(name)} as React.CSSProperties}>{shown?<img src={shown} alt="" decoding="async" onError={()=>setBroken(shown)}/>:letters}</span>;
}
// Saves at once, apart from the link's own fields.
export function LinkIconEditor({link,icons}:{link:Link;icons:LinkIcons}){
 const [message,setMessage]=useState(''),current=icons.icons.get(link.id);
 async function choose(file:File){
  setMessage('');
  const icon=file.size>ICON_LIMITS.source?null:await shrinkIcon(new Uint8Array(await file.arrayBuffer()));
  if(!icon){setMessage('Choose a PNG, ICO or WebP image of at most 256 KB.');return;}
  if(await icons.save([{linkId:link.id,icon}]))showToast('Icon saved.');else setMessage('It could not be confirmed that the icon was saved. You can safely try again.');
 }
 return <div className="gw-icon-editor"><TileIcon name={link.label} src={current}/>
  <label>Icon (saved at once) <input type="file" accept=".png,.ico,.webp,image/png,image/x-icon,image/webp" disabled={icons.busy} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void choose(file);}}/></label>
  {current&&<button type="button" disabled={icons.busy} onClick={()=>{setMessage('');void icons.save([{linkId:link.id,icon:null}]).then(ok=>{if(!ok)setMessage('It could not be confirmed that the icon was removed. You can safely try again.');});}}>Remove icon</button>}
  {message&&<p role="status">{message}</p>}
 </div>;
}
export function IconImport({directory,icons,onSaved}:{directory:Directory;icons:LinkIcons;onSaved:(message:string)=>void}){
 const [open,setOpen]=useState(false),[plan,setPlan]=useState<(IconPlan&{invalid:number})|null>(null),[message,setMessage]=useState('');
 const ticket=useRef(0);
 // A preview belongs to the directory it was made from.
 useLayoutEffect(()=>{ticket.current++;setPlan(null);},[directory]);
 async function inspect(file:File){
  const mine=++ticket.current;setPlan(null);setMessage('');
  if(file.size>ICON_FILE_LIMIT){setMessage('The file is larger than 4 MB.');return;}
  let entries;try{entries=parseIconFile(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())));}catch{entries=null;}
  if(mine!==ticket.current)return;
  if(!entries){setMessage('This is not an icon file. Nothing changed.');return;}
  const found=planIcons(directory,entries),matches:{link:Link;icon:string}[]=[];let invalid=0;
  // Only icons for existing links are decoded.
  for(const match of found.matches){const icon=await shrinkIconUrl(match.icon);if(icon)matches.push({link:match.link,icon});else invalid++;}
  if(mine!==ticket.current)return;
  setPlan({...found,matches,invalid});
 }
 const close=()=>{ticket.current++;setPlan(null);setMessage('');setOpen(false);};
 async function attach(){
  if(!plan)return;
  setMessage('');
  if(await icons.save(plan.matches.map(m=>({linkId:m.link.id,icon:m.icon})))){close();onSaved('Icons saved.');}
  else setMessage('Not every icon was saved. At most '+ICON_LIMITS.links+' links can have one. Importing the file again is safe.');
 }
 if(!open)return <button type="button" onClick={()=>setOpen(true)}>Import icons</button>;
 return <section aria-label="Icon import">
  <h3>Import icons</h3><p>Choose a JSON list of {'{"url","icon"}'} pairs. Each url must equal the address of an existing application, and each icon is a PNG, ICO or WebP data URL. Nothing changes until you confirm.</p>
  <label>Icon file <input type="file" accept=".json,application/json" disabled={icons.busy} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void inspect(file);}}/></label>
  {plan&&<><p role="status">{plan.matches.length} to attach; {plan.unmatched.length} addresses without an application; {plan.invalid} unusable images; {plan.repeated} repeated addresses.</p>
   {plan.matches.length>0&&<ul className="gw-icon-preview">{plan.matches.map(m=><li key={m.link.id}><TileIcon name={m.link.label} src={m.icon}/>{m.link.label}{icons.icons.has(m.link.id)&&<small> (replaces the current icon)</small>}</li>)}</ul>}
   {plan.unmatched.length>0&&<details><summary>Unmatched addresses</summary><ul>{plan.unmatched.map(url=><li key={url}>{url}</li>)}</ul></details>}
   <button type="button" disabled={icons.busy||!plan.matches.length} onClick={()=>void attach()}>Attach {plan.matches.length} icons</button></>}
  <button type="button" disabled={icons.busy} onClick={close}>Close</button>
  {message&&<p role="status">{message}</p>}
 </section>;
}
