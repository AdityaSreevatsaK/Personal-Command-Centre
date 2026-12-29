import {test} from 'node:test';import a from 'node:assert/strict';
import fs from 'node:fs';
import {eligibleRun,exactPromotion,selectArtifact,migrationFingerprint,completeArtifactList,repositories} from '../scripts/pcc-pages-production.mjs';
const repo='AdityaSreevatsaK/Personal-Command-Centre',branch='release-pilot-verified',source='a'.repeat(64),control='b'.repeat(64),parent='c'.repeat(64),reviewed='d'.repeat(64),tree='e'.repeat(64),lock='f'.repeat(64),db='12345678-1234-1234-1234-123456789abc';
const run={id:10,repository:{full_name:repo},head_repository:{full_name:repo},head_sha:source,head_branch:branch,event:'push',path:'.github/workflows/pcc-verify-release.yml',status:'completed',conclusion:'success'};
const p={target:'pages',version:2,source:reviewed,releaseParent:parent,tree,lock,releasePR:7};
const master={protected:true,commit:{sha:control}},release={protected:true,commit:{sha:source}},commit={sha:source,tree:{sha:tree},parents:[{sha:parent},{sha:reviewed}]},pr={number:7,merged:true,merge_commit_sha:source,head:{sha:reviewed,repo:{full_name:repo}},base:{ref:branch,repo:{full_name:repo}}};
const art={id:11,name:'pcc-reviewed-pages-package',expired:false,size_in_bytes:1234,digest:'sha256:'+lock,workflow_run:{id:10,head_sha:source,head_branch:branch}};
test('production gate requires actual protected exact promotion and matching successful push',()=>{a.ok(exactPromotion(p,master,release,commit,pr,control));a.equal(exactPromotion(p,{...master,protected:false},release,commit,pr,control),false);a.equal(exactPromotion({...p,target:'worker'},master,release,commit,pr,control),false);a.equal(exactPromotion(p,master,release,{...commit,parents:[{sha:reviewed},{sha:parent}]},pr,control),false);a.equal(exactPromotion(p,master,release,commit,{...pr,merged:false},control),false);a.ok(eligibleRun(run,source,run.path));for(const bad of [{event:'pull_request'},{conclusion:'failure'},{head_repository:{full_name:'fork/repo'}},{head_sha:parent},{path:'.github/workflows/other.yml'}])a.equal(eligibleRun({...run,...bad},source,run.path),false);});
test('only the present and the planned repository name are accepted, never another or a mix',()=>{
 const [present,planned]=repositories,other='AdityaSreevatsaK/Taiyou-Home-2';a.deepEqual(repositories,[repo,'AdityaSreevatsaK/Taiyou-Home']);
 const accepted=(base,head)=>[eligibleRun({...run,repository:{full_name:base},head_repository:{full_name:head}},source,run.path),exactPromotion(p,master,release,commit,{...pr,head:{...pr.head,repo:{full_name:head}},base:{...pr.base,repo:{full_name:base}}},control)];
 for(const name of [present,planned])a.deepEqual(accepted(name,name),[true,true]);
 for(const [base,head] of [[other,other],['fork/Taiyou-Home','fork/Taiyou-Home'],[planned,other],[present,planned],[undefined,undefined]])a.deepEqual(accepted(base,head),[false,false]);
});
// A workflow that misses a name is skipped without an error, so keep every copy equal.
test('each workflow condition lists exactly the accepted repository names',()=>{
 const condition=repositories.map(name=>"github.repository == '"+name+"'").join(' || ');
 for(const [file,jobs] of [['pcc-auto-deploy',3],['pcc-pages-production',1],['pcc-public-news-schedule',1],['pcc-encrypted-backup',1],['pcc-verify-release',1]]){
  const text=fs.readFileSync(new URL('../.github/workflows/'+file+'.yml',import.meta.url),'utf8');
  a.equal(text.split(condition).length-1,jobs,file);a.equal(text.match(/github\.repository ==/g).length,jobs*repositories.length,file);
 }
});
test('immutable artefact must belong to exact Verify run and be unique and unexpired',()=>{a.equal(selectArtifact([art],run,source),art);for(const x of [[art,art],[{...art,expired:true}],[{...art,digest:'missing'}],[{...art,workflow_run:{...art.workflow_run,head_sha:parent}}],[]])a.equal(selectArtifact(x,run,source),null);});
test('migration fingerprint is exact and ordered, fails on gaps and changes',()=>{const entries=[{name:'0001_auth.sql',sha256:lock},{name:'0002_scope_preferences.sql',sha256:tree}];a.equal(migrationFingerprint(entries),migrationFingerprint([...entries].reverse()));a.notEqual(migrationFingerprint(entries),migrationFingerprint([{...entries[0],sha256:source},entries[1]]));a.throws(()=>migrationFingerprint([entries[0],{...entries[1],name:'0003_gap.sql'}]));});

test('artifact inventory must prove completeness before exact unique selection',()=>{a.deepEqual(completeArtifactList({total_count:1,artifacts:[art]}),[art]);a.equal(completeArtifactList({total_count:2,artifacts:[art]}),null);a.equal(completeArtifactList({total_count:101,artifacts:[art]}),null);});

// The downloader must accept everything the packager can produce, otherwise a
// package passes Verify and then fails only at deployment.
test('deployment download bounds cover the largest package the packager accepts',()=>{
 const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
 const packager=read('../scripts/pcc-pages-package.mjs'),workflow=read('../.github/workflows/pcc-pages-production.yml');
 const [,files]=packager.match(/files\.length>(\d+)\|\|/),[,siteMiB]=packager.match(/>(\d+)\*1024\*1024\|\|!\['_worker\.js'/),[,manifestBytes]=packager.match(/s\.size>(\d+)\)fail\(\)/);
 const [,entries,zipMiB]=workflow.match(/len\(entries\) <= (\d+) and sum\(x\.file_size for x in entries\) <= (\d+)\*1024\*1024/);
 a.ok(Number(entries)>=Number(files)+1);
 a.ok(Number(zipMiB)*1024*1024>=Number(siteMiB)*1024*1024+Number(manifestBytes));
});
