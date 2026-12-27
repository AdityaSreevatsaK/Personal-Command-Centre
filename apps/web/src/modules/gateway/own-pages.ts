import {createContext,useContext} from 'react';
import {find,findItems,type FindItem,type FindPage} from '../workspace/finder';
// The web app's own pages, as the menu offers them to this person. Set by the workspace layout,
// so this page keeps no list of its own and needs no request to show them.
export const OwnPagesContext=createContext<readonly FindPage[]>([]);
export const useOwnPages=()=>useContext(OwnPagesContext);
export type OwnPage=Pick<FindItem,'title'|'icon'|'href'>;
// Matched the way the "Find anything" box matches pages, so "todo" also finds the planner.
export const findOwnPages=(pages:readonly FindPage[],query:string):readonly OwnPage[]=>find(findItems({pages,directory:null,festivals:[],events:[],priorities:null},Date.now()),query,pages.length);
