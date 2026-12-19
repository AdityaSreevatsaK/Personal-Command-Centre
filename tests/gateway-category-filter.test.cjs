const {test}=require('node:test');const a=require('node:assert/strict');
const {filterShortcutCategory,shortcutView,changeShortcuts,emptyShortcuts}=require('../.build/apps/web/src/modules/gateway/shortcuts');
const categories=[{id:'media',label:'Entertainment'},{id:'eng',label:'Engineering'},{id:'empty',label:'Empty'}];
const d={categories,links:[{id:'r',categoryId:'eng',revision:1},{id:'n',categoryId:'media',revision:1},{id:'a',categoryId:'eng',revision:2}]};
test('category selector composes with authorised search, pin and recent views without broadening',()=>{
 a.equal(filterShortcutCategory(d,''),d);
 a.deepEqual(filterShortcutCategory(d,'eng').links,[d.links[0],d.links[2]]);
 a.deepEqual(filterShortcutCategory(d,'media').links,[d.links[1]]);
 a.deepEqual(filterShortcutCategory(d,'empty'),{categories:[categories[2]],links:[]});
 a.deepEqual(filterShortcutCategory(d,'retired'),{categories:[],links:[]});
 const search={categories:[categories[1]],links:[d.links[2]]};
 a.deepEqual(filterShortcutCategory(search,'eng').links,[d.links[2]]);
 a.deepEqual(filterShortcutCategory(search,'media'),{categories:[],links:[]});
 let s=emptyShortcuts();for(const l of d.links){s=changeShortcuts(d,s,{type:'toggle-favourite',link:l});s=changeShortcuts(d,s,{type:'launch',link:l});}
 a.deepEqual(filterShortcutCategory(shortcutView(d,s,'favourites'),'media').links,[d.links[1]]);
 a.deepEqual(filterShortcutCategory(shortcutView(d,s,'recent'),'eng').links,[d.links[2],d.links[0]]);
 a.deepEqual(filterShortcutCategory(shortcutView(search,s,'recent'),'eng').links,[d.links[2]]);
});
