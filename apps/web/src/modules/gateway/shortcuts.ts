// Session-only shortcuts over an authorised directory. No browser history or storage.
export type ShortcutLink=Readonly<{id:string;revision:number;categoryId:string}>;
export type ShortcutCategory=Readonly<{id:string;label:string}>;
export type ShortcutDirectory<L extends ShortcutLink=ShortcutLink,C extends ShortcutCategory=ShortcutCategory>=Readonly<{links:readonly L[];categories:readonly C[]}>;
export type ShortcutRef=Readonly<{id:string;revision:number}>;
export type Shortcuts=Readonly<{favourites:readonly ShortcutRef[];recent:readonly ShortcutRef[]}>;
export type ShortcutView='all'|'favourites'|'recent'|'entertainment'|'engineering';
export const VIEWS:readonly {id:ShortcutView;label:string}[]=Object.freeze([{id:'all',label:'All applications'},{id:'favourites',label:'Favourites'},{id:'recent',label:'Recently launched'},{id:'entertainment',label:'Entertainment'},{id:'engineering',label:'Engineering'}]);
export const RECENT_LIMIT=20;
const FAVOURITES_LIMIT=300;
export const emptyShortcuts=():Shortcuts=>Object.freeze({favourites:Object.freeze([]),recent:Object.freeze([])});
const same=(a:ShortcutRef,b:ShortcutRef)=>a.id===b.id&&a.revision===b.revision;
const reference=(l:ShortcutRef):ShortcutRef=>Object.freeze({id:l.id,revision:l.revision});
function eligible(d:ShortcutDirectory,r:ShortcutRef){return d.links.find(l=>same(l,r)&&d.categories.some(c=>c.id===l.categoryId));}
function retain(d:ShortcutDirectory,rows:readonly ShortcutRef[],limit:number){
 const out:ShortcutRef[]=[];
 for(const r of rows){if(out.length>=limit)break;if(eligible(d,r)&&!out.some(v=>same(v,r)))out.push(reference(r));}
 return Object.freeze(out);
}
export function pruneShortcuts(d:ShortcutDirectory,s:Shortcuts):Shortcuts{
 const favourites=retain(d,s.favourites,FAVOURITES_LIMIT),recent=retain(d,s.recent,RECENT_LIMIT);
 if(favourites.length===s.favourites.length&&recent.length===s.recent.length)return s;
 return Object.freeze({favourites,recent});
}
export type ShortcutAction=Readonly<{type:'toggle-favourite'|'launch';link:ShortcutRef}>|Readonly<{type:'clear-recent'}>;
export function changeShortcuts(d:ShortcutDirectory,s:Shortcuts,a:ShortcutAction):Shortcuts{
 const p=pruneShortcuts(d,s);
 if(a.type==='clear-recent')return Object.freeze({...p,recent:Object.freeze([])});
 const l=eligible(d,a.link);if(!l)return p;
 if(a.type==='toggle-favourite'){
  const old=p.favourites.some(v=>same(v,l));
  return Object.freeze({...p,favourites:Object.freeze(old?p.favourites.filter(v=>!same(v,l)):[...p.favourites,reference(l)].slice(0,FAVOURITES_LIMIT))});
 }
 return Object.freeze({...p,recent:Object.freeze([reference(l),...p.recent.filter(v=>!same(v,l))].slice(0,RECENT_LIMIT))});
}
export function isFavourite(d:ShortcutDirectory,s:Shortcuts,l:ShortcutRef){return !!eligible(d,l)&&s.favourites.some(v=>same(v,l));}
// Apply to the existing gateway's search projection, never to a second data source.
export function shortcutView<L extends ShortcutLink,C extends ShortcutCategory>(d:ShortcutDirectory<L,C>,s:Shortcuts,view:ShortcutView):ShortcutDirectory<L,C>{
 if(view==='all')return d;
 let links:readonly L[];
 if(view==='favourites')links=d.links.filter(l=>isFavourite(d,s,l));
 else if(view==='recent')links=s.recent.flatMap(r=>{const l=eligible(d,r) as L|undefined;return l?[l]:[];});
 else {const ids=new Set(d.categories.filter(c=>c.label.trim().toLowerCase()===view).map(c=>c.id));links=d.links.filter(l=>ids.has(l.categoryId));return {categories:d.categories.filter(c=>ids.has(c.id)),links};}
 const categories=new Set(links.map(l=>l.categoryId));
 return {categories:d.categories.filter(c=>categories.has(c.id)),links};
}

// Apply the category selector only to the current authorised, searched view.
// Unknown or retired category IDs never broaden the selection.
export function filterShortcutCategory<L extends ShortcutLink,C extends ShortcutCategory>(d:ShortcutDirectory<L,C>,categoryId:string):ShortcutDirectory<L,C>{
 if(categoryId==='')return d;
 const categories=d.categories.filter(c=>c.id===categoryId);
 return {categories,links:categories.length?d.links.filter(l=>l.categoryId===categoryId):[]};
}
