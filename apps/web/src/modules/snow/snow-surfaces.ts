// Which edges may carry snow. Surfaces are found by the class endings and page structure every
// module already shares, and by whether they really have a painted edge, so new pages need nothing extra.
export type SurfaceKind='header'|'card'|'button';
const HEADER='.ws-toolbar';
const CARDS='.home-greeting,.home-destinations,.home-festivals,:is([class$="-panel"],[class*="-panel "],[class$="-card"],[class*="-card "]),.ws-main>section>section,.ws-main>section>div>section';
const BUTTONS='button,a.ws-view,a.ws-back,a.home-app';
const SURFACES=HEADER+',.ws-main :is('+CARDS+'),:is(.ws-main,.ws-controls) :is('+BUTTONS+')';
// Never in dialogs, tables or grouped controls, nor on anything destructive, unavailable or in error.
const BARRED='dialog,[role=dialog],table,fieldset,[role=alert],[role=grid],[role=listbox],[role=menu],[role=group],[role=tablist],[role=radiogroup],[class*=calendar],[class*=danger],[class*=error],[aria-invalid=true],[aria-pressed],[aria-selected],:disabled,[aria-disabled=true]';
// Ordinary button classes are shared, so these are told apart by what they say.
const SERIOUS=/^\s*(?:delete|remove|discard|erase|clear|reset|revoke|sign out|stop|undo|try again|retry)\b/i;
const CONTROL='a,button,input,select,textarea,label,summary,[role=alert],[role=status]';
// What a resting ball may not hide even where it holds no text. Other links are whole cards or plain words, and words are found by themselves.
const COVERED='svg,img,button,input,select,textarea,summary,[role=slider],a:is(.ws-view,.ws-back,.ws-icon-button,.home-next)';
export const surfacesIn=(root:HTMLElement)=>root.querySelectorAll<HTMLElement>(SURFACES);
export function surfaceKind(element:HTMLElement):SurfaceKind|null{
 if(element.matches(HEADER))return 'header';
 if(element.closest(BARRED))return null;
 if(!element.matches(BUTTONS))return element.offsetWidth>=150&&element.offsetHeight>=56?'card':null;
 if(element.offsetWidth<40||element.offsetHeight<30||SERIOUS.test(element.getAttribute('aria-label')??element.textContent??''))return null;
 return 'button';
}
const painted=(colour:string)=>colour!=='transparent'&&!/^rgba\(.*,\s*0\)$|\/\s*0%?\)$/.test(colour);
// Snow needs an edge that can be seen, and one that only moves when the whole page scrolls.
export function hasSteadyEdge(element:HTMLElement,root:HTMLElement,kind:SurfaceKind){
 const own=getComputedStyle(element),side=kind==='header'?own.borderBottomWidth:own.borderTopWidth,colour=kind==='header'?own.borderBottomColor:own.borderTopColor;
 if(!(parseFloat(side)>0&&painted(colour))&&(kind==='header'||!painted(own.backgroundColor)&&own.backgroundImage==='none'))return false;
 for(let at:HTMLElement|null=element;at&&at!==root;at=at.parentElement){
  const style=at===element?own:getComputedStyle(at);
  if(style.position==='fixed'||style.position==='sticky'||at!==element&&(style.overflowX!=='visible'||style.overflowY!=='visible'))return false;
 }
 return true;
}
// Whether a point just above an edge is bare: no text, picture or control that snow would cover.
// Settings, the phone bar and messages float over the page, so they are looked through.
// "unknown" means the point is off the screen, or an open dialog has put the page out of reach.
export function pointAbove(host:HTMLElement,x:number,y:number,edge:number):'bare'|'taken'|'unknown'{
 // A link stretched over its card answers for the whole card, so what lies beneath it is looked at instead.
 const found=document.elementsFromPoint(x,y).find(element=>{if(!element.closest('.ws-body')||element.closest('dialog'))return false;const box=element.getBoundingClientRect();return x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom;});
 if(!found)return 'unknown';
 if(found!==host&&!found.contains(host)){
  // A neighbour may be touched only when the surface already lies over it, as the tiles do over the banner.
  if(found.closest(CONTROL)||found.getBoundingClientRect().bottom<=edge+2||/^(?:img|svg|canvas|video|picture)$/i.test(found.tagName))return 'taken';
 }
 for(const child of found.childNodes)if(child.nodeType===Node.TEXT_NODE&&child.nodeValue?.trim())return 'taken';
 return 'bare';
}
// Whether a ball at rest would hide a line of text, an icon or a control. The banner's picture may lie behind it.
// Whatever lies wholly outside the ball is skipped with everything in it, so a long page costs no more.
export function hidesContent(root:HTMLElement,host:HTMLElement,x:number,y:number,radius:number):boolean{
 const under=(box:DOMRect)=>box.width>2&&box.height>2&&Math.hypot(x-Math.max(box.left,Math.min(x,box.right)),y-Math.max(box.top,Math.min(y,box.bottom)))<radius-2;
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,node=>node instanceof Element&&(node.matches('dialog,.sky-scene')||!under(node.getBoundingClientRect()))?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT),range=document.createRange();
 for(let node=walker.nextNode();node;node=walker.nextNode()){
  if(node instanceof Element){if(node!==host&&node.matches(COVERED))return true;}
  else if(node.nodeValue?.trim()){range.selectNodeContents(node);for(const line of range.getClientRects())if(under(line))return true;}
 }
 return false;
}
