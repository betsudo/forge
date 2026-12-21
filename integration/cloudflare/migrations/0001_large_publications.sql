-- Explicit operator migration: adds owned upload state and preserves all records.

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

DROP VIEW IF EXISTS storage_usage;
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
