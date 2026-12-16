const test=require('node:test'),a=require('node:assert/strict');
const {quickCaptureCommand}=require('../.build/apps/web/src/modules/productivity/quick-capture');
test('quick capture emits the existing create DTO with explicit safe defaults',()=>{a.deepEqual(quickCaptureCommand('  Synthetic task  '),{title:'Synthetic task',due:null,priority:'normal',category:null});a.equal(quickCaptureCommand('x'.repeat(200)).title.length,200);});
test('invalid input is rejected before a guarded mutation can be requested',()=>{for(const x of ['', '   ',null,42,'x'.repeat(201),'a\nb','\x7f'])a.equal(quickCaptureCommand(x),null);});
