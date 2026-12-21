// Logical retained artifact capacity, not physical R2 or transfer billing.
export const ACCOUNT_STORAGE_LIMIT=50_000_000_000;
export class StorageError extends Error {
 constructor(status,code,details={}){super(code);this.status=status;this.details=details;}
}
const query=(db,sql,...args)=>db.prepare(sql).bind(...args);
const now="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
const live=`EXISTS(SELECT 1 FROM api_keys k JOIN accounts a ON a.id=k.account_id WHERE k.id=? AND k.account_id=? AND k.revoked_at IS NULL AND k.expires_at>${now} AND instr(' '||k.scopes||' ',' publish ')>0)`;
const validBytes=n=>Number.isSafeInteger(n)&&n>=0;
const unavailable=()=>new StorageError(503,'storage_accounting_unavailable');
export async function storageUsage(db,owner){
 try{
  const row=await query(db,'SELECT COALESCE(SUM(bytes),0) AS used,SUM(CASE WHEN bytes IS NULL THEN 1 ELSE 0 END) AS invalid FROM storage_usage WHERE account_id=?',owner).first();
  if(!row||row.invalid||!validBytes(row.used))throw unavailable();
  return {used_bytes:row.used,limit_bytes:ACCOUNT_STORAGE_LIMIT,available_bytes:Math.max(0,ACCOUNT_STORAGE_LIMIT-row.used)};
 }catch(error){if(error instanceof StorageError)throw error;throw unavailable();}
}
export async function requireStorage(db,kind,id,owner,binding,size){
 let row;try{row=await query(db,'SELECT account_id,binding,bytes FROM storage_usage WHERE kind=? AND object_id=?',kind,id).first();}catch{throw unavailable();}
 if(!row||row.account_id!==owner||row.binding!==binding||row.bytes!==size||!validBytes(row.bytes))throw unavailable();
}
export async function reserveStorage(db,who,kind,id,binding,size,admission=null){
 if(!who?.key)throw new StorageError(401,'publish_key_required');
 if(!['contract','set'].includes(kind)||!/^[0-9a-f]{64}$/.test(id)||!/^[0-9a-f]{64}$/.test(binding)||!validBytes(size))throw unavailable();
 try{
  // One conditional insert serializes competing capacity claims. Exact historical
  // adoption substitutes a row already counted by the view, even above quota.
  const reservation=query(db,`INSERT INTO storage_reservations(kind,object_id,account_id,binding,bytes,created_at)
   SELECT ?,?,?,?,?,${now} WHERE ${live}
   AND NOT EXISTS(SELECT 1 FROM storage_usage WHERE account_id=? AND bytes IS NULL)
   AND (?<>'contract' OR EXISTS(SELECT 1 FROM storage_usage WHERE kind=? AND object_id=? AND account_id=? AND binding=? AND bytes=?) OR (SELECT count(*) FROM contract_publications WHERE account_id=? AND state='draft')<32)
   AND (EXISTS(SELECT 1 FROM storage_usage WHERE kind=? AND object_id=? AND account_id=? AND binding=? AND bytes=?)
    OR ? <= ?-COALESCE((SELECT SUM(bytes) FROM storage_usage WHERE account_id=?),0))
   ON CONFLICT(kind,object_id) DO NOTHING`,kind,id,who.id,binding,size,who.key,who.id,who.id,kind,kind,id,who.id,binding,size,who.id,kind,id,who.id,binding,size,size,ACCOUNT_STORAGE_LIMIT,who.id);
  if(admission)await db.batch([reservation,admission]);else await reservation.run();
  // A no-op can mean conflict OR revoked authority. Never grant replay from it.
  const active=await query(db,`SELECT 1 AS valid WHERE ${live}`,who.key,who.id).first();
  if(!active)throw new StorageError(401,'revoked_key');
  const row=await query(db,'SELECT account_id,binding,bytes FROM storage_reservations WHERE kind=? AND object_id=?',kind,id).first();
  if(row){if(row.account_id!==who.id||row.binding!==binding||row.bytes!==size)throw new StorageError(409,'storage_identity_conflict');return;}
  const usage=await storageUsage(db,who.id);
  if(kind==='contract'&&(await query(db,"SELECT count(*) n FROM contract_publications WHERE account_id=? AND state='draft'",who.id).first()).n>=32)throw new StorageError(409,'draft_limit');
  if(size>usage.available_bytes)throw new StorageError(413,'storage_quota_exceeded',{...usage,requested_bytes:size});
  throw unavailable();
 }catch(error){if(error instanceof StorageError)throw error;throw unavailable();}
}
