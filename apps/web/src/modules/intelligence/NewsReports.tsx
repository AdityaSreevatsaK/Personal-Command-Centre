import './news-reports.css';
import React,{useId,useState} from 'react';
import type {Headline} from './public-intelligence-model';
// The other reports of a card's event, folded behind one line. They keep their own
// headlines, sources and links, so a wrong match never hides a story.
export function NewsReports({reports,about}:{reports:readonly Headline[];about:(h:Headline)=>React.ReactNode}){
 const [open,setOpen]=useState(false),list=useId();
 const [next]=reports;if(!next)return null;
 const label=reports.length===1?'1 more report':reports.length+' more reports';
 return <div className="news-reports"><button type="button" aria-expanded={open} aria-controls={open?list:undefined} aria-label={label+': '+next.title} onClick={()=>setOpen(!open)}>{label}</button>
  {open&&<ul id={list}>{reports.map(h=><li key={h.id}><a href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a>{about(h)}</li>)}</ul>}</div>;
}
