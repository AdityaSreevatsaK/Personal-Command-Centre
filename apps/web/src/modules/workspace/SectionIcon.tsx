import React from 'react';
import {sectionArt,type SectionIconName} from './section-art';
import './section-icon.css';
// Decorative: every place that shows one also writes the section's name.
export function SectionIcon({name}:{name:SectionIconName}){
 const {tile,shapes}=sectionArt[name],paint=(value:unknown)=>value===undefined?undefined:value==='@tile'?tile:String(value);
 return <svg className="section-icon" aria-hidden="true" focusable="false" viewBox="0 0 48 48">
  <rect x="1" y="1" width="46" height="46" rx="13" fill={tile}/>
  {shapes.map(([Tag,{fill,stroke,...attributes}],index)=><Tag key={index} {...attributes} fill={paint(fill)} stroke={paint(stroke)}/>)}
 </svg>;
}
