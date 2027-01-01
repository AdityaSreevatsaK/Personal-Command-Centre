// How tall the workout card last was, so that its place can be kept while it is read and the
// records below it do not move. Heights only, by profile id, used only at the same window width.
const KEY='pcc.wellness.card.v1';
function all():Record<string,string>{try{const kept:unknown=JSON.parse(localStorage.getItem(KEY)??'{}');return kept&&typeof kept==='object'&&!Array.isArray(kept)?kept as Record<string,string>:{};}catch{return {};}}
export function keptSpace(profileId:string):number|null{
 const [width,height]=String(all()[profileId]??'').split('x').map(Number);
 return width===innerWidth&&height&&height>0&&height<2000?height:null;
}
// The button to set up workouts stands beside the profile switch and takes no height. Without room
// there it gets a line of its own, and the records move down by that line.
export function lineHeight(button:HTMLElement):number|null{
 const corner=button.parentElement,page=button.closest('.wellness');if(!corner?.parentElement||!page)return null;
 const others=[...corner.parentElement.children].filter(x=>x!==corner).map(x=>x.getBoundingClientRect().bottom);
 const height=Math.round(corner.getBoundingClientRect().bottom-Math.max(...others)-parseFloat(getComputedStyle(page).rowGap));
 return height>0?height:null;
}
// Null means that nothing is shown for this profile, so no place is kept next time.
export function keepSpace(profileId:string,height:number|null):void{
 const kept=all(),next=height===null?undefined:innerWidth+'x'+height;if(kept[profileId]===next)return;
 const {[profileId]:_,...others}=kept;
 try{localStorage.setItem(KEY,JSON.stringify(next===undefined?others:{...others,[profileId]:next}));}catch{/* layout only */}
}
