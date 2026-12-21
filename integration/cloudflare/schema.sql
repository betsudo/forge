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

-- Additive storage quota schema also applied separately to existing databases.
CREATE TABLE IF NOT EXISTS storage_reservations (
 kind TEXT NOT NULL CHECK(kind IN ('contract','set')),
 object_id TEXT NOT NULL,
 account_id TEXT NOT NULL REFERENCES accounts(id),
 binding TEXT NOT NULL CHECK(length(binding)=64),
 bytes INTEGER NOT NULL CHECK(typeof(bytes)='integer' AND bytes>=0 AND bytes<=9007199254740991),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(kind,object_id)
);
CREATE INDEX IF NOT EXISTS storage_reservations_owner ON storage_reservations(account_id);
CREATE VIEW IF NOT EXISTS storage_usage AS
 SELECT kind,object_id,account_id,binding,bytes FROM storage_reservations
 UNION ALL
 SELECT 'contract',p.id,p.account_id,p.id,
 CASE WHEN json_type(p.metadata,'$.files')='array' AND json_array_length(p.metadata,'$.files') BETWEEN 1 AND 1024
 AND NOT EXISTS(SELECT 1 FROM json_each(p.metadata,'$.files') f WHERE json_type(f.value,'$.bytes') IS NOT 'integer' OR json_extract(f.value,'$.bytes')<0 OR json_extract(f.value,'$.bytes')>536870912)
 THEN (SELECT SUM(json_extract(f.value,'$.bytes')) FROM json_each(p.metadata,'$.files') f) ELSE NULL END
 FROM contract_publications p WHERE NOT EXISTS(SELECT 1 FROM storage_reservations r WHERE r.kind='contract' AND r.object_id=p.id)
 UNION ALL
 SELECT 'set',p.id,p.account_id,p.descriptor_sha,
 CASE WHEN json_type(p.receipt,'$.members')='object' AND (SELECT count(*) FROM json_each(p.receipt,'$.members'))=4 AND (SELECT count(DISTINCT key) FROM json_each(p.receipt,'$.members'))=4
 AND NOT EXISTS(SELECT 1 FROM json_each(p.receipt,'$.members') f WHERE f.key NOT IN ('source','binary_ir','prover','verifier') OR json_type(f.value,'$.bytes') IS NOT 'integer' OR json_extract(f.value,'$.bytes')<0 OR json_extract(f.value,'$.bytes')>16777216)
 THEN (SELECT SUM(json_extract(f.value,'$.bytes')) FROM json_each(p.receipt,'$.members') f) ELSE NULL END
 FROM publications p WHERE NOT EXISTS(SELECT 1 FROM storage_reservations r WHERE r.kind='set' AND r.object_id=p.id);

CREATE TABLE IF NOT EXISTS contract_upload_sessions(
 id TEXT PRIMARY KEY CHECK(length(id)=32),
 publication_id TEXT NOT NULL REFERENCES contract_publications(id),
 account_id TEXT NOT NULL REFERENCES accounts(id),path TEXT NOT NULL,
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 bytes INTEGER NOT NULL CHECK(bytes>16777216 AND bytes<=536870912),
 staging_key TEXT NOT NULL UNIQUE,upload_id TEXT,
 state TEXT NOT NULL CHECK(state IN ('creating','open','completing','ready','failed','aborted')),
 cleanup_pending INTEGER NOT NULL CHECK(cleanup_pending IN (0,1)),
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS contract_upload_active_file ON contract_upload_sessions(publication_id,path) WHERE state<>'aborted';
CREATE INDEX IF NOT EXISTS contract_upload_owner ON contract_upload_sessions(account_id,state,cleanup_pending);
CREATE TABLE IF NOT EXISTS contract_upload_parts(
 session_id TEXT NOT NULL REFERENCES contract_upload_sessions(id),
 part_number INTEGER NOT NULL CHECK(part_number BETWEEN 1 AND 64),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=8388608),etag TEXT,
 PRIMARY KEY(session_id,part_number)
);
