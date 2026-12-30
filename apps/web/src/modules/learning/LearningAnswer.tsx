import React from 'react';
import {sourceSite,type Learning} from '../../../../../packages/shared-core/learning';
import {FormattedText} from '../../core/FormattedText';
import {dayText} from './learning-model';
// A source is typed or pasted text, so the site that it really leads to always stands beside its name.
function Sources({content:{sources,checked}}:{content:Learning}){
 if(!sources.length)return <p className="lib-muted">No source added.</p>;
 return <div className="lc-sources"><b>{sources.length===1?'Source':'Sources'}{checked&&', checked '+dayText(checked)}</b><ul>{sources.map(({name,url},i)=>{
  const site=sourceSite(url);if(site===null)return null;
  return <li key={i}><a href={url} title={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><bdi>{name||site}</bdi></a>{name&&<> <bdi className="lib-muted">{site}</bdi></>}</li>;})}</ul></div>;
}
// The short answer, the detail once it is asked for, and the sources. title: the id of the question's heading.
export function LearningAnswer({content,longer,title,more}:{content:Learning;longer:boolean;title:string;more:()=>void}){
 return <><div className="lc-short"><FormattedText text={content.short}/></div>
  {content.more&&longer&&<div className="lc-more"><FormattedText text={content.more}/></div>}
  {content.more&&<div><button type="button" className="lc-quiet" aria-expanded={longer} aria-describedby={title} onClick={more}>{longer?'Show less':'Show more detail'}</button></div>}
  <Sources content={content}/></>;
}
