// Credential-free Novel-style release admission. No deployment, secret or authority
// renewal. Approved policy is supplied by trusted release control, not a workflow
// event or a pull request. All GitHub evidence must be read from the actual API.
const hex=s=>typeof s==='string'&&/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s);
const repo='AdityaSreevatsaK/Personal-Command-Centre';
const branch=s=>typeof s==='string'&&(s==='master'||/^release-pilot-[a-z0-9-]{1,80}$/.test(s));
const validRun=(r,p,path)=>r&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&r.event==='push'&&r.head_branch===p.validationBranch&&r.head_sha===p.validationSha&&r.status==='completed'&&r.conclusion==='success'&&r.path===path&&Number.isSafeInteger(r.id)&&r.id>0;
const relative=s=>typeof s==='string'&&/^[A-Za-z0-9_.\/-]{1,200}$/.test(s)&&!s.startsWith('/')&&!s.split('/').some(x=>!x||x==='.'||x==='..');
// Exact source/validation trees and lock digest are independently approved,
// never selected from a downloaded artifact or merely from a successful job.
export function verifyRelease(p,e){
 try{
  if(!p||p.repository!==repo||!branch(p.branch)||!(p.validationBranch===p.branch||typeof p.validationBranch==='string'&&/^validation-[a-z0-9-]{1,100}$/.test(p.validationBranch))||!hex(p.sourceSha)||!hex(p.validationSha)||!hex(p.sourceTree)||!hex(p.validationTree)||typeof p.lockSha256!=='string'||!/^[0-9a-f]{64}$/.test(p.lockSha256)||!relative(p.verifyPath)||!relative(p.codeqlPath)||p.verifyPath===p.codeqlPath||!Array.isArray(p.allowedDelta)||p.allowedDelta.length>8||p.allowedDelta.some(x=>!relative(x)||!(x.startsWith('tests/')||x.startsWith('.github/workflows/')))||new Set(p.allowedDelta).size!==p.allowedDelta.length)return null;
  if(!e||e.repository!==repo||e.currentRef!==p.sourceSha||e.currentValidationRef!==p.validationSha||e.source?.sha!==p.sourceSha||e.source?.tree?.sha!==p.sourceTree||e.validation?.sha!==p.validationSha||e.validation?.tree?.sha!==p.validationTree||e.lockSha256!==p.lockSha256)return null;
  if(!validRun(e.verifyRun,p,p.verifyPath)||!validRun(e.codeqlRun,p,p.codeqlPath))return null;
  if(!Array.isArray(e.delta)||e.delta.length!==p.allowedDelta.length||e.delta.some(x=>!relative(x))||JSON.stringify([...e.delta].sort())!==JSON.stringify([...p.allowedDelta].sort()))return null;
  if(p.sourceSha===p.validationSha?(p.sourceTree!==p.validationTree||e.delta.length!==0):p.branch===p.validationBranch||e.sourceAncestor!==true)return null;
  // Consume a fresh current-ref check immediately before dispatch; never take
  // "success" as evidence of a live deployment or approve arbitrary later master.
  if(e.currentRefAtDispatch!==p.sourceSha||e.currentValidationRefAtDispatch!==p.validationSha)return null;
  return Object.freeze({repository:repo,verifiedSha:p.sourceSha,tree:p.sourceTree,lockSha256:p.lockSha256,verifyRunId:e.verifyRun.id,codeqlRunId:e.codeqlRun.id,disabledOnly:true});
 }catch{return null;}
}
