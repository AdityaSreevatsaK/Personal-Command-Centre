import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const manifest=JSON.parse(readFileSync('package.json','utf8')),lock=JSON.parse(readFileSync('package-lock.json','utf8'));
assert.equal(lock.lockfileVersion,3);assert.ok(lock.packages&&lock.packages['']);
for(const field of ['dependencies','devDependencies']){assert.deepEqual(lock.packages[''][field],manifest[field]);for(const [name,version] of Object.entries(manifest[field]))assert.equal(lock.packages[`node_modules/${name}`]?.version,version,`direct pin mismatch: ${name}`)}
const overrides={'wrangler@4.173.1':{undici:'8.14.1'},'miniflare@5.20261208.1':{undici:'8.14.1',ws:'8.23.4'},'@cloudflare/workers-utils@0.64.0':{undici:'8.14.1'}};
assert.deepEqual(manifest.overrides,overrides,'unexpected override scope');
const reviewed={undici:'8.14.1',ws:'8.23.4'};
const consumers=new Set(), expected=new Set(Object.entries(overrides).flatMap(([id,pins])=>Object.keys(pins).map(name=>`${id} > ${name}`)));
function resolve(from,name){for(let parent=from;;){const target=parent?`${parent}/node_modules/${name}`:`node_modules/${name}`;if(lock.packages[target])return lock.packages[target];if(!parent)return undefined;const i=parent.lastIndexOf('/node_modules/');parent=i<0?'':parent.slice(0,i)}}
for(const [path,item] of Object.entries(lock.packages)){
  if(!path)continue;
  const name=path.split('node_modules/').at(-1);
  assert.match(name,/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/);
  assert.match(item.version,/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
  const tarball=`https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${item.version}.tgz`;
  assert.equal(item.resolved,tarball,`unexpected registry origin or package path: ${path}`);
  const match=/^sha512-([A-Za-z0-9+/]+={0,2})$/.exec(item.integrity??'');
  assert.ok(match&&!item.link&&Buffer.from(match[1],'base64').length===64&&Buffer.from(match[1],'base64').toString('base64')===match[1],`unexpected integrity or link: ${path}`);
  if(name==='vite')assert.equal(item.version,'8.4.2',`unexpected Vite copy: ${path}`);
  for(const [pinned,version] of Object.entries(reviewed)){
    if(name===pinned)assert.equal(item.version,version,`unexpected ${pinned} copy: ${path}`);
    if(Object.hasOwn(item.dependencies??{},pinned)){
      const id=`${name}@${item.version} > ${pinned}`;assert.ok(expected.has(id),`unreviewed ${pinned} consumer: ${path}`);
      assert.equal(resolve(path,pinned)?.version,version,`wrong ${pinned} edge: ${path}`);consumers.add(id);
    }
    for(const field of ['optionalDependencies','peerDependencies'])assert.ok(!Object.hasOwn(item[field]??{},pinned),`unreviewed ${pinned} ${field}: ${path}`);
  }
}
assert.deepEqual(consumers,expected,'missing reviewed override consumer');
console.log('Lock direct pins, registry/integrity shape and exact Undici and ws override edges validated; full graph and advisory review still required.');
