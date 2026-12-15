-- Isolated schema proposal only. S01 owns production migration and independent authority.
CREATE TABLE auth_owner_authority(owner TEXT PRIMARY KEY,issuer TEXT NOT NULL,subject TEXT NOT NULL,epoch INTEGER NOT NULL CHECK(epoch>0),active INTEGER NOT NULL CHECK(active IN(0,1)),reconciled INTEGER NOT NULL DEFAULT 0 CHECK(reconciled IN(0,1)),UNIQUE(issuer,subject));
CREATE TABLE auth_login(state_hash TEXT PRIMARY KEY,browser_hash TEXT NOT NULL,issued_at INTEGER NOT NULL,expires_at INTEGER NOT NULL CHECK(expires_at-issued_at=300000),sealed TEXT NOT NULL);
CREATE INDEX auth_login_expiry ON auth_login(expires_at);
CREATE TABLE auth_session(token_hash TEXT PRIMARY KEY,session_id TEXT NOT NULL UNIQUE,owner TEXT NOT NULL,issuer TEXT NOT NULL,subject TEXT NOT NULL,epoch INTEGER NOT NULL CHECK(epoch>0),issued_at INTEGER NOT NULL,expires_at INTEGER NOT NULL CHECK(expires_at-issued_at=28800000),sealed_csrf TEXT NOT NULL,revoked INTEGER NOT NULL CHECK(revoked IN(0,1)));
CREATE INDEX auth_session_cap ON auth_session(owner,revoked,expires_at);
