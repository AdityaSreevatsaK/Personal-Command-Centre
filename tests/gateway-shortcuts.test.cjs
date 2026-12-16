const {test}=require('node:test');const a=require('node:assert/strict');
const {emptyShortcuts,changeShortcuts,pruneShortcuts,isFavourite,shortcutView,RECENT_LIMIT}=require('../.build/apps/web/src/modules/gateway/shortcuts');
const categories=[{id:'media',label:'Entertainment'},{id:'eng',label:'Engineering'},{id:'other',label:'Other'}];
const link=(id,categoryId,revision=1)=>({id,categoryId,revision,label:id,url:'https://example.invalid/'+id});
const novel=link('novel','media'),repo=link('repo','eng'),shop=link('shop','other');
const directory={categories,links:[novel,repo,shop]};
const act=(d,s,type,l)=>changeShortcuts(d,s,{type,link:l});
test('pin, unpin, recent launch order, and clearing recent are independent working actions',()=>{
 let s=emptyShortcuts();s=act(directory,s,'toggle-favourite',repo);s=act(directory,s,'toggle-favourite',novel);
 a.deepEqual(shortcutView(directory,s,'favourites').links.map(x=>x.id),['novel','repo']);
 s=act(directory,s,'launch',repo);s=act(directory,s,'launch',novel);s=act(directory,s,'launch',repo);
 a.deepEqual(shortcutView(directory,s,'recent').links.map(x=>x.id),['repo','novel']);
 s=act(directory,s,'toggle-favourite',repo);a.equal(isFavourite(directory,s,repo),false);
 s=changeShortcuts(directory,s,{type:'clear-recent'});a.equal(s.recent.length,0);a.equal(s.favourites.length,1);a.ok(Object.isFrozen(s.favourites));
});
test('link-first entertainment and engineering use current named categories, not external guesses',()=>{
 const s=emptyShortcuts();a.deepEqual(shortcutView(directory,s,'entertainment').links,[novel]);a.deepEqual(shortcutView(directory,s,'engineering').links,[repo]);
 const searchResult={categories:[categories[1]],links:[repo]};a.deepEqual(shortcutView(searchResult,s,'entertainment').links,[]);
 const renamed={...directory,categories:categories.map(c=>c.id==='eng'?{...c,label:'Work'}:c)};a.deepEqual(shortcutView(renamed,s,'engineering').links,[]);
});
test('deleted, edited or foreign references cannot enter or reappear in shortcuts',()=>{
 let s=act(directory,emptyShortcuts(),'toggle-favourite',novel);s=act(directory,s,'launch',repo);
 s=act(directory,s,'launch',link('foreign','other'));a.equal(s.recent.length,1);
 const changed={categories,links:[{...novel,revision:2},shop]};a.deepEqual(shortcutView(changed,s,'favourites').links,[]);a.deepEqual(shortcutView(changed,s,'recent').links,[]);
 s=pruneShortcuts(changed,s);a.deepEqual(s,emptyShortcuts());a.deepEqual(shortcutView(directory,s,'recent').links,[]);
 a.deepEqual(act(changed,s,'toggle-favourite',novel),s);a.deepEqual(emptyShortcuts(),s);
});
test('recents are deduplicated and bounded, and search results never resurrect filtered rows',()=>{
 const d={categories,links:Array.from({length:25},(_,i)=>link('item'+i,'eng'))};let s=emptyShortcuts();for(const l of d.links)s=act(d,s,'launch',l);
 a.equal(s.recent.length,RECENT_LIMIT);a.equal(s.recent[0].id,'item24');a.equal(s.recent.at(-1).id,'item5');
 s=act(d,s,'launch',d.links[5]);a.equal(s.recent[0].id,'item5');a.equal(new Set(s.recent.map(x=>x.id)).size,RECENT_LIMIT);
 const filtered={categories:[categories[1]],links:[d.links[10],d.links[24]]};a.deepEqual(shortcutView(filtered,s,'recent').links.map(x=>x.id),['item24','item10']);
});
