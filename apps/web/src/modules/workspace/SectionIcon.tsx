import React,{useId} from 'react';
import {gradients,sectionArt,type SectionIconName} from './section-art';
import './section-icon.css';
// Decorative: every place that shows one also writes the section's name.
export function SectionIcon({name}:{name:SectionIconName}){
 // Ids are per instance: a gradient inside a hidden page would not paint elsewhere.
 const id='si'+useId().replace(/[^\w-]/g,''),art=sectionArt[name];
 return <svg className="section-icon" aria-hidden="true" focusable="false" viewBox="0 0 48 48">
  <defs>{Object.entries(gradients(art.tile)).map(([key,[from,to]])=><linearGradient key={key} id={id+key} x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stopColor={from}/><stop offset="1" stopColor={to}/></linearGradient>)}</defs>
  <rect x="1" y="1" width="46" height="46" rx="13" fill={'url(#'+id+'tile)'}/>
  <path d="M1 22V14C1 6.8 6.8 1 14 1h20c7.2 0 13 5.800 13 13v3C34 15 14 17 1 22Z" fill="#fff" opacity=".18"/>
  {art.shapes.map(([Tag,{fill,...attributes}],index)=><Tag key={index} {...attributes} fill={String(fill).replace(/^@(\w+)$/,'url(#'+id+'$1)')}/>)}
 </svg>;
}
