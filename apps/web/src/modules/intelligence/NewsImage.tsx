import './news-image.css';
import React,{useState} from 'react';
import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
// The publisher's own picture, relayed by our server from the story key. Always
// rendered beside its headline, so it is decorative and has empty alt text. The
// frame has a fixed shape and stays when the picture fails, so nothing moves.
export function NewsImage({name}:{name:string}){
 const [failed,setFailed]=useState(false);
 return <span className="news-image" aria-hidden="true">{failed?null:<img src={controllerPath('getNewsImage',name)} alt="" width={550} height={309} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>}</span>;
}
