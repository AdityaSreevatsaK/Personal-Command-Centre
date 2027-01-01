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
// The whole answer at once: the short answer, the detail and the sources.
export function LearningAnswer({content}:{content:Learning}){
 return <><div className="lc-short"><FormattedText text={content.short}/></div>
  {content.more&&<div className="lc-more"><FormattedText text={content.more}/></div>}
  <Sources content={content}/></>;
}
