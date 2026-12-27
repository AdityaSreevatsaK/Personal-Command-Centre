import React from 'react';
import {SectionIcon} from '../workspace/SectionIcon';
import {useOwnPages,type OwnPage} from './own-pages';
import './gateway.css';
// Plain links to app addresses: the workspace turns a plain click into an in-app change.
export function OwnPageTiles({pages}:{pages:readonly OwnPage[]}){
 return <ul>{pages.map(page=><li className="gw-card" key={page.href}><SectionIcon name={page.icon}/><a className="gw-card-link" href={page.href}><span className="gw-card-name">{page.title}</span></a></li>)}</ul>;
}
// Stands outside the directory, so it shows while that is loading and when it cannot be read.
export function OwnPages(){
 const pages=useOwnPages();
 if(!pages.length)return null;
 return <nav className="gateway gw-own" aria-labelledby="gw-own-title"><header className="gw-header"><h2 id="gw-own-title">Pages in this app</h2></header><div className="gateway-category"><OwnPageTiles pages={pages}/></div></nav>;
}
