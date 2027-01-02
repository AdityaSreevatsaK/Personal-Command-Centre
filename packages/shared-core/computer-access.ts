import {ownerDisplayName} from './owner-presentation';
// The owner's list of other computers that may open the app. One decoder, so the Worker and
// the browser agree on the reply. Ids travel in bodies only, never in an address.
export const ACCESS_PATH='/api/v1/access',ACCESS_CREATE_PATH=ACCESS_PATH+'/create',ACCESS_CANCEL_PATH=ACCESS_PATH+'/cancel',ACCESS_DISMISS_PATH=ACCESS_PATH+'/dismiss';
export const isAccessPath=(path:string)=>path===ACCESS_PATH||path===ACCESS_CREATE_PATH||path===ACCESS_CANCEL_PATH||path===ACCESS_DISMISS_PATH;
export type ComputerEnd='owner'|'signed-out'|'copied'|'unused'|'expired';
export type Computer=Readonly<{id:string;name:string|null;state:'waiting'|'active'|'ended';reason:ComputerEnd|null;createdAtMs:number;lastUsedAtMs:number|null;expiresAtMs:number}>;
// `recent`: this sign-in is new enough to create a link.
export type AccessReply=Readonly<{available:false}>|Readonly<{available:true;recent:boolean;computers:readonly Computer[]}>;
export type AccessLink=Readonly<{link:string;expiresAtMs:number}>;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const instant=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
export const computerId=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const ends:readonly unknown[]=['owner','signed-out','copied','unused','expired'];
function computer(x:unknown):Computer|null{
 if(!object(x)||Object.keys(x).length!==7||!computerId(x.id)||(x.name!==null&&ownerDisplayName(x.name)===null)||(x.state!=='waiting'&&x.state!=='active'&&x.state!=='ended')||(x.state==='ended'?!ends.includes(x.reason):x.reason!==null)||!instant(x.createdAtMs)||(x.lastUsedAtMs!==null&&!instant(x.lastUsedAtMs))||!instant(x.expiresAtMs))return null;
 return Object.freeze({id:x.id,name:x.name as string|null,state:x.state,reason:x.reason as ComputerEnd|null,createdAtMs:x.createdAtMs,lastUsedAtMs:x.lastUsedAtMs as number|null,expiresAtMs:x.expiresAtMs});
}
export function decodeAccess(x:unknown):AccessReply|null{
 if(!object(x))return null;if(x.available===false)return Object.keys(x).length===1?{available:false}:null;
 if(x.available!==true||Object.keys(x).length!==3||typeof x.recent!=='boolean'||!Array.isArray(x.computers)||x.computers.length>50)return null;
 const computers:Computer[]=[];for(const entry of x.computers as unknown[]){const found=computer(entry);if(!found)return null;computers.push(found);}
 return Object.freeze({available:true,recent:x.recent,computers});
}
export function decodeAccessLink(x:unknown,origin:string):AccessLink|null{
 return object(x)&&Object.keys(x).length===2&&typeof x.link==='string'&&x.link.startsWith(origin+'/join?k=')&&/^[a-f0-9]{64}$/.test(x.link.slice(origin.length+8))&&instant(x.expiresAtMs)?Object.freeze({link:x.link,expiresAtMs:x.expiresAtMs}):null;
}
