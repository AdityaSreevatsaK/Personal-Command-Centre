import './news-image.css';
import React,{useState} from 'react';
import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
// The publisher's own picture, relayed by our server from the story key. Always
// rendered beside its headline, so it is decorative and has empty alt text. The
// frame has a fixed shape, so nothing moves when the picture arrives or fails.
// Without a picture it holds a faint newspaper, drawn here so it needs no request.
export function NewsImage({name}:{name:string|undefined}){
 const [failed,setFailed]=useState(false);
 return <span className="news-image" aria-hidden="true">{name===undefined||failed?<svg viewBox="0 0 34 29" focusable="false"><rect x="1" y="1" width="32" height="27" rx="4"/><path d="M7 7.6h20v1.6H7zM7 15.5h20M7 21h13"/></svg>:<img src={controllerPath('getNewsImage',name)} alt="" width={550} height={309} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>}</span>;
}
