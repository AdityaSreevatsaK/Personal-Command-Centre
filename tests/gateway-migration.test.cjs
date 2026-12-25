const {test}=require('node:test');const a=require('node:assert/strict');
const {portableSelection,previewMigration,prepareMissingDestinations,importMessage}=require('../.build/apps/web/src/modules/gateway/migration');
const category={id:'c',label:'Engineering',order:0,revision:1};
const link={id:'l',categoryId:'c',label:'Docs',url:'https://example.invalid/',order:0,revision:2};
const directory={categories:[category],links:[link]};
const portable=(links)=>({version:1,categories:[{label:'Engineering',order:0,links}]});
const item={label:'Docs',url:'https://example.invalid/',order:0};
test('export only explicit current revisions and no scoped IDs',()=>{a.equal(portableSelection(directory,new Set(['["l",1]'])),null);a.deepEqual(portableSelection(directory,new Set(['["l",2]'])),portable([item]));});
test('preview counts a duplicate and new link without mutation',()=>{const before=JSON.stringify(directory);a.deepEqual(previewMigration(directory,portable([item,{...item,label:'New',url:'https://other.invalid/'}])),{ok:true,categoriesToAdd:0,linksToAdd:1,duplicates:1,conflicts:0});a.equal(JSON.stringify(directory),before);});
test('new categories and repeated links deduplicate within one file',()=>{a.deepEqual(previewMigration({categories:[],links:[]},portable([item,item])),{ok:true,categoriesToAdd:1,linksToAdd:1,duplicates:1,conflicts:0});});
test('conflicting labels or URLs do not overwrite',()=>{a.deepEqual(previewMigration(directory,portable([{...item,label:'Other'},{...item,url:'https://other.invalid/'}])),{ok:true,categoriesToAdd:0,linksToAdd:0,duplicates:0,conflicts:2});});
test('unsafe destinations, extra fields and ambiguous incoming categories reject',()=>{for(const bad of [portable([{...item,url:'https://example.invalid/?token=bad'}]),portable([{...item,ownerId:'x'}]),portable([{...item,url:'http://example.invalid/'}]),{version:1,categories:[...portable([item]).categories,...portable([item]).categories]}])a.deepEqual(previewMigration(directory,bad),{ok:false});});

test('seed skips an existing canonical destination even after category and link renaming',()=>{
 const d={categories:[{...category,label:'Renamed group'}],links:[{...link,label:'Renamed link'}]};
 const before=JSON.stringify(d),result=prepareMissingDestinations(d,portable([item,{label:'New',url:'https://new.invalid/',order:1}]));
 a.deepEqual(result,{portable:portable([{label:'New',url:'https://new.invalid/',order:1}]),preview:{ok:true,categoriesToAdd:1,linksToAdd:1,duplicates:1,conflicts:0}});
 a.equal(JSON.stringify(d),before);
});
test('seed all present is an empty no-op, never creates a duplicate category',()=>{
 const result=prepareMissingDestinations(directory,{version:1,categories:[{label:'Different group',order:1,links:[{...item,label:'Renamed'}]}]});
 a.deepEqual(result,{portable:{version:1,categories:[]},preview:{ok:true,categoriesToAdd:0,linksToAdd:0,duplicates:1,conflicts:0}});
});
test('seed deduplicates incoming destinations across categories',()=>{
 const input={version:1,categories:[{label:'First',order:1,links:[item]},{label:'Second',order:2,links:[{...item,label:'Alias'}]}]};
 const result=prepareMissingDestinations({categories:[],links:[]},input);
 a.equal(result.portable.categories.length,1);a.deepEqual(result.preview,{ok:true,categoriesToAdd:1,linksToAdd:1,duplicates:1,conflicts:0});
});
test('seed refuses same name with a different URL even outside proposed group',()=>{
 const result=prepareMissingDestinations(directory,{version:1,categories:[{label:'Different',order:1,links:[{...item,url:'https://other.invalid/'}]}]});
 a.equal(result.preview.conflicts,1);a.equal(result.preview.linksToAdd,0);
});
test('seed validates the entire file before skipping anything',()=>{
 for(const bad of [portable([{...item,url:'https://example.invalid/?secret=x'}]),portable([{...item,ownerId:'x'}]),portable([{...item,url:'http://example.invalid/'}]),portable([{...item,url:'https://user@example.invalid/'}])])a.equal(prepareMissingDestinations(directory,bad),null);
});
test('seed canonical host case and implicit root slash cannot cause duplicate',()=>{
 const result=prepareMissingDestinations(directory,portable([{...item,url:'https://EXAMPLE.INVALID'}]));
 a.equal(result.preview.duplicates,1);a.equal(result.preview.linksToAdd,0);
});
test('the import message counts what was added, not duplicates',()=>{
 const said=(d,links)=>importMessage(previewMigration(d,portable(links))),more=[{...item,label:'New',url:'https://other.invalid/'},{...item,label:'Newer',url:'https://third.invalid/'}];
 a.equal(said(directory,[item,...more]),'2 links added.');a.equal(said({categories:[],links:[]},[item]),'1 link and 1 new category added.');a.equal(said({categories:[],links:[]},[]),'1 new category added.');
});
