// Formatting in prompts, notes, tasks and goals: safe links, typed text never lost, ordinary
// text left alone, and no text that can stall the page. All data is synthetic.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {parseText,parseTitle,plainText,plainTitle}=require('../.build/packages/shared-core/formatted-text.js');
// A short spelling of the tree: every formatted part is in brackets with its name.
const say=nodes=>nodes.map(n=>n.type==='text'?n.text:n.type==='code'?'{code '+n.text+'}':n.type==='link'?'{link '+n.href+(n.site?' ('+n.site+')':'')+' '+say(n.children)+'}':'{'+n.type+' '+say(n.children)+'}').join('');
const line=text=>say(parseTitle(text));
const tree=blocks=>blocks.map(b=>b.type==='list'?{[b.ordered?'ol':'ul']:b.items.map(i=>[...(b.ordered?[i.number]:[]),...tree(i.children)])}:b.type==='quote'?{quote:tree(b.children)}:b.type==='table'?{table:[b.head,...b.rows].map(row=>row.map(say))}:b.type==='code'?{code:b.text,...(b.info?{info:b.info}:{})}:b.type==='rule'?'---':b.type==='heading'?'h'+b.level+' '+say(b.children):say(b.children));
const body=text=>tree(parseText(text));

test('only plain web and mail addresses become links, and each says where it leads',()=>{
 assert.equal(line('See [the plan](https://docs.example.com/a_b_(c)?q=1#x) now'),'See {link https://docs.example.com/a_b_(c)?q=1#x (docs.example.com) the plan} now');
 assert.equal(line('(https://example.com/a_b), www.example.com.'),'({link https://example.com/a_b https://example.com/a_b}), {link https://www.example.com/ www.example.com}.');
 assert.equal(line('**<https://example.com/x>** [mail](mailto:team@example.com)'),'{strong {link https://example.com/x https://example.com/x}} {link mailto:team@example.com (team@example.com) mail}');
 // Words that name another address do not hide the real one.
 assert.equal(line('[https://bank.example](https://other.example/)'),'{link https://other.example/ (other.example) https://bank.example}');
 assert.equal(line('![A chart](https://img.example/c.png) [![x](https://img.example/i)](https://a.example)'),'{link https://img.example/c.png (img.example) Image: A chart} {link https://a.example/ (a.example) Image: x}');
 // A look-alike (the first letter is Cyrillic) shows the site it really is, and mail goes only to who is shown.
 assert.equal(line('https://\u0430pple.com/login'),'{link https://xn--pple-43d.com/login (xn--pple-43d.com) https://\u0430pple.com/login}');
 assert.equal(line('[a](mailto:a@b.example?bcc=c@d.example)'),'{link mailto:a@b.example (a@b.example) a}');
 assert.equal(line('[a](https://a.example "Two words") b'),'{link https://a.example/ (a.example) a} "Two words" b');
 for(const text of ['[a](mailto:a@b.example%2Cc%40d.example)','[a](javascript:alert(1))','[a](JaVaScRiPt:alert(1))','[a](data:text/html,x)','[a](vbscript:x)','[a](file:///c:/x)','[a](/notes)','[a](//example.com)','[a](https:example.com)','[a](https:///example.com)','[a](https://user@example.com)','https://user:pass@example.com/','[a](https://example.com\\@other.example)','[a](java\u0000script:x)','<javascript:alert(1)>','ftp://example.com','https://api.example.com/{id}'])assert.equal(line(text),text,JSON.stringify(text));
});

test('typed tags and ordinary text keep their look',()=>{
 const tags='<context>\n<img src=x onerror=alert(1)>\n<script>alert(1)</script> &amp; <!-- kept -->\n</context>';assert.deepEqual(body(tags),[tags]);
 for(const text of ['snake_case_name','2*3*4 and 2 * 3 * 4','src/**/*.ts, **/node_modules/** and *.log *.tmp','C:\\work\\_old_\\*.txt','\\\\server\\share','__init__.py, __main__','f(*args, **kwargs)','use "*" or "**"','*/5 * * * *','Name: ____ Date: ____','a_b_ c~~d','[x] done [1]','#tag','don`t','> 5'])assert.equal(line(text),text);
 assert.deepEqual(body('2026. A year\n>50% of users\n-5 degrees\nIn\n2026. it ended'),[{ol:[[2026,'A year']]},'>50% of users\n-5 degrees\nIn\n2026. it ended']);
 assert.equal(line('**Bold *and italic*** `a*b*` ***both***, _x_ (**"q"**), \\*kept\\*'),'{strong Bold {em and italic}} {code a*b*} {em {strong both}}, {em x} ({strong "q"}), *kept*');
 assert.equal(line('~~old~~'),'~~old~~','a title is never struck out');
});

test('blocks nest, keep typed line breaks and numbers, and end where the text does',()=>{
 assert.deepEqual(body('# Title #\nOne\n  two\n\n- a\n  - b\n\n    more\n- [ ] c\n1. x\n1. y\n5) z\n***\n> q\n> - r\n```js\n**raw** <b>\n  in\n```\nend'),
  ['h1 Title','One\n  two',{ul:[['a',{ul:[['b','more']]}],['[ ] c']]},{ol:[[1,'x'],[2,'y'],[5,'z']]},'---',{quote:['q',{ul:[['r']]}]},{code:'**raw** <b>\n  in',info:'js'},'end']);
 assert.deepEqual(body('| a | b |\n|---|:-:|\n| 1 \\| 2 | **x** | extra |\nafter'),[{table:[['a','b'],['1 | 2','{strong x}','extra']]},'after']);
 assert.deepEqual(body('~~~\nopen'),[{code:'open'}]);
});

test('small places get the words without the marks',()=>{
 assert.equal(plainText('## Plan\n\n1. **Do** [this](https://example.com)\n2. `that`\n   - more\n\n> <tag>\n\n---'),'Plan\n1. Do this\n2. that\n  - more\n<tag>');
 assert.equal(plainTitle('**Call** the [desk](https://example.com/x)'),'Call the desk');assert.equal(plainTitle('*'),'*');
});

test('no text throws, and a fault would show the text as typed',()=>{
 // A backslash before two or more back quotes once blanked every page that held it.
 assert.equal(line('\\``'),'``');assert.deepEqual(body('Write \\```js'),['Write ```js']);
 // parseText and parseTitle are read directly, because the functions that show text would hide a fault.
 const parts=['*','**','_','__','~~','`','``','```','```js x','\\','[','![',']','](','(',')','](https://a.example/x)','](https://a.example "t")','https://b.example/y','www.c.example','<','>','mailto:q@e.example','|','|-|-|','\n','\n','\r\n','\t','  ','- ','1. ','# ','> ','---','a','word','\ud800','\u202e','é'];
 let seed=20261227;const next=below=>{seed=Math.imul(seed,1664525)+1013904223>>>0;return Math.floor(seed/2**32*below);};
 for(let i=0;i<20000;i++){const text=Array.from({length:1+next(14)},()=>parts[next(parts.length)]).join('');for(const read of [parseText,parseTitle])assert.doesNotThrow(()=>read(text),JSON.stringify(text));}
 const broken={};assert.equal(plainText(broken),broken);assert.equal(plainTitle(broken),broken);
});

test('a site named later in an address hides nothing, and a very long table row keeps every cell',()=>{
 assert.equal(line('https://\u0430pple.com/xn--pple-43d.com'),'{link https://xn--pple-43d.com/xn--pple-43d.com (xn--pple-43d.com) https://\u0430pple.com/xn--pple-43d.com}');
 const typed=Array.from({length:30},(_,i)=>'c'+i),[,row]=body('a|b\n|-|-|\n|'+typed.join('|')+'|')[0].table;
 assert.deepEqual(row,[...typed.slice(0,20),typed.slice(20).join('|')]);
});

test('a full 32 KB of awkward text is read quickly, with limited nesting',()=>{
 const size=32768,deep=nodes=>1+Math.max(0,...nodes.map(n=>deep([...(n.children??[]),...(n.items??[]).flatMap(i=>i.children)])));
 for(const part of ['*','_a ','*_','**a*_b ','*a _b ','[','![','[](','](','[a](','[a](https://a.example/','`','`a``b```','<','<http://','http://@','www.','a|','|-','> ','>','- ','- a\n','1. - ','  - a\n ','# ','```\n',' ','\t','\n','\\','(','~~','~~a~~','| |\n|-|\n','* * a']){
  for(const text of [part.repeat(size/part.length|0),part.repeat(size/2/part.length|0)+'a'+[...part].reverse().join('').repeat(size/2/part.length|0)]){
   // A busy computer can hold up one try, but not three.
   let read,took=Infinity;for(let tries=0;took>=1500&&tries<3;tries++){const from=performance.now();read=parseText(text);plainText(text);took=performance.now()-from;}
   assert.ok(took<1500,JSON.stringify(part)+' took '+Math.round(took)+' ms');assert.ok(deep(read)<40,JSON.stringify(part)+' nests '+deep(read));
  }
 }
});
