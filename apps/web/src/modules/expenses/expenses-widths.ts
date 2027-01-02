import type {Cell} from './expenses-model';
// How wide each column of the table is, in pixels, from what the month holds. Only saved rows count, so nothing moves
// while a row is typed. They move once when editing begins, and back when it ends.
type Range=readonly [least:number,most:number];
// These take what they need. On a narrow screen they give some of it back, down to the first number, except the amount.
const FIT:Readonly<Partial<Record<Cell,Range>>>={date:[64,136],amount:[86,140],quantity:[68,120],category:[97,176],type:[56,80],method:[76,150],payer:[62,150]};
const WORDS=['what','place','note'] as const,LEAST=58,WORD=124,MOST=420,GAP=18,ROOMY=270;
// The fields of a row that is edited need more than the text that they hold. Only the
// date insists on it where there is little room.
const EDIT:Readonly<Partial<Record<Cell,number>>>={date:116,quantity:68,category:122,type:76,method:88,payer:70};
// Room for Delete.
export const TOOL=66;
// needs: what the widest text of a column takes. word: the same for its longest word, which is broken only when it has to be. What, Where and Note share what is left by what they hold.
export function columnWidths(total:number,cells:readonly Cell[],needs:(cell:Cell)=>number,word:(cell:Cell)=>number,editing=false):Readonly<Record<string,number>>{
 const width:Record<string,number>={},fixed=cells.flatMap(cell=>{const range=FIT[cell];const field=editing?EDIT[cell]??0:0;return range?[[cell,cell==='date'?Math.max(range[0],field):range[0],Math.round(Math.max(range[0],field,Math.min(range[1],needs(cell)+GAP)))] as const]:[];});
 const sum=(list:readonly number[])=>list.reduce((a,b)=>a+b,0),wants=WORDS.map(cell=>Math.min(MOST,Math.max(LEAST,needs(cell)+GAP))),leasts=WORDS.map(cell=>Math.min(WORD,Math.max(LEAST,word(cell)+GAP))),all=sum(wants);
 const taken=fixed.reduce((n,[,,want])=>n+want,0),give=fixed.reduce((n,[cell,least,want])=>n+(cell==='amount'?0:want-least),0),short=Math.max(0,Math.min(Math.max(ROOMY,sum(leasts)),all)-(total-TOOL-taken)),part=give?Math.min(1,short/give):0;
 let left=total-TOOL;for(const [cell,least,want] of fixed)left-=width[cell]=Math.floor(cell==='amount'?want:want-(want-least)*part);
 const tight=Math.min(1,left/sum(leasts)),over=wants.map((want,i)=>want-leasts[i]!),most=sum(over),spare=Math.max(0,left-sum(leasts));
 WORDS.forEach((cell,i)=>{width[cell]=Math.floor(all<=left?wants[i]!*left/all:leasts[i]!*tight+(most?spare*over[i]!/most:0));});
 return width;
}
let pen:CanvasRenderingContext2D|null=null;
// The width of a text as the browser draws it.
export function ruler(font:string):(text:string)=>number{
 pen??=document.createElement('canvas').getContext('2d');const ink=pen;if(!ink)return text=>text.length*7.5;
 const seen=new Map<string,number>();return text=>{let width=seen.get(text);if(width===undefined){ink.font=font;width=ink.measureText(text).width;seen.set(text,width);}return width;};
}
