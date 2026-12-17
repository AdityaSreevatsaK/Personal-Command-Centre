import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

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
export function buildPilotSeed(subject, phase) {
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
    const raw = readFileSync(subjectFile);
    if (raw.length > 4096) throw Error('input length');
    const value = JSON.parse(raw.toString('utf8'));
    const sql = buildPilotSeed(verifiedSubject(value),phase);
    // Refuse overwrite; generated SQL contains identity, even in hex. Keep it
    // on a trusted local filesystem outside the repository; delete after use.
    writeFileSync(outputFile,sql,{flag:'wx',mode:0o600});
    process.stdout.write('Local SQL file created; no remote operation performed.\n');
  } catch { process.stderr.write('Pilot SQL generation refused. Check local input and output paths.\n'); process.exitCode=1; }
}
