const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deriveOwnerPrincipal, MAX_ELEVATION_MS } = require('../.build/apps/api/src/security/session-guard.js');
const { authorize } = require('../.build/apps/api/src/auth/context.js');
const now = 1_000_000;
const authority = { ownerId: 'synthetic-owner', issuer: 'https://issuer.invalid', subject: 'synthetic-subject', authorityEpoch: 7, active: true };
const session = { ...authority, sessionId: 'synthetic-session', issuedAtMs: now - 1_000, expiresAtMs: now + 600_000, revoked: false, csrf: 'x'.repeat(43) };
const grant = { ownerId: session.ownerId, sessionId: session.sessionId, authorityEpoch: 7, purpose: 'export', verifiedAtMs: now - 500, expiresAtMs: now + 60_000, revoked: false };
const resource = { ownerId: authority.ownerId };
const derive = (s=session, a=authority, g=null, t=now) => deriveOwnerPrincipal(s,a,g,t);
const decision = (p, purpose) => authorize(p, purpose ? {kind:'owner',purpose} : {kind:'owner'}, resource, now);

test('trusted matching session produces the existing principal contract without elevation', () => {
  const p=derive(); assert.ok(p); assert.equal(decision(p),'allow'); assert.equal(decision(p,'export'),'STEP_UP_REQUIRED');
  assert.deepEqual(Object.keys(p).sort(), ['kind','ownerId','sessionId','expiresAtMs','revoked','issuer','subject','csrf','elevation'].sort());
  assert.ok(Object.isFrozen(p)); assert.equal(p.elevation,null);
});
test('revoked, inactive, stale authority and foreign identity fail closed', () => {
  for(const edit of [{revoked:true},{revoked:undefined},{authorityEpoch:6},{authorityEpoch:0},{ownerId:'other'},{issuer:'https://other.invalid'},{subject:'other'}]) assert.equal(derive({...session,...edit}),null);
  for(const edit of [{active:false},{active:undefined},{authorityEpoch:8},{ownerId:'other'},{subject:'other'}]) assert.equal(derive(session,{...authority,...edit}),null);
  assert.equal(deriveOwnerPrincipal(session,null,null,now),null);
});
test('malformed ids, identity, CSRF and times fail closed', () => {
  for(const edit of [{sessionId:''},{sessionId:'x\n'},{ownerId:' '},{subject:''},{issuer:'a b'},{csrf:'short'},{csrf:'x'.repeat(129)},{issuedAtMs:now+1},{expiresAtMs:now},{expiresAtMs:Infinity},{issuedAtMs:1.2}]) assert.equal(derive({...session,...edit}),null);
  for(const t of [-1,NaN,1.5,Infinity]) assert.equal(derive(session,authority,null,t),null);
  assert.equal(deriveOwnerPrincipal(null,authority,grant,now),null);
});
test('fresh matching elevation permits only its exact purpose', () => {
  const p=derive(session,authority,grant); assert.ok(p); assert.ok(Object.isFrozen(p.elevation));
  assert.equal(decision(p,'export'),'allow'); assert.equal(decision(p,'purge'),'STEP_UP_REQUIRED'); assert.equal(decision(p,'manage-device'),'STEP_UP_REQUIRED');
  assert.equal(authorize(p,{kind:'owner',purpose:'export'},{ownerId:'other'},now),'FORBIDDEN');
  assert.equal(authorize(p,{kind:'device'},resource,now),'FORBIDDEN');
});
test('grant replay across owner, rotated session or recovery epoch cannot elevate', () => {
  for(const edit of [{ownerId:'other'},{sessionId:'old-session'},{authorityEpoch:6},{revoked:true},{revoked:undefined},{purpose:'unknown'}]) {
    const p=derive(session,authority,{...grant,...edit}); assert.ok(p); assert.equal(p.elevation,null); assert.equal(decision(p,'export'),'STEP_UP_REQUIRED');
  }
  const p=derive({...session,sessionId:'new-session'},authority,grant); assert.equal(decision(p,'export'),'STEP_UP_REQUIRED');
  assert.equal(derive(session,{...authority,authorityEpoch:8},grant),null);
});
test('grant expiry, future proof, pre-session proof, excessive TTL and session bound', () => {
  for(const edit of [{expiresAtMs:now},{verifiedAtMs:now+1},{verifiedAtMs:session.issuedAtMs-1},{expiresAtMs:grant.verifiedAtMs+MAX_ELEVATION_MS+1},{expiresAtMs:session.expiresAtMs+1},{verifiedAtMs:NaN}]) assert.equal(derive(session,authority,{...grant,...edit}).elevation,null);
  const exact=derive(session,authority,{...grant,verifiedAtMs:now,expiresAtMs:now+MAX_ELEVATION_MS}); assert.equal(decision(exact,'export'),'allow');
  assert.equal(derive({...session,expiresAtMs:now+500},authority,grant).elevation,null);
});
test('unavailable or malformed grant fails closed for protected operations', () => {
  for(const invalid of [null,undefined,[],{},false,'grant']) {const p=deriveOwnerPrincipal(session,authority,invalid,now); assert.ok(p); assert.equal(decision(p,'purge'),'STEP_UP_REQUIRED');}
});
