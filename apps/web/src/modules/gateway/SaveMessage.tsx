import React,{useEffect,useState} from 'react';
// Says what became of a save, above the applications. It stays in sight while the page is scrolled,
// so a message that neither ends by itself nor offers a button can be closed.
export function SaveMessage({text,busy,action}:{text:string;busy:boolean;action:React.ReactNode}){
 const [closed,setClosed]=useState(false);
 useEffect(()=>setClosed(false),[text]);
 return closed?null:<div className="gw-said"><p role="status">{text}</p>{action??(!busy&&<button type="button" onClick={()=>setClosed(true)}>Close</button>)}</div>;
}
