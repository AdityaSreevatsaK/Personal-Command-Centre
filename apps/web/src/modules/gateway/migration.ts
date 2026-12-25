import {apply,httpsUrl,LIMITS,type Directory,type Command} from '../../../../api/src/modules/gateway/domain';
export const PORTABLE_LIMIT=1024*1024;
type PortableLink=Readonly<{label:string;url:string;order:number}>;
type PortableCategory=Readonly<{label:string;order:number;links:readonly PortableLink[]}>;
export type Portable=Readonly<{version:1;categories:readonly PortableCategory[]}>;
type Preview=Readonly<{ok:true;categoriesToAdd:number;linksToAdd:number;duplicates:number;conflicts:number}>|Readonly<{ok:false}>;
const bad=()=>({ok:false as const});
const exact=(x:unknown,fields:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const normal=(s:string)=>s.trim().toLowerCase();
const owner='migration-preview';
// Only local, explicitly selected links; no owner IDs, revisions, shortcuts,
// session data, private metadata or network calls in the portable file.
export function portableSelection(directory:Directory,selected:ReadonlySet<string>):Portable|null{
 const links=directory.links.filter(l=>selected.has(JSON.stringify([l.id,l.revision])));
 if(!links.length)return null;
 const categories=directory.categories.filter(c=>links.some(l=>l.categoryId===c.id)).map(c=>({label:c.label,order:c.order,links:links.filter(l=>l.categoryId===c.id).map(l=>({label:l.label,url:l.url,order:l.order}))}));
 const payload={version:1 as const,categories};return previewMigration({categories:[],links:[]},payload).ok?payload:null;
}
// Preview is deliberately non-mutating. Use the existing domain transition
// for semantic validation, and only a throwaway in-memory directory/ID.
export function previewMigration(directory:Directory,raw:unknown):Preview{
 if(!exact(raw,['version','categories'])||raw.version!==1||!Array.isArray(raw.categories)||raw.categories.length>LIMITS.categories)return bad();
 let state={ownerId:owner,directory},categoriesToAdd=0,linksToAdd=0,duplicates=0,conflicts=0,count=0,seq=0;
 const seen=new Set<string>();
 const allocate=()=>{let id:string;do{id='migration-preview-'+(++seq);}while(state.directory.categories.some(c=>c.id===id)||state.directory.links.some(l=>l.id===id));return id;};
 function add(command:Command,id:string){const result=apply(state,owner,command,id);if(!result.ok)return false;state=result.state;return true;}
 for(const rawCategory of raw.categories){
  if(!exact(rawCategory,['label','order','links'])||typeof rawCategory.label!=='string'||typeof rawCategory.order!=='number'||!Array.isArray(rawCategory.links)||rawCategory.links.length>LIMITS.links)return bad();
  const label=rawCategory.label,order=rawCategory.order,categoryKey=normal(label);
  if(seen.has(categoryKey))return bad();seen.add(categoryKey);
  const validated=apply({ownerId:owner,directory:{categories:[],links:[]}},owner,{kind:'createCategory',label,order},'validation');
  if(!validated.ok)return bad();
  const matches=state.directory.categories.filter(c=>normal(c.label)===categoryKey);
  let categoryId:string|null=matches.length===1?matches[0]!.id:null;
  if(matches.length>1)conflicts++;
  else if(!categoryId){categoryId=allocate();if(!add({kind:'createCategory',label,order},categoryId))return bad();categoriesToAdd++;}
  for(const rawLink of rawCategory.links){
   if(++count>LIMITS.links||!exact(rawLink,['label','url','order'])||typeof rawLink.label!=='string'||typeof rawLink.url!=='string'||typeof rawLink.order!=='number')return bad();
   const linkLabel=rawLink.label,safe=httpsUrl(rawLink.url);if(!safe)return bad();
   const check=apply({ownerId:owner,directory:{categories:[{id:'validation',label:'Validation',order:0,revision:1}],links:[]}},owner,{kind:'createLink',categoryId:'validation',label:rawLink.label,url:safe.url,order:rawLink.order},'validation-link');
   if(!check.ok)return bad();
   if(!categoryId){conflicts++;continue;}
   const existing=state.directory.links.filter(l=>l.categoryId===categoryId&&(l.url===safe.url||normal(l.label)===normal(linkLabel)));
   if(existing.length){
    if(existing.length===1&&existing[0]!.url===safe.url&&normal(existing[0]!.label)===normal(linkLabel))duplicates++;
    else conflicts++;
    continue;
   }
   if(!add({kind:'createLink',categoryId,label:rawLink.label,url:safe.url,order:rawLink.order},allocate()))return bad();linksToAdd++;
  }
 }
 return Object.freeze({ok:true,categoriesToAdd,linksToAdd,duplicates,conflicts});
}

export const IMPORT_UNDONE='Import undone.';
// The server adds by the preview's own rules to the exact revisions previewed,
// so a confirmed import added what the preview counted.
export function importMessage({categoriesToAdd,linksToAdd}:Readonly<{categoriesToAdd:number;linksToAdd:number}>):string{
 const links=linksToAdd+(linksToAdd===1?' link':' links'),categories=categoriesToAdd+(categoriesToAdd===1?' new category':' new categories');
 return (!categoriesToAdd?links:!linksToAdd?categories:links+' and '+categories)+' added.';
}

// Optional owner-selected seed mode. Validate the whole file before omitting
// existing destinations; never overwrite, move or rename an accepted row.
// Exact canonical HTTPS URL equality is global across categories, not just
// the proposed group. A changed URL with the same name remains a conflict.
export function prepareMissingDestinations(directory:Directory,raw:unknown):{portable:Portable;preview:Preview}|null{
 const check=previewMigration({categories:[],links:[]},raw);
 if(!check.ok||check.conflicts)return null;
 const input=raw as Portable;
 const urls=new Set(directory.links.flatMap(l=>{const u=httpsUrl(l.url);return u?[u.url]:[]}));
 const names=new Set(directory.links.map(l=>normal(l.label)));
 const categories:PortableCategory[]=[];let duplicates=0,conflicts=0;
 for(const c of input.categories){
  const links:PortableLink[]=[];
  for(const l of c.links){
   const safe=httpsUrl(l.url);if(!safe)return null;
   if(urls.has(safe.url)){duplicates++;continue;}
   const key=normal(l.label);
   if(names.has(key)){conflicts++;continue;}
   urls.add(safe.url);names.add(key);links.push({...l,url:safe.url});
  }
  if(links.length)categories.push({...c,links});
 }
 const portable:Portable={version:1,categories},preview=previewMigration(directory,portable);
 if(!preview.ok)return null;
 return {portable,preview:{...preview,duplicates:preview.duplicates+duplicates,conflicts:preview.conflicts+conflicts}};
}
