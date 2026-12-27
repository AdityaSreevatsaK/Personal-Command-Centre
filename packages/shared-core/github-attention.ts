// Open GitHub work waiting on the owner: wire contract shared by the Worker and
// the page. Public data only.
export const GITHUB_PATH='/api/v1/github-attention';
export const GITHUB_LOGIN='AdityaSreevatsaK';
export const GITHUB_GROUP_IDS=['authored','review','assigned'] as const;
export type GitHubGroupId=typeof GITHUB_GROUP_IDS[number];
export const GITHUB_ITEM_LIMIT=30;
export const GITHUB_TITLE_LIMIT=200;
export type GitHubItem=Readonly<{repo:string;number:number;kind:'pr'|'issue';title:string;url:string;createdAt:string;draft:boolean}>;
export type GitHubFailure='rate_limited'|'unavailable';
// observedAt is null when a list has never been read, so an empty one is never
// mistaken for "nothing open". A failure with a time means an earlier answer.
export type GitHubGroup=Readonly<{id:GitHubGroupId;observedAt:string|null;failure:GitHubFailure|null;total:number;incomplete:boolean;items:readonly GitHubItem[]}>;
export type GitHubAttention=Readonly<{groups:readonly GitHubGroup[]}>;
const ITEM_URL=/^https:\/\/github\.com\/([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100})\/(pull|issues)\/([1-9][0-9]{0,9})$/;
// The only links accepted: one issue or pull request on github.com.
export function githubLink(url:unknown):Readonly<{repo:string;kind:'pr'|'issue';number:number;url:string}>|null{
 if(typeof url!=='string')return null;
 const match=ITEM_URL.exec(url);if(!match||/\/\.{1,2}$/.test(match[1]!))return null;
 return {repo:match[1]!,kind:match[2]==='pull'?'pr':'issue',number:Number(match[3]),url};
}
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,names:readonly string[]):x is Record<string,unknown>=>record(x)&&Object.keys(x).length===names.length&&names.every(k=>Object.hasOwn(x,k));
const instant=(x:unknown):x is string=>typeof x==='string'&&x.length>=20&&x.length<=24&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x));
function decodeItem(x:unknown):GitHubItem|null{
 if(!exact(x,['repo','number','kind','title','url','createdAt','draft']))return null;
 const link=githubLink(x.url);
 if(!link||x.repo!==link.repo||x.number!==link.number||x.kind!==link.kind||typeof x.title!=='string'||x.title.length<1||x.title.length>GITHUB_TITLE_LIMIT||!instant(x.createdAt)||typeof x.draft!=='boolean')return null;
 return {repo:link.repo,number:link.number,kind:link.kind,title:x.title,url:link.url,createdAt:x.createdAt,draft:x.draft};
}
function decodeGroup(x:unknown,id:GitHubGroupId):GitHubGroup|null{
 if(!exact(x,['id','observedAt','failure','total','incomplete','items'])||x.id!==id)return null;
 const {observedAt,failure,total,incomplete,items}=x;
 if(failure!==null&&failure!=='rate_limited'&&failure!=='unavailable')return null;
 if(typeof total!=='number'||!Number.isSafeInteger(total)||total<0||typeof incomplete!=='boolean'||!Array.isArray(items)||items.length>GITHUB_ITEM_LIMIT)return null;
 if(observedAt===null?failure===null||total!==0||items.length!==0:!instant(observedAt))return null;
 const rows:GitHubItem[]=[];
 for(const row of items){const item=decodeItem(row);if(!item)return null;rows.push(item);}
 return {id,observedAt:observedAt as string|null,failure,total,incomplete,items:rows};
}
export function decodeGitHubAttention(x:unknown):GitHubAttention|null{
 if(!exact(x,['groups'])||!Array.isArray(x.groups)||x.groups.length!==GITHUB_GROUP_IDS.length)return null;
 const groups:GitHubGroup[]=[];
 for(const [index,id] of GITHUB_GROUP_IDS.entries()){const group=decodeGroup(x.groups[index],id);if(!group)return null;groups.push(group);}
 return {groups};
}
// Whose repository an item is in. The owner's forks are the owner's repositories.
export const isOwnRepository=(repo:string):boolean=>repo.split('/')[0]!.toLowerCase()===GITHUB_LOGIN.toLowerCase();
// Only a complete list supports an exact count or "nothing open" for a part of it.
export const isCompleteList=(group:GitHubGroup):boolean=>group.observedAt!==null&&!group.incomplete&&group.total===group.items.length;
export type GitHubRepository=Readonly<{repo:string;items:readonly GitHubItem[]}>;
// Items by repository. Both levels keep the order GitHub gave: most recently updated first.
export function byRepository(items:readonly GitHubItem[]):readonly GitHubRepository[]{
 const found=new Map<string,GitHubItem[]>();
 for(const item of items){const rows=found.get(item.repo);if(rows)rows.push(item);else found.set(item.repo,[item]);}
 return [...found].map(([repo,rows])=>({repo,items:rows}));
}
