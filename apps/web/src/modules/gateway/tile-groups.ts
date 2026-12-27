// Packs the panels of the Applications page into rows that fill the page. Nothing is measured: one plan is
// made for each width step, and the container queries in gateway.css pick the one that applies.
// Every length is in rem, so larger text also gets a plan that suits it.
export type Group=Readonly<{label:string;count:number}>;
/** Where one panel stands: its first column and width on the page grid, and its tiles across and down. */
export type Place=Readonly<{start:number;span:number;columns:number;rows:number}>;
/** The narrowest page of each step. Keep equal to the container queries in gateway.css. */
export const STEPS=[0,10,13,17,20,26,34,42,49,56,64,72,80,90,98] as const;
/** Columns of the page grid. They are coarse, so panels in different rows often share an edge. */
export const PAGE_COLUMNS=24;
// Tile widths, and the room a heading needs besides its name. Editing adds buttons to both.
type Sizes=Readonly<{least:number;ideal:number;most:number;heading:number}>;
const LAUNCH:Sizes={least:5,ideal:8,most:15,heading:0},MANAGE:Sizes={least:7.7,ideal:9.5,most:20,heading:24};
// The first step has no lower end, so it is planned for the narrowest page in use. From WIDE on, gaps are larger.
const NARROWEST=8,WIDE=34;
type Row=Readonly<{cost:number;full:boolean;places:readonly Place[]}>;
const total=(list:readonly number[])=>list.reduce((sum,n)=>sum+n,0);
const headingWidth=(g:Group,s:Sizes)=>Math.max(g.label.length*.68+2.7,s.heading);
// Tiles share one width across the row, but no panel is narrower than its heading.
function shareRoom(columns:readonly number[],headings:readonly number[],room:number){
 const held=new Set<number>();
 for(;;){
  const free=total(columns.filter((_,i)=>!held.has(i))),tile=free?(room-total(headings.filter((_,i)=>held.has(i))))/free:room/total(columns);
  const tight=columns.flatMap((c,i)=>!held.has(i)&&c*tile<headings[i]!?[i]:[]);
  if(!tight.length)return {tile,held:columns.map((_,i)=>held.has(i)),widths:columns.map((c,i)=>held.has(i)?headings[i]!+(free?0:(room-total(headings))/columns.length):c*tile)};
  for(const i of tight)held.add(i);
 }
}
// Whole grid columns that add up to the page. The spare ones go to headings that would wrap, then to the panels squeezed most.
function fill(widths:readonly number[],tight:readonly boolean[]=[]):number[]{
 const shares=widths.map(w=>w/total(widths)*PAGE_COLUMNS),spans=shares.map(Math.floor);
 const order=shares.map((share,i)=>({i,rest:(share-spans[i]!)/share+(tight[i]&&share>spans[i]!?1:0)})).sort((a,b)=>b.rest-a.rest);
 for(const {i} of order.slice(0,PAGE_COLUMNS-total(spans)))spans[i]!++;
 return spans;
}
const stand=(spans:readonly number[],columns:readonly number[],rows:number):Place[]=>spans.map((span,i)=>({start:1+total(spans.slice(0,i)),span,columns:columns[i]!,rows}));
// One row of panels, all with the same number of tile rows so that they end level. Null when they do not fit.
function packRow(groups:readonly Group[],rows:number,page:number,s:Sizes):Row|null{
 const counts=groups.map(g=>Math.max(1,g.count)),columns=counts.map(n=>Math.ceil(n/rows));
 if(counts.some((n,i)=>Math.ceil(n/columns[i]!)!==rows))return null;
 const wide=page>=WIDE,gap=wide?1.25:.9,edge=gap+(wide?1.95:1.55),alone=groups.length===1;
 const room=page+gap-edge*groups.length,headings=groups.map(g=>headingWidth(g,s));
 if(!alone&&total(headings)>room)return null;
 const {tile,widths,held}=shareRoom(columns,alone?[0]:headings,room);
 if(tile<s.least&&!(alone&&columns[0]===1))return null;
 // Too few links for the row: they keep a normal size, and the row ends early.
 const full=!wide||tile<=s.most;
 const spans=full?fill(widths.map(w=>w+edge),held):columns.map((c,i)=>Math.min(PAGE_COLUMNS,Math.ceil((Math.max(c*s.ideal,headings[i]!)+edge)/(page+gap)*PAGE_COLUMNS)));
 // A last row of tiles with gaps, a single tile on it and one long column all look unplanned.
 const uneven=rows*.1+total(counts.map((n,i)=>{const c=columns[i]!,last=n-c*(rows-1);return (c-last)/c*.5+(rows>1&&last===1?1:0)+(rows>2&&c===1?.6:0);}));
 if(total(spans)>PAGE_COLUMNS)return null;
 return {cost:uneven+(full?0:1)+Math.log(tile/s.ideal)**2,full,places:stand(spans,columns,rows)};
}
/** The calmest rows for one page width. The panels keep the order they are given in. */
export function packGroups(groups:readonly Group[],width:number,managing=false):readonly Place[]{
 const s=managing?MANAGE:LAUNCH,page=Math.max(NARROWEST,width),best:{cost:number;rows:readonly Row[]}[]=[{cost:0,rows:[]}];
 for(let end=1;end<=groups.length;end++){
  let choice={cost:Infinity,rows:[] as readonly Row[]};
  for(let from=end-1;from>=0;from--){
   const members=groups.slice(from,end),before=best[from]!;
   if(members.length>1&&total(members.map(g=>headingWidth(g,s)))>page)break;
   for(let rows=Math.max(1,Math.min(...members.map(g=>g.count)));rows>0;rows--){
    const row=packRow(members,rows,page,s);
    if(row&&before.cost+row.cost<choice.cost)choice={cost:before.cost+row.cost,rows:[...before.rows,row]};
   }
  }
  best.push(choice);
 }
 const {rows}=best[groups.length]!,places=rows.flatMap(row=>row.places);
 // On a page with full rows a short one would leave a hole, so it is filled too.
 if(rows.some(row=>row.full))return rows.flatMap(row=>row.full?row.places:stand(fill(row.places.map(p=>p.span)),row.places.map(p=>p.columns),row.places[0]!.rows));
 // A few search results stay compact. When they need several rows, panels of one width keep them tidy.
 const across=Math.floor(PAGE_COLUMNS/Math.max(1,...places.map(p=>p.span))),span=PAGE_COLUMNS/across;
 return rows.length<2||across<2||!Number.isInteger(span)||places.some(p=>p.rows>1)?places:places.map((p,i)=>({...p,start:1+i%across*span,span}));
}
/** The plans for every step as custom properties, one set for each panel. */
export function groupStyles(groups:readonly Group[],managing=false):readonly Readonly<Record<string,string|number>>[]{
 const plans=STEPS.map(step=>packGroups(groups,step,managing));
 return groups.map((group,i)=>Object.fromEntries([['--gw-tiles',Math.max(1,group.count)],...plans.flatMap((plan,n)=>{const p=plan[i]!;return [['--gw-at'+n,p.start+'/span '+p.span],['--gw-across'+n,p.columns],['--gw-down'+n,p.rows]];})]));
}
/** A tile's place in its list, from which the styles find its column at every step. */
export const tileStyle=(index:number):Readonly<Record<string,number>>=>({'--gw-i':index});
