PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,label TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth(state_hash TEXT PRIMARY KEY,browser_hash TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),csrf TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_keys(id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),token_hash TEXT NOT NULL,label TEXT NOT NULL,scopes TEXT NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS publications(id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),name TEXT NOT NULL,selector TEXT NOT NULL,source_sha TEXT NOT NULL,descriptor_sha TEXT NOT NULL,receipt TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS publications_owner_created ON publications(account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS contract_publications(
 id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),
 name TEXT NOT NULL,version TEXT NOT NULL,zkir_version TEXT NOT NULL,
 metadata TEXT NOT NULL,signature TEXT NOT NULL,verification TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('draft','published')),circuit_count INTEGER NOT NULL,
 created_at INTEGER NOT NULL,published_at INTEGER
);
CREATE TABLE IF NOT EXISTS contract_aliases(
 account_id TEXT NOT NULL REFERENCES accounts(id),zkir_version TEXT NOT NULL,
 name TEXT NOT NULL,version TEXT NOT NULL,publication_id TEXT NOT NULL REFERENCES contract_publications(id),
 PRIMARY KEY(account_id,zkir_version,name,version)
);
CREATE INDEX IF NOT EXISTS contract_publications_owner ON contract_publications(account_id,state,published_at);

CREATE TABLE IF NOT EXISTS contract_file_receipts(
 publication_id TEXT NOT NULL REFERENCES contract_publications(id),path TEXT NOT NULL,
 sha256 TEXT NOT NULL,bytes INTEGER NOT NULL,r2_version TEXT NOT NULL,r2_etag TEXT NOT NULL,
 PRIMARY KEY(publication_id,path)
);
