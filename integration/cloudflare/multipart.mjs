import {readBounded,sha256Hex} from '../local-mvp/validation.mjs';
export const PART_SIZE=8*1024*1024;
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const live="EXISTS(SELECT 1 FROM api_keys WHERE id=? AND account_id=? AND revoked_at IS NULL AND expires_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER) AND instr(' '||scopes||' ',' publish ')>0)";
const hex=/^[0-9a-f]{64}$/;

export async function verifyObjectStream(object,expected){
 if(!object?.body||object.size!==expected.bytes){if(object?.body)await object.body.cancel().catch(()=>{});throw Error('object size mismatch');}
 const digest=new crypto.DigestStream('SHA-256'),writer=digest.getWriter(),reader=object.body.getReader();let total=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>expected.bytes)throw Error('object exceeds declared size');await writer.write(value);}
  await writer.close();const observed=[...new Uint8Array(await digest.digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
  if(total!==expected.bytes||observed!==expected.sha256)throw Error('object digest mismatch');
 }catch(error){void digest.digest.catch(()=>{});await Promise.allSettled([reader.cancel(),writer.abort(error)]);throw error;}
 finally{reader.releaseLock();writer.releaseLock();}
}

async function promote(bucket,key,object,expected){
 if(!object?.body||object.size!==expected.bytes)throw Error('staging object incomplete');
 const fixed=new FixedLengthStream(expected.bytes),abort=new AbortController();
 const pipe=object.body.pipeTo(fixed.writable,{signal:abort.signal});void pipe.catch(()=>{});
 try{
  const written=await bucket.put(key,fixed.readable,{onlyIf:{etagDoesNotMatch:'*'},sha256:expected.sha256});
  if(!written)abort.abort();
  const result=await Promise.allSettled([pipe]);if(written&&result[0].status==='rejected')throw Error('staging stream incomplete');
 }catch(error){abort.abort();await Promise.allSettled([pipe]);throw error;}
}

export async function multipartRoute(request,env,context,helpers){
 const url=new URL(request.url),match=/^\/v1\/contracts\/([0-9a-f]{64})\/uploads(?:\/([0-9a-f]{32})(?:\/(complete|abort|parts\/([1-9][0-9]?)))?)?$/.exec(url.pathname);
 if(!match)return null;
 const {fail,json,strictJSON,safeFile,validKey,draftRow,validateMetadata,requireStorage,storageKey,readyReceipt}=helpers;
 const [,publication,id,action,partNumber]=match;
 let who=request.method==='GET'?context.who:await validKey(request,env,context);
 if(!who)fail('unauthorized',401);
 const draft=await draftRow(env,publication,who.id);if(!draft)fail('not_found',404);
 const metadata=strictJSON(new TextEncoder().encode(draft.metadata)),files=validateMetadata(metadata),reserved=[...files.values()].reduce((n,f)=>n+f.bytes,0);
 await requireStorage(env.DB,'contract',publication,who.id,publication,reserved);
 function checked(row){const f=files.get(row.path);if(!f||!/^[0-9a-f]{32}$/.test(row.id)||row.account_id!==who.id||row.publication_id!==publication||f.sha256!==row.sha256||f.bytes!==row.bytes||row.staging_key!=='contract-upload-staging/'+row.id+'/'+f.sha256)fail('upload_identity_conflict',409);return f;}
 async function current(){const row=await q(env.DB,'SELECT * FROM contract_upload_sessions WHERE id=? AND publication_id=? AND account_id=?',id,publication,who.id).first();if(!row)fail('not_found',404);return {row,f:checked(row)};}
 async function cleanupReady(row){
  checked(row);if(!row.cleanup_pending)return;
  try{await env.ARTIFACTS.delete(row.staging_key);await q(env.DB,"UPDATE contract_upload_sessions SET cleanup_pending=0 WHERE id=? AND state='ready' AND account_id=?",row.id,who.id).run();}catch{/* Durable cleanup debt still limits admission. */}
 }
 async function state(row){
  checked(row);
  if(row.state==='ready'){await readyReceipt(env,publication,files.get(row.path));if(request.method==='POST'){await validKey(request,env,context);await cleanupReady(row);}}
  const parts=(await q(env.DB,'SELECT part_number AS number,sha256,bytes,etag FROM contract_upload_parts WHERE session_id=? AND etag IS NOT NULL ORDER BY part_number LIMIT 64',row.id).all()).results;
  return json(200,{schema:1,id:row.id,path:row.path,sha256:row.sha256,bytes:row.bytes,part_size:PART_SIZE,state:row.state,parts});
 }
 if(!id&&request.method==='POST'){
  const body=strictJSON(await readBounded({body:request.body},1024,'upload request'));
  if(!body||Object.keys(body).length!==1||!Object.hasOwn(body,'path')||!safeFile(body.path))fail('upload_path');
  const f=files.get(body.path);if(!f||f.bytes<=16*1024*1024||f.bytes>512*1024*1024)fail('upload_file_bounds');
  let existing=await q(env.DB,"SELECT * FROM contract_upload_sessions WHERE publication_id=? AND path=? AND state<>'aborted'",publication,f.path).first();
  if(existing){checked(existing);await validKey(request,env,context);return state(existing);}
  if(draft.state!=='draft')fail('publication_already_committed',409);
  const generated=crypto.randomUUID().replaceAll('-',''),key='contract-upload-staging/'+generated+'/'+f.sha256,now=Date.now();
  const result=await q(env.DB,`INSERT INTO contract_upload_sessions(id,publication_id,account_id,path,sha256,bytes,staging_key,upload_id,state,cleanup_pending,created_at,updated_at)
   SELECT ?,?,?,?,?,?,?,NULL,'creating',1,?,? WHERE ${live}
   AND (SELECT count(*) FROM contract_upload_sessions WHERE account_id=? AND (state IN ('creating','open','completing','failed') OR cleanup_pending=1))<4
   AND (SELECT count(*) FROM contract_upload_sessions WHERE account_id=?)<4096
   ON CONFLICT DO NOTHING`,generated,publication,who.id,f.path,f.sha256,f.bytes,key,now,now,who.key,who.id,who.id,who.id).run();
  if(result.meta.changes!==1){who=await validKey(request,env,context);existing=await q(env.DB,"SELECT * FROM contract_upload_sessions WHERE publication_id=? AND path=? AND state<>'aborted'",publication,f.path).first();if(existing)return state(existing);fail('upload_session_limit',429);}
  // Durable intent precedes the remote create. Unknown creation is not retried.
  let upload;try{upload=await env.ARTIFACTS.createMultipartUpload(key);}catch{fail('upload_creation_unknown',503);}
  if(upload.key!==key||typeof upload.uploadId!=='string'||!upload.uploadId||upload.uploadId.length>2048)fail('upload_creation_unknown',503);
  await q(env.DB,"UPDATE contract_upload_sessions SET upload_id=?,state='open',updated_at=? WHERE id=? AND state='creating'",upload.uploadId,Date.now(),generated).run();
  await validKey(request,env,context);
  return state(await q(env.DB,'SELECT * FROM contract_upload_sessions WHERE id=?',generated).first());
 }
 if(!id)return null;
 let {row,f}=await current();
 if(request.method==='GET'&&!action){if(row.state==='ready')await readyReceipt(env,publication,f);return state(row);}
 if(action?.startsWith('parts/')&&request.method==='PUT'){
  const number=Number(partNumber),count=Math.ceil(f.bytes/PART_SIZE),length=Math.min(PART_SIZE,f.bytes-(number-1)*PART_SIZE),sha=request.headers.get('x-forge-sha256');
  if(number>count||length<1||!hex.test(sha||''))fail('upload_part_bounds');
  if(row.state!=='open'||!row.upload_id)fail('upload_not_open',409);
  // Admit at most one unconfirmed body per session before allocating a part.
  const admitted=await q(env.DB,`INSERT INTO contract_upload_parts(session_id,part_number,sha256,bytes,etag) SELECT ?,?,?,?,NULL WHERE EXISTS(SELECT 1 FROM contract_upload_sessions WHERE id=? AND account_id=? AND state='open') AND ${live} AND NOT EXISTS(SELECT 1 FROM contract_upload_parts WHERE session_id=? AND etag IS NULL) ON CONFLICT DO NOTHING`,id,number,sha,length,id,who.id,who.key,who.id,id).run();
  const part=await q(env.DB,'SELECT * FROM contract_upload_parts WHERE session_id=? AND part_number=?',id,number).first();
  if(!part||part.sha256!==sha||part.bytes!==length){await validKey(request,env,context);fail('upload_part_conflict',409);}
  if(part.etag){if(request.body)void request.body.cancel().catch(()=>{});await validKey(request,env,context);return json(200,{number,sha256:sha,bytes:length,etag:part.etag});}
  if(admitted.meta.changes!==1)fail('upload_part_pending_abort_to_restart',409);
  let raw;
  try{raw=await readBounded({body:request.body},length,'upload part');if(raw.byteLength!==length||await sha256Hex(raw)!==sha)fail('upload_part_integrity');}
  catch(error){await q(env.DB,'DELETE FROM contract_upload_parts WHERE session_id=? AND part_number=? AND sha256=? AND etag IS NULL',id,number,sha).run();throw error;}
  who=await validKey(request,env,context);
  ({row}=await current());if(row.state!=='open')fail('upload_not_open',409);
  const uploaded=await env.ARTIFACTS.resumeMultipartUpload(row.staging_key,row.upload_id).uploadPart(number,raw);
  if(uploaded.partNumber!==number||typeof uploaded.etag!=='string'||!/^[\x21-\x7e]{1,512}$/.test(uploaded.etag))fail('upload_part_unknown',503);
  await q(env.DB,'UPDATE contract_upload_parts SET etag=? WHERE session_id=? AND part_number=? AND sha256=? AND bytes=? AND (etag IS NULL OR etag=?)',uploaded.etag,id,number,sha,length,uploaded.etag).run();
  await validKey(request,env,context);
  return json(200,{number,sha256:sha,bytes:length,etag:uploaded.etag});
 }
 if(request.method!=='POST'||!['complete','abort'].includes(action))return null;
 if(request.body&&(await readBounded({body:request.body},1024,'upload operation')).length)fail('upload_operation_body');
 if(action==='abort'){
  if(row.state==='aborted'&&!row.cleanup_pending)return json(200,{schema:1,id,state:'aborted',reservations_retained:true});
  // A remote complete can outlive its response. Only its unique terminal object
  // proves that deleting staging cannot race a later completion of that MPU.
  const terminalStage=row.state==='completing'&&Boolean(await env.ARTIFACTS.head(row.staging_key));
  if(row.state==='completing'&&!terminalStage)fail('upload_completion_pending',409);
  const aborted=await q(env.DB,`UPDATE contract_upload_sessions SET state='aborted',updated_at=? WHERE id=? AND account_id=? AND (state IN ('creating','open','failed') OR (state='completing' AND ?=1) OR (state='aborted' AND cleanup_pending=1)) AND ${live}`,Date.now(),id,who.id,terminalStage?1:0,who.key,who.id).run();
  if(!aborted.meta.changes)fail('upload_cannot_abort',409);
  // Admission stops; an already-dispatched R2 operation may still finish.
  try{
   if(!await env.ARTIFACTS.head(row.staging_key)&&row.upload_id){try{await env.ARTIFACTS.resumeMultipartUpload(row.staging_key,row.upload_id).abort();}catch(error){if(!await env.ARTIFACTS.head(row.staging_key))throw error;}}
   await env.ARTIFACTS.delete(row.staging_key);await q(env.DB,'UPDATE contract_upload_sessions SET cleanup_pending=0 WHERE id=? AND state=\'aborted\'',id).run();
  }catch{fail('upload_abort_cleanup_pending',503);}
  return json(200,{schema:1,id,state:'aborted',reservations_retained:true});
 }
 if(row.state==='ready'){await validKey(request,env,context);const ready=await readyReceipt(env,publication,f);await cleanupReady(row);return json(200,ready);}
 if(!['open','completing'].includes(row.state)||!row.upload_id)fail('upload_not_open',409);
 const parts=(await q(env.DB,'SELECT * FROM contract_upload_parts WHERE session_id=? ORDER BY part_number LIMIT 65',id).all()).results,count=Math.ceil(f.bytes/PART_SIZE);
 if(parts.length!==count||parts.some((p,i)=>p.part_number!==i+1||!p.etag||p.bytes!==Math.min(PART_SIZE,f.bytes-i*PART_SIZE)))fail('upload_parts_incomplete',409);
 const claimed=await q(env.DB,`UPDATE contract_upload_sessions SET state='completing',updated_at=? WHERE id=? AND state='open' AND account_id=? AND ${live}`,Date.now(),id,who.id,who.key,who.id).run();
 if(claimed.meta.changes!==1){await validKey(request,env,context);row=(await current()).row;if(row.state==='ready')return json(200,await readyReceipt(env,publication,f));if(row.state!=='completing')fail('upload_not_open',409);}
 if(claimed.meta.changes===1){
  try{await env.ARTIFACTS.resumeMultipartUpload(row.staging_key,row.upload_id).complete(parts.map(p=>({partNumber:p.part_number,etag:p.etag})));}
  catch{if(!await env.ARTIFACTS.head(row.staging_key))fail('upload_completion_pending',503);}
 }
 let final=await env.ARTIFACTS.get(storageKey(publication,f.path));
 if(!final){
  const staged=await env.ARTIFACTS.get(row.staging_key);if(!staged||staged.size!==f.bytes){if(staged?.body)await staged.body.cancel().catch(()=>{});fail('upload_completion_pending',503);}
  await validKey(request,env,context);
  try{await promote(env.ARTIFACTS,storageKey(publication,f.path),staged,f);}catch{fail('upload_promotion_unverified',503);}
  final=await env.ARTIFACTS.get(storageKey(publication,f.path));
 }
 try{await verifyObjectStream(final,f);}catch{fail('upload_readback_integrity',503);}
 who=await validKey(request,env,context);
 const result=await env.DB.batch([
  q(env.DB,`INSERT INTO contract_file_receipts(publication_id,path,sha256,bytes,r2_version,r2_etag) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM contract_upload_sessions WHERE id=? AND state='completing' AND account_id=?) AND ${live} ON CONFLICT DO NOTHING`,publication,f.path,f.sha256,f.bytes,final.version,final.etag,id,who.id,who.key,who.id),
  q(env.DB,`UPDATE contract_upload_sessions SET state='ready',updated_at=? WHERE id=? AND state='completing' AND account_id=? AND ${live} AND EXISTS(SELECT 1 FROM contract_file_receipts WHERE publication_id=? AND path=? AND sha256=? AND bytes=? AND r2_version=? AND r2_etag=?)`,Date.now(),id,who.id,who.key,who.id,publication,f.path,f.sha256,f.bytes,final.version,final.etag)
 ]);
 if(result[1].meta.changes!==1){const actual=(await current()).row;if(actual.state!=='ready')fail('upload_receipt_not_admitted',409);}
 const receipt=await readyReceipt(env,publication,f);
 try{await env.ARTIFACTS.delete(row.staging_key);await q(env.DB,"UPDATE contract_upload_sessions SET cleanup_pending=0 WHERE id=? AND state='ready'",id).run();}catch{/* Exact cleanup debt stays counted against active admission. */}
 await validKey(request,env,context);return json(200,receipt);
}
