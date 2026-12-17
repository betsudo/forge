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
 CASE WHEN json_type(p.metadata,'$.files')='array' AND json_array_length(p.metadata,'$.files') BETWEEN 1 AND 256
 AND NOT EXISTS(SELECT 1 FROM json_each(p.metadata,'$.files') f WHERE json_type(f.value,'$.bytes') IS NOT 'integer' OR json_extract(f.value,'$.bytes')<0 OR json_extract(f.value,'$.bytes')>33554432)
 THEN (SELECT SUM(json_extract(f.value,'$.bytes')) FROM json_each(p.metadata,'$.files') f) ELSE NULL END
 FROM contract_publications p WHERE NOT EXISTS(SELECT 1 FROM storage_reservations r WHERE r.kind='contract' AND r.object_id=p.id)
 UNION ALL
 SELECT 'set',p.id,p.account_id,p.descriptor_sha,
 CASE WHEN json_type(p.receipt,'$.members')='object' AND (SELECT count(*) FROM json_each(p.receipt,'$.members'))=4 AND (SELECT count(DISTINCT key) FROM json_each(p.receipt,'$.members'))=4
 AND NOT EXISTS(SELECT 1 FROM json_each(p.receipt,'$.members') f WHERE f.key NOT IN ('source','binary_ir','prover','verifier') OR json_type(f.value,'$.bytes') IS NOT 'integer' OR json_extract(f.value,'$.bytes')<0 OR json_extract(f.value,'$.bytes')>16777216)
 THEN (SELECT SUM(json_extract(f.value,'$.bytes')) FROM json_each(p.receipt,'$.members') f) ELSE NULL END
 FROM publications p WHERE NOT EXISTS(SELECT 1 FROM storage_reservations r WHERE r.kind='set' AND r.object_id=p.id);
