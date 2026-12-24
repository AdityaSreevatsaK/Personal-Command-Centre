import {constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

// Offline SQL generation only. Input must be the subject already verified by
// the separately reviewed signed-provider bootstrap; this tool is not a verifier.
// Run only for the isolated approved pilot database, with its route disabled.
const tables = ['auth_owner_authority','app_owner_scope','app_preferences','auth_login','auth_session'];
const count = (table, n) => `(SELECT COUNT(*) FROM ${table})=${n}`;
const emptyAuth = `${count('auth_login',0)} AND ${count('auth_session',0)}`;
const issuer = "'https://huggingface.co'", owner = "'pilot-owner'", recipient = "'pilot-recipient'";
const preferences = `EXISTS(SELECT 1 FROM app_preferences WHERE owner=${owner} AND theme='dark' AND density='comfortable' AND revision=1)`;
function subjectLiteral(subject) {
  if (typeof subject !== 'string' || subject.length < 1 || subject.length > 512 || /[\x00-\x20\x7f-\x9f]/.test(subject) || Buffer.from(subject,'utf8').toString('utf8') !== subject) throw Error('invalid subject');
  return `CAST(X'${Buffer.from(subject,'utf8').toString('hex')}' AS TEXT)`;
}
export function verifiedSubject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2 || !Object.hasOwn(value,'subject') || !Object.hasOwn(value,'issuer') || value.issuer !== 'https://huggingface.co') throw Error('input shape');
  subjectLiteral(value.subject);
  return value.subject;
}
// Exact bytes from writeVerifiedSubject: no BOM, invalid UTF-8, duplicate keys,
 // extra fields, reordering or whitespace. This does not itself verify a JWT.
export function parseVerifiedSubject(raw) {
  if (!(raw instanceof Uint8Array) || raw.length < 1 || raw.length > 4096) throw Error('input length');
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
  const value = JSON.parse(text), subject = verifiedSubject(value);
  if (text !== JSON.stringify({issuer:'https://huggingface.co',subject})) throw Error('noncanonical identity');
  return subject;
}
function privatePath(path) {
  const target = resolve(path), parent = dirname(target), info = lstatSync(parent);
  const repo = realpathSync(fileURLToPath(new URL('../',import.meta.url)));
  const rel = relative(repo,target);
  if (rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+sep))) throw Error('path must be outside repository');
  if (!info.isDirectory() || info.isSymbolicLink() || realpathSync(parent)!==parent || (process.platform!=='win32' && (info.uid!==process.getuid() || (info.mode&0o077)!==0))) throw Error('private directory required');
  return target;
}
function privateSubjectFile(path) {
  const target=privatePath(path);
  const privateFile=s=>s.isFile() && (process.platform==='win32' || (s.uid===process.getuid() && (s.mode&0o077)===0));
  // Open first and check the open file, so it cannot be swapped between check and read.
  // Windows has no O_NOFOLLOW, so the path must also be no link and still name the open
  // file. O_NONBLOCK lets a named pipe be refused instead of waiting for a writer.
  const fd=openSync(target,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try {
    const opened=fstatSync(fd), info=lstatSync(target);
    if (!privateFile(info) || info.isSymbolicLink() || !privateFile(opened)) throw Error('private identity file required');
    if (opened.dev!==info.dev || opened.ino!==info.ino || opened.size<1 || opened.size>4096) throw Error('identity file changed');
    const raw=Buffer.alloc(4097);let count=0;
    while(count<raw.length){const n=readSync(fd,raw,count,raw.length-count,null);if(n===0)break;count+=n;}
    if(count!==opened.size||count>4096||fstatSync(fd).size!==opened.size)throw Error('identity file changed');
    return parseVerifiedSubject(raw.subarray(0,count));
  } finally {closeSync(fd);}
}
// First corrected hosted test only: existing isolated pilot, epoch/revision 1 -> 2.
// Route off throughout preparation; never rerun seed or silently reuse epoch 1.
// File-mode SQL; each mutator checks prerequisites, and each phase has a readback.
export function buildPilotRearm(subject, phase) {
  const s = subjectLiteral(subject);
  const auth = (epoch, flag) => `EXISTS(SELECT 1 FROM auth_owner_authority WHERE owner=${owner} AND issuer=${issuer} AND subject=${s} AND epoch=${epoch} AND active=${flag} AND reconciled=${flag})`;
  const scope = (epoch, flag) => `EXISTS(SELECT 1 FROM app_owner_scope WHERE owner=${owner} AND recipient=${recipient} AND authority_epoch=${epoch} AND recovery_epoch=1 AND config_revision=${epoch} AND enabled=${flag} AND reconciled=${flag})`;
  const identity = `owner=${owner} AND issuer=${issuer} AND subject=${s}`;
  const inventory = [...tables.slice(0,3).map(t=>count(t,1)),preferences,`NOT EXISTS(SELECT 1 FROM auth_session WHERE NOT (${identity}) OR epoch NOT IN(1,2))`].join(' AND ');
  const clean = `${count('auth_login',0)} AND NOT EXISTS(SELECT 1 FROM auth_session WHERE revoked<>1)`;
  const initial = `${inventory} AND ${auth(1,0)} AND ${scope(1,0)} AND NOT EXISTS(SELECT 1 FROM auth_session WHERE epoch<>1)`;
  const prepared = `${inventory} AND ${auth(2,0)} AND ${scope(2,0)} AND ${clean}`;
  const enabled = `${inventory} AND ${auth(2,1)} AND ${scope(2,1)} AND ${clean}`;
  const verify = p => `SELECT CASE WHEN ${p} THEN 1 ELSE abs(-9223372036854775808) END AS exact_rearm_state`;
  const script = statements => statements.join(';\n')+';\n';
  if (phase === 'rearm-prepare') return script([
    verify(initial),
    `DELETE FROM auth_login WHERE ${initial}`,
    `UPDATE auth_session SET revoked=1 WHERE ${identity} AND ${initial}`,
    `UPDATE app_owner_scope SET authority_epoch=2,config_revision=2 WHERE owner=${owner} AND ${initial} AND ${clean}`,
    `UPDATE auth_owner_authority SET epoch=2 WHERE ${identity} AND ${inventory} AND ${auth(1,0)} AND ${scope(2,0)} AND ${clean}`,
    verify(prepared)
  ]);
  if (phase === 'rearm-verify-disabled') return script([verify(prepared)]);
  if (phase === 'rearm-enable') return script([
    verify(prepared),
    `UPDATE app_owner_scope SET enabled=1,reconciled=1 WHERE owner=${owner} AND ${prepared}`,
    `UPDATE auth_owner_authority SET active=1,reconciled=1 WHERE ${identity} AND ${inventory} AND ${auth(2,0)} AND ${scope(2,1)} AND ${clean}`,
    verify(enabled)
  ]);
  if (phase === 'rearm-verify-enabled') return script([verify(enabled)]);
  // Teardown must not decrement epochs or erase session/revocation evidence.
  // Challenges have no owner column; purge only after exact isolated inventory proof.
  if (phase === 'rearm-disable') {
    const disabled = `${inventory} AND (${auth(1,0)} OR ${auth(2,0)}) AND (${scope(1,0)} OR ${scope(2,0)})`;
    return script([
      `UPDATE app_owner_scope SET enabled=0,reconciled=0 WHERE owner=${owner} AND recipient=${recipient} AND authority_epoch IN(1,2) AND recovery_epoch=1 AND config_revision=authority_epoch`,
      `UPDATE auth_owner_authority SET active=0,reconciled=0 WHERE ${identity} AND epoch IN(1,2)`,
      `UPDATE auth_session SET revoked=1 WHERE ${identity} AND epoch IN(1,2)`,
      `DELETE FROM auth_login WHERE ${disabled} AND NOT EXISTS(SELECT 1 FROM auth_session WHERE revoked<>1)`,
      verify(`${disabled} AND ${clean}`)
    ]);
  }
  throw Error('unknown rearm phase');
}

export function buildPilotSeed(subject, phase) {
  if (typeof phase === 'string' && phase.startsWith('rearm-')) return buildPilotRearm(subject,phase);
  const s = subjectLiteral(subject);
  const authority = (flag) => `EXISTS(SELECT 1 FROM auth_owner_authority WHERE owner=${owner} AND issuer=${issuer} AND subject=${s} AND epoch=1 AND active=${flag} AND reconciled=${flag})`;
  const scope = (flag) => `EXISTS(SELECT 1 FROM app_owner_scope WHERE owner=${owner} AND recipient=${recipient} AND authority_epoch=1 AND recovery_epoch=1 AND config_revision=1 AND enabled=${flag} AND reconciled=${flag})`;
  const oneEach = [...tables.slice(0,3).map(t=>count(t,1)),emptyAuth].join(' AND ');
  if (phase === 'seed-disabled') return [
    `INSERT INTO auth_owner_authority(owner,issuer,subject,epoch,active,reconciled) SELECT ${owner},${issuer},${s},1,0,0 WHERE ${tables.map(t=>count(t,0)).join(' AND ')}`,
    `INSERT INTO app_owner_scope(owner,recipient,authority_epoch,recovery_epoch,config_revision,enabled,reconciled) SELECT ${owner},${recipient},1,1,1,0,0 WHERE ${count('auth_owner_authority',1)} AND ${authority(0)} AND ${count('app_owner_scope',0)} AND ${count('app_preferences',0)} AND ${emptyAuth}`,
    `INSERT INTO app_preferences(owner,theme,density,revision) SELECT ${owner},'dark','comfortable',1 WHERE ${count('auth_owner_authority',1)} AND ${authority(0)} AND ${count('app_owner_scope',1)} AND ${scope(0)} AND ${count('app_preferences',0)} AND ${emptyAuth}`
  ].join(';\n')+';\n';
  if (phase === 'verify-disabled' || phase === 'verify-enabled') {
    const flag = phase === 'verify-disabled' ? 0 : 1;
    return `SELECT CASE WHEN ${oneEach} AND ${authority(flag)} AND ${scope(flag)} AND ${preferences} THEN 1 ELSE 0 END AS exact_pilot_state;\n`;
  }
  if (phase === 'enable') return [
    `UPDATE app_owner_scope SET enabled=1,reconciled=1 WHERE owner=${owner} AND ${oneEach} AND ${authority(0)} AND ${scope(0)} AND ${preferences}`,
    `UPDATE auth_owner_authority SET active=1,reconciled=1 WHERE owner=${owner} AND ${oneEach} AND ${authority(0)} AND ${scope(1)} AND ${preferences}`
  ].join(';\n')+';\n';
  throw Error('unknown phase');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [phase, subjectFile, outputFile, ...rest] = process.argv.slice(2);
    if (!phase || !subjectFile || !outputFile || rest.length) throw Error('arguments');
    const subject = privateSubjectFile(subjectFile);
    const target = privatePath(outputFile);
    const sql = buildPilotSeed(subject,phase);
    // Refuse overwrite; generated SQL contains identity, even in hex. Keep it
    // on a trusted local filesystem outside the repository; delete after use.
    writeFileSync(target,sql,{flag:'wx',mode:0o600});
    process.stdout.write('Local SQL file created; no remote operation performed.\n');
  } catch { process.stderr.write('Pilot SQL generation refused. Check local input and output paths.\n'); process.exitCode=1; }
}
