import React from 'react';
import {DoneBox} from '../workspace/DoneBox';
import {HomeIcon} from '../workspace/HomeIcon';
type OwnIcon='reopen'|'note'|'checklist'|'delete';
type Props=Omit<React.ButtonHTMLAttributes<HTMLButtonElement>,'type'|'title'|'className'|'aria-label'>&{icon:OwnIcon|'complete'|'add'|'edit';action:string;name?:string};
const paths:Record<OwnIcon,string>={
 reopen:'M5 5v5h5M5.5 10a7.5 7.5 0 1 1-1 5',
 note:'M6 3.5h8.5L19 8v12.5H6zM14 3.5V8.5h5M9 12.5h7M9 16h5',
 checklist:'M4 6.5l1.5 1.5L8.5 5M4 13l1.5 1.5 3-3M12 7h8M12 13.5h8M4.5 19h3M12 19h8',
 delete:'M4.5 7h15M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5'
};
// The tooltip says what the button does; the label adds which item it is for.
export function PlannerIconButton({icon,action,name,...rest}:Props){
 return <button {...rest} type="button" className="pd-icon" data-icon={icon} title={action} aria-label={name===undefined?action:action+': '+name}>
  {icon==='complete'?<DoneBox/>:icon==='add'||icon==='edit'?<HomeIcon name={icon==='add'?'plus':'edit'}/>:<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[icon]}/></svg>}
 </button>;
}
