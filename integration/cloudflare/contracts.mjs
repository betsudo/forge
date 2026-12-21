import {StorageError, reserveStorage, requireStorage, storageUsage} from './quota.mjs';
import { readKey, readSignature, createMessage, verify } from 'openpgp';
import { sha256Hex, readBounded } from '../local-mvp/validation.mjs';
import {multipartRoute} from './multipart.mjs';

export const FILE_LIMIT=512*1024*1024, TOTAL_LIMIT=32*1024*1024*1024, FILE_COUNT=1024, JSON_LIMIT=128*1024;
export const COMPILER_JSON_LIMIT=2*1024*1024,DIRECT_UPLOAD_LIMIT=32*1024*1024;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const HEX=/^[0-9a-f]{64}$/, FP=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/, ID=/^[1-9]\d{0,19}$/;
const NAME=/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SEMVER=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;
const CIRCUIT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export class ContractError extends Error{constructor(status,code){super(code);this.status=status;}}
const fail=(code,status=400)=>{throw new ContractError(status,code);};
const query=(db,sql,...params)=>db.prepare(sql).bind(...params);
const hash=bytes=>sha256Hex(bytes);
const bytes=value=>encoder.encode(value);
const json=(status,value,headers={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store',...headers}});
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
export function strictJSON(raw){
 let value;try{value=JSON.parse(decoder.decode(raw));}catch{fail('invalid_json');}
 const stack=[],text=decoder.decode(raw),tokens=/"(?:\\.|[^"\\])*"|[{}\[\],:]|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
 for(const match of text.matchAll(tokens)){const token=match[0],top=stack.at(-1);if(token==='{')stack.push({keys:new Set(),key:true});else if(token==='[')stack.push(null);else if(token==='}'||token===']')stack.pop();else if(token===','&&top)top.key=true;else if(token.startsWith('"')&&top?.key){const key=JSON.parse(token);if(top.keys.has(key))fail('duplicate_json_field');top.keys.add(key);top.key=false;}}
 return value;
}
export function safeFile(path){return typeof path==='string'&&path.length<=180&&path.split('/').length<=6&&path.split('/').every(p=>/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(p)&&p!=='.'&&p!=='..');}
export function validateMetadata(value){
 if(/fk_[A-Za-z0-9_-]{12}_[A-Za-z0-9_-]{43}/.test(JSON.stringify(value)))fail('publication_contains_credential');
 const v2=value?.schema==='forge.publication/v2',keys=['schema','publisher','contract','zkir_version','description','source','compiler','integrity','files','signing_fingerprint'];
 if(!exact(value,v2?[...keys,'source_package','package_url']:keys)||!['forge.publication/v1','forge.publication/v2'].includes(value.schema))fail('publication_schema');
 if(v2){if(value.package_url!==null&&!validPackageURL(value.package_url))fail('package_reference');if(value.source_package!==null&&(!exact(value.source_package,['manifest_path','manifest_sha256'])||value.source_package.manifest_path!=='sources/source-manifest.json'||!HEX.test(value.source_package.manifest_sha256)))fail('source_package');}
 if(!exact(value.publisher,['github_id','github_login'])||!ID.test(value.publisher.github_id)||typeof value.publisher.github_login!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(value.publisher.github_login))fail('publisher_identity');
 if(!exact(value.contract,['name','version'])||typeof value.contract.name!=='string'||!NAME.test(value.contract.name)||typeof value.contract.version!=='string'||value.contract.version.length>100||!(value.contract.version==='snapshot'||SEMVER.test(value.contract.version)))fail('contract_identity');
 if(!['3.0','3.1'].includes(value.zkir_version)||typeof value.description!=='string'||!value.description.trim()||value.description.length>2000)fail('publication_description');
 if(value.source!==null&&(!exact(value.source,['repository','revision'])||!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.source.repository)||!(value.source.revision===null||typeof value.source.revision==='string'&&/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value.source.revision))))fail('source_provenance');
 if(!exact(value.compiler,['version','runtime_version'])||typeof value.compiler.version!=='string'||typeof value.compiler.runtime_version!=='string'||value.compiler.version.length>80||value.compiler.runtime_version.length>80)fail('compiler_identity');
 if(!exact(value.integrity,['manifest_path','manifest_sha256'])||value.integrity.manifest_path!=='compiler/contract-manifest.json'||!HEX.test(value.integrity.manifest_sha256)||!FP.test(value.signing_fingerprint))fail('publication_integrity');
 if(!Array.isArray(value.files)||!value.files.length||value.files.length>FILE_COUNT)fail('file_inventory');
 const files=new Map();let total=0,last='';
 for(const f of value.files){if(!exact(f,['path','sha256','bytes'])||!safeFile(f.path)||f.path<=last||!HEX.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<0||f.bytes>FILE_LIMIT||!['compiler','contract','keys','zkir',...(v2&&value.source_package?['sources']:[])].includes(f.path.split('/')[0]))fail('file_inventory');files.set(f.path,f);last=f.path;total+=f.bytes;}
 if(total>TOTAL_LIMIT||!files.has('compiler/contract-manifest.json')||!files.has('compiler/contract-info.json')||files.get('compiler/contract-manifest.json').sha256!==value.integrity.manifest_sha256)fail('incomplete_inventory');
 for(const f of files.values())if((f.path==='compiler/contract-manifest.json'||f.path==='compiler/contract-info.json'||f.path.endsWith('.zkir'))&&f.bytes>COMPILER_JSON_LIMIT)fail('compiler_json_limit');
 if(v2&&value.source_package&&files.get('sources/source-manifest.json')?.sha256!==value.source_package.manifest_sha256)fail('source_manifest_missing');
 return files;
}
function flattenManifest(manifest){
 if(!manifest||manifest['manifest-version']!=='1')fail('compiler_manifest_schema');
 const files=new Map();
 function visit(node,prefix,depth){if(depth>6)fail('compiler_manifest_schema');for(const[k,v]of Object.entries(node)){
  if(k==='type')continue;const path=prefix?prefix+'/'+k:k;
  if(v&&typeof v==='object'&&!Array.isArray(v)&&v.type==='directory'){if(!safeFile(path))fail('compiler_manifest_path');visit(v,path,depth+1);}
  else if(v&&typeof v==='object'&&!Array.isArray(v)&&v.type==='file'){if(!exact(v,['type','size','hash'])||!safeFile(path)||!HEX.test(v.hash)||!Number.isSafeInteger(v.size)||v.size<0||v.size>FILE_LIMIT)fail('compiler_manifest_entry');files.set(path,{sha256:v.hash,bytes:v.size});}
  else if(prefix||!['manifest-version','compiler-version','compiler-commit','language-version','runtime-version'].includes(k)||typeof v!=='string')fail('compiler_manifest_schema');
 }}visit(manifest,'',0);return files;
}
export function validateCompiler(meta,manifestRaw,infoRaw){
 const files=validateMetadata(meta),manifest=strictJSON(manifestRaw),info=strictJSON(infoRaw),declared=flattenManifest(manifest);
 for(const [path,f]of declared){const listed=files.get(path);if(!listed||listed.sha256!==f.sha256||listed.bytes!==f.bytes)fail('compiler_inventory_mismatch');}
 if([...files.keys()].filter(p=>!p.startsWith('sources/')).length!==declared.size+1||declared.has('compiler/contract-manifest.json'))fail('compiler_inventory_mismatch');
 if(meta.compiler.version!==manifest['compiler-version']||meta.compiler.runtime_version!==manifest['runtime-version']||info['compiler-version']!==meta.compiler.version||info['runtime-version']!==meta.compiler.runtime_version)fail('compiler_version_mismatch');
 const circuits=Array.isArray(info.circuits)?info.circuits.filter(c=>c?.proof===true).map(c=>c.name):[];
 if(!circuits.length||new Set(circuits).size!==circuits.length||circuits.some(c=>!CIRCUIT.test(c)))fail('compiler_circuit_roster');
 for(const name of circuits)for(const path of [`keys/${name}.prover`,`keys/${name}.verifier`,`zkir/${name}.bzkir`,`zkir/${name}.zkir`])if(!declared.has(path))fail('incomplete_circuit');
 for(const path of files.keys())if((path.startsWith('keys/')||path.startsWith('zkir/'))&&!circuits.some(c=>[`keys/${c}.prover`,`keys/${c}.verifier`,`zkir/${c}.bzkir`,`zkir/${c}.zkir`].includes(path)))fail('unexpected_circuit_file');
 return {files,circuits};
}
export function validPackageURL(value){
 if(typeof value!=='string'||value.length>512||/[?#]|[^\x21-\x7e]|\\/.test(value))return false;
 let u;try{u=new URL(value);}catch{return false;}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!value.startsWith('https://'+u.hostname+'/'))return false;
 return ['npmjs.com','www.npmjs.com'].includes(u.hostname)?/^\/package\/(?:@[A-Za-z0-9_.-]+\/)?[A-Za-z0-9_.-]+(?:\/v\/[A-Za-z0-9_.+-]+)?\/?$/.test(u.pathname):u.hostname==='github.com'&&/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pkgs\/npm\/[A-Za-z0-9_.%+-]+\/?$/.test(u.pathname)&&!/%(?![0-9a-fA-F]{2})/.test(u.pathname);
}
export function validateSources(meta,raw){
 if(!meta.source_package){if(raw!==null)fail('unexpected_source_manifest');return;}
 const m=strictJSON(raw),sourceFiles=meta.files.filter(f=>f.path.startsWith('sources/')&&f.path!=='sources/source-manifest.json');
 if(!exact(m,['schema','roots','entrypoints','files','imports','resolution','compiler_version','omitted'])||m.schema!=='forge.sources/v1'||m.compiler_version!==meta.compiler.version)fail('source_manifest_schema');
 if(!Array.isArray(m.roots)||m.roots.length<1||m.roots.length>9||m.roots[0]!=='sources/project'||m.roots.some((r,i)=>i>0&&r!=='sources/imports/'+(i-1)))fail('source_roots');
 if(!Array.isArray(m.files)||m.files.length<1||m.files.length>128||m.files.length!==sourceFiles.length)fail('source_inventory');
 const names=new Set();let total=0;
 for(let i=0;i<m.files.length;i++){const f=m.files[i],expected=sourceFiles[i];if(!exact(f,['path','sha256','bytes'])||f.path!==expected.path||f.sha256!==expected.sha256||f.bytes!==expected.bytes||f.bytes>2*1024*1024||!m.roots.some(root=>f.path.startsWith(root+'/')))fail('source_inventory');names.add(f.path);total+=f.bytes;}
 if(total>16*1024*1024||!Array.isArray(m.entrypoints)||!m.entrypoints.length||m.entrypoints.length>128||new Set(m.entrypoints).size!==m.entrypoints.length||m.entrypoints.some(p=>!names.has(p)||!p.endsWith('.compact')))fail('source_entrypoints');
 if(!exact(m.resolution,['algorithm','complete'])||m.resolution.algorithm!=='compact-lexical-scan/v1'||typeof m.resolution.complete!=='boolean'||!Array.isArray(m.imports)||m.imports.length>1024)fail('source_resolution');
 for(const e of m.imports){if(!exact(e,['from','kind','specifier','status','target'])||!names.has(e.from)||!['import','include'].includes(e.kind)||typeof e.specifier!=='string'||!e.specifier.length||e.specifier.length>512||!['resolved','builtin','unresolved'].includes(e.status)||(e.status==='resolved'?!names.has(e.target):e.target!==null)||(e.status==='builtin'&&(e.kind!=='import'||e.specifier!=='CompactStandardLibrary')))fail('source_import');}
 if(m.resolution.complete!==!m.imports.some(e=>e.status==='unresolved')||!Array.isArray(m.omitted)||m.omitted.length>4096||m.omitted.some(p=>typeof p!=='string'||p.length>512))fail('source_resolution');
}
function decode(value,limit){if(typeof value!=='string'||value.length>Math.ceil(limit/3)*4||value.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))fail('invalid_encoding');const s=atob(value),b=new Uint8Array(s.length);if(b.length>limit)fail('body_limit');for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b;}
async function boundedJSONResponse(response,limit){if(!response.ok)fail('github_verification_unavailable',503);return strictJSON(await readBounded({body:response.body},limit,'GitHub identity'));}
async function githubJSON(path,env){let response;try{response=await fetch('https://api.github.com'+path,{headers:{accept:'application/vnd.github+json','user-agent':'Forge-publication-verifier',authorization:'Basic '+btoa(env.GITHUB_CLIENT_ID+':'+env.GITHUB_CLIENT_SECRET)},redirect:'manual',signal:AbortSignal.timeout(15000)});}catch{fail('github_verification_unavailable',503);}return {value:await boundedJSONResponse(response,512*1024),hasNext:/rel="next"/.test(response.headers.get('link')||'')};}
export async function publisherIdentity(id,env){if(!ID.test(id))fail('publisher_identity');const {value}=await githubJSON('/user/'+id,env);if(!Number.isSafeInteger(value.id)||String(value.id)!==id||!/^[A-Za-z0-9-]{1,39}$/.test(value.login||''))fail('publisher_identity');return {github_id:id,github_login:value.login};}
export async function verifyPublisher(meta,raw,signatureText,id,env){
 if(meta.publisher.github_id!==id)fail('publisher_mismatch',403);
 const identity=await publisherIdentity(id,env);if(meta.publisher.github_login!==identity.github_login)fail('publisher_login_changed',409);
 const keys=await githubJSON('/users/'+encodeURIComponent(identity.github_login)+'/gpg_keys?per_page=100',env);
 if(!Array.isArray(keys.value)||keys.value.length>100||keys.hasNext)fail('github_key_inventory_unavailable',503);
 if(typeof signatureText!=='string'||signatureText.length>16384)fail('invalid_signature');
 let signature;try{signature=await readSignature({armoredSignature:signatureText});}catch{fail('invalid_signature');}
 if(signature.packets.length!==1)fail('ambiguous_signature');
 for(const registered of keys.value){
  if(registered.revoked||registered.can_sign!==true||typeof registered.raw_key!=='string'||registered.raw_key.length>65536)continue;
  let key;try{key=await readKey({armoredKey:registered.raw_key});}catch{continue;}
  if(key.getFingerprint().toLowerCase()!==meta.signing_fingerprint)continue;
  try{
   const result=await verify({message:await createMessage({binary:raw}),signature,verificationKeys:key,date:new Date()});
   if(result.signatures.length!==1)fail('ambiguous_signature');await result.signatures[0].verified;
   const signing=await key.getSigningKey(result.signatures[0].keyID,new Date());
   return {schema:1,github_id:id,github_login:identity.github_login,primary_fingerprint:key.getFingerprint().toLowerCase(),signing_fingerprint:signing.getFingerprint().toLowerCase(),checked_at:new Date().toISOString(),method:'detached-openpgp-and-current-GitHub-registration',public_key:registered.raw_key};
  }catch{fail('invalid_signature',403);}
 }
 fail('signing_key_not_registered',403);
}
const storageKey=(id,path)=>'contract-publications/'+id+'/'+path;
async function objectBytes(env,id,f){let raw;try{raw=await readBounded(await env.ARTIFACTS.get(storageKey(id,f.path)),DIRECT_UPLOAD_LIMIT,f.path);}catch{fail('stored_file_unavailable',503);}if(raw.length!==f.bytes||await hash(raw)!==f.sha256)fail('stored_file_integrity',503);return raw;}
async function readyReceipt(env,id,f){
 const receipt=await query(env.DB,'SELECT * FROM contract_file_receipts WHERE publication_id=? AND path=?',id,f.path).first();
 const current=await env.ARTIFACTS.head(storageKey(id,f.path));
 if(!receipt||receipt.sha256!==f.sha256||receipt.bytes!==f.bytes||!current||current.size!==f.bytes||current.version!==receipt.r2_version||current.etag!==receipt.r2_etag)fail('upload_receipt_integrity',503);
 return {path:f.path,sha256:f.sha256,bytes:f.bytes};
}
async function putOnce(env,key,raw){
 const previous=await env.ARTIFACTS.get(key);
 if(previous){const b=await readBounded(previous,DIRECT_UPLOAD_LIMIT,'immutable object');if(b.length!==raw.length||await hash(b)!==await hash(raw))fail('immutable_object_conflict',409);return;}
 const result=await env.ARTIFACTS.put(key,raw,{onlyIf:{etagDoesNotMatch:'*'}});
 if(!result){const existing=await readBounded(await env.ARTIFACTS.get(key),DIRECT_UPLOAD_LIMIT,'immutable object');if(existing.length!==raw.length||await hash(existing)!==await hash(raw))fail('immutable_object_conflict',409);}
}
export function providerPath(meta,id){const base=`/${meta.publisher.github_id}/zkir-${meta.zkir_version}/${meta.contract.name}/${meta.contract.version}/`;return meta.contract.version==='snapshot'?base+id+'/':base;}
function summary(row,origin){const m=strictJSON(bytes(row.metadata));return {schema:1,id:row.id,state:row.state,contract:m.contract,publisher:m.publisher,zkir_version:m.zkir_version,description:m.description,circuit_count:row.circuit_count,published_at:row.published_at,base_url:origin+`/${m.publisher.github_id}/zkir-${m.zkir_version}/${m.contract.name}/${m.contract.version}/`,pinned_base_url:origin+providerPath(m,row.id),expected_manifest_hash:m.integrity.manifest_sha256,publication_url:origin+providerPath(m,row.id)+'publication.json',signature_url:origin+providerPath(m,row.id)+'publication.json.asc',verification_url:origin+providerPath(m,row.id)+'verification.json'};}
export async function listContracts(env,owner){const rows=(await query(env.DB,"SELECT * FROM contract_publications WHERE account_id=? AND state='published' ORDER BY published_at DESC,id LIMIT 50",owner).all()).results;return rows.map(row=>{const stored=JSON.parse(row.verification),verification=Object.fromEntries(['schema','github_id','github_login','primary_fingerprint','signing_fingerprint','checked_at','method'].map(key=>[key,stored[key]]));return {...summary(row,env.EXTERNAL_ORIGIN),metadata:strictJSON(bytes(row.metadata)),verification};});}
async function validKey(request,env,context){const who=await context.authorize();if(!who?.key)fail('publish_key_required',401);return who;}
async function draftRow(env,id,owner){return query(env.DB,'SELECT * FROM contract_publications WHERE id=? AND account_id=?',id,owner).first();}
async function draft(request,env,context){
 let who=await validKey(request,env,context);const wire=strictJSON(await readBounded({body:request.body},6*1024*1024,'publication request'));
 if(!exact(wire,['publication_b64','signature','compiler_manifest_b64','compiler_info_b64',...(Object.hasOwn(wire,'source_manifest_b64')?['source_manifest_b64']:[])]))fail('publication_request_schema');
 const raw=decode(wire.publication_b64,JSON_LIMIT),manifest=decode(wire.compiler_manifest_b64,COMPILER_JSON_LIMIT),info=decode(wire.compiler_info_b64,COMPILER_JSON_LIMIT),meta=strictJSON(raw),files=validateMetadata(meta),{circuits}=validateCompiler(meta,manifest,info);
 const sourceRaw=Object.hasOwn(wire,'source_manifest_b64')?decode(wire.source_manifest_b64,JSON_LIMIT):null;validateSources(meta,sourceRaw);
 if(sourceRaw&&(sourceRaw.length!==files.get('sources/source-manifest.json').bytes||await hash(sourceRaw)!==meta.source_package.manifest_sha256))fail('source_manifest_integrity');
 for(const [path,b]of [['compiler/contract-manifest.json',manifest],['compiler/contract-info.json',info]])if(b.length!==files.get(path).bytes||await hash(b)!==files.get(path).sha256)fail('compiler_metadata_integrity');
 const verification=await verifyPublisher(meta,raw,wire.signature,who.id,env),id=await hash(raw);
 who=await validKey(request,env,context);
 const existing=await draftRow(env,id,who.id);if(existing){await reserveStorage(env.DB,who,'contract',id,id,[...files.values()].reduce((n,f)=>n+f.bytes,0));if(existing.metadata!==decoder.decode(raw))fail('publication_identity_conflict',409);if(existing.state==='draft')await query(env.DB,"UPDATE contract_publications SET signature=?,verification=? WHERE id=? AND account_id=? AND state='draft'",wire.signature,JSON.stringify(verification),id,who.id).run();return json(200,summary(existing,env.EXTERNAL_ORIGIN));}
 const admission=query(env.DB,"INSERT INTO contract_publications(id,account_id,name,version,zkir_version,metadata,signature,verification,state,circuit_count,created_at,published_at) SELECT ?,?,?,?,?,?,?,?,'draft',?,?,NULL WHERE EXISTS(SELECT 1 FROM api_keys WHERE id=? AND account_id=? AND revoked_at IS NULL AND expires_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)) AND (SELECT count(*) FROM contract_publications WHERE account_id=? AND state='draft')<32 AND EXISTS(SELECT 1 FROM storage_reservations WHERE kind='contract' AND object_id=? AND account_id=? AND binding=? AND bytes=?) ON CONFLICT(id) DO NOTHING",id,who.id,meta.contract.name,meta.contract.version,meta.zkir_version,decoder.decode(raw),wire.signature,JSON.stringify(verification),circuits.length,Date.now(),who.key,who.id,who.id,id,who.id,id,[...files.values()].reduce((n,f)=>n+f.bytes,0));
 await reserveStorage(env.DB,who,'contract',id,id,[...files.values()].reduce((n,f)=>n+f.bytes,0),admission);
 const row=await draftRow(env,id,who.id);if(!row)fail('draft_limit_or_key_invalid',409);
 await putOnce(env,storageKey(id,'compiler/contract-manifest.json'),manifest);await putOnce(env,storageKey(id,'compiler/contract-info.json'),info);if(sourceRaw)await putOnce(env,storageKey(id,'sources/source-manifest.json'),sourceRaw);
 return json(201,summary(row,env.EXTERNAL_ORIGIN));
}
async function upload(request,env,context,id,path){
 let who=await validKey(request,env,context),row=await draftRow(env,id,who.id);if(!row)fail('not_found',404);
 const meta=strictJSON(bytes(row.metadata)),files=validateMetadata(meta),f=files.get(path);if(!f)fail('file_not_declared',404);
 await requireStorage(env.DB,'contract',id,who.id,id,[...files.values()].reduce((n,f)=>n+f.bytes,0));
 if(f.bytes>DIRECT_UPLOAD_LIMIT)fail('multipart_upload_required',413);
 const raw=await readBounded({body:request.body},Math.min(DIRECT_UPLOAD_LIMIT,f.bytes),path);if(raw.length!==f.bytes||await hash(raw)!==f.sha256)fail('file_integrity');
 if(path.endsWith('.zkir')){const v=strictJSON(raw);if(!exact(v.version,['major','minor'])||v.version.major!==3||!Number.isInteger(v.version.minor)||!['3.0','3.1'].includes('3.'+v.version.minor)||'3.'+v.version.minor!==meta.zkir_version)fail('zkir_version_mismatch');}
 who=await validKey(request,env,context);await putOnce(env,storageKey(id,path),raw);
 const observed=await env.ARTIFACTS.get(storageKey(id,path));if(!observed||!observed.version||!observed.etag)fail('upload_readback_unavailable',503);
 const checked=await readBounded(observed,DIRECT_UPLOAD_LIMIT,path);if(checked.length!==f.bytes||await hash(checked)!==f.sha256)fail('upload_readback_integrity',503);
 await query(env.DB,'INSERT INTO contract_file_receipts(publication_id,path,sha256,bytes,r2_version,r2_etag) VALUES(?,?,?,?,?,?) ON CONFLICT(publication_id,path) DO NOTHING',id,path,f.sha256,f.bytes,observed.version,observed.etag).run();
 const receipt=await query(env.DB,'SELECT * FROM contract_file_receipts WHERE publication_id=? AND path=?',id,path).first();
 if(!receipt||receipt.sha256!==f.sha256||receipt.bytes!==f.bytes||receipt.r2_version!==observed.version||receipt.r2_etag!==observed.etag)fail('upload_receipt_conflict',409);
 return json(200,{path,sha256:f.sha256,bytes:f.bytes});
}
async function commit(request,env,context,id){
 let who=await validKey(request,env,context),row=await draftRow(env,id,who.id);if(!row)fail('not_found',404);
 const raw=bytes(row.metadata),meta=strictJSON(raw),files=validateMetadata(meta);
 await requireStorage(env.DB,'contract',id,who.id,id,[...files.values()].reduce((n,f)=>n+f.bytes,0));
 if(row.state==='published'&&meta.contract.version!=='snapshot')return json(200,summary(row,env.EXTERNAL_ORIGIN));
 const verification=await verifyPublisher(meta,raw,row.signature,who.id,env);
 const manifest=await objectBytes(env,id,files.get('compiler/contract-manifest.json')),info=await objectBytes(env,id,files.get('compiler/contract-info.json'));
 validateCompiler(meta,manifest,info);
 validateSources(meta,meta.source_package?await objectBytes(env,id,files.get('sources/source-manifest.json')):null);
 const receiptRows=(await query(env.DB,'SELECT * FROM contract_file_receipts WHERE publication_id=?',id).all()).results;
 const receipts=new Map(receiptRows.map(r=>[r.path,r]));
 if(receipts.size!==files.size)fail('incomplete_publication',409);
 const inventory=[...files.values()];
 for(let index=0;index<inventory.length;index+=4)await Promise.all(inventory.slice(index,index+4).map(async f=>{
  const r=receipts.get(f.path);if(!r||r.sha256!==f.sha256||r.bytes!==f.bytes)fail('upload_receipt_integrity',409);
  const current=await env.ARTIFACTS.head(storageKey(id,f.path));
  if(!current||current.version!==r.r2_version||current.etag!==r.r2_etag||current.size!==r.bytes)fail('staged_object_changed',409);
 }));
 who=await validKey(request,env,context);
 const now=Date.now(),version=meta.contract.version;
 const live="EXISTS(SELECT 1 FROM api_keys WHERE id=? AND account_id=? AND revoked_at IS NULL AND expires_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER))";
 const aliasSQL=version==='snapshot'?`INSERT INTO contract_aliases(account_id,zkir_version,name,version,publication_id) SELECT ?,?,?,?,? WHERE ${live} ON CONFLICT(account_id,zkir_version,name,version) DO UPDATE SET publication_id=excluded.publication_id`:`INSERT INTO contract_aliases(account_id,zkir_version,name,version,publication_id) SELECT ?,?,?,?,? WHERE ${live} ON CONFLICT(account_id,zkir_version,name,version) DO NOTHING`;
 const admitted=await env.DB.batch([
  query(env.DB,aliasSQL,who.id,meta.zkir_version,meta.contract.name,version,id,who.key,who.id),
  query(env.DB,`UPDATE contract_publications SET state='published',signature=?,verification=?,published_at=COALESCE(published_at,?) WHERE id=? AND account_id=? AND changes()=1 AND state='draft' AND EXISTS(SELECT 1 FROM contract_aliases WHERE account_id=? AND zkir_version=? AND name=? AND version=? AND publication_id=?)`,row.signature,JSON.stringify(verification),now,id,who.id,who.id,meta.zkir_version,meta.contract.name,version,id)
 ]);
 if(version==='snapshot'&&admitted[0].meta.changes!==1)fail('snapshot_admission_refused',409);
 row=await draftRow(env,id,who.id);if(row.state!=='published')fail('release_conflict_or_key_invalid',409);return json(201,summary(row,env.EXTERNAL_ORIGIN));
}
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, HEAD, OPTIONS','access-control-allow-headers':'Range, If-Range','access-control-expose-headers':'ETag, Content-Length, Content-Type, Content-Range, Accept-Ranges','cross-origin-resource-policy':'cross-origin'};
function publicReply(request,status,body,headers={}){return new Response(request.method==='HEAD'?null:body,{status,headers:{...cors,'cache-control':'no-store',...headers}});}
async function publicRead(request,env,id,path,mutable=false){
 const row=await query(env.DB,"SELECT * FROM contract_publications WHERE id=? AND state='published'",id).first();if(!row)return publicReply(request,404,'Not found');
 if(request.method==='OPTIONS')return publicReply(request,204,null);
 const meta=strictJSON(bytes(row.metadata)),files=validateMetadata(meta);let raw,type='application/octet-stream';
 if(path==='publication.json'){raw=bytes(row.metadata);type='application/json;charset=utf-8';}
 else if(path==='publication.json.asc'){raw=bytes(row.signature);type='application/pgp-signature';}
 else if(path==='signing-key.asc'){raw=bytes(JSON.parse(row.verification).public_key);type='application/pgp-keys';}
 else if(path==='verification.json'){const v=JSON.parse(row.verification);delete v.public_key;raw=bytes(JSON.stringify(v));type='application/json;charset=utf-8';}
 else {const f=files.get(path);if(!f)return publicReply(request,404,'Not found');if(path.endsWith('.json'))type='application/json;charset=utf-8';
  if(f.bytes>DIRECT_UPLOAD_LIMIT){
   const receipt=await query(env.DB,'SELECT * FROM contract_file_receipts WHERE publication_id=? AND path=?',id,path).first();
   if(!receipt||receipt.bytes!==f.bytes||receipt.sha256!==f.sha256)fail('stored_file_integrity',503);
   let range;
   if(request.method==='GET'&&request.headers.has('range')&&(!request.headers.has('if-range')||request.headers.get('if-range')==='"'+f.sha256+'"')){
    const m=/^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range'));if(!m||!m[1]&&!m[2])return publicReply(request,416,null,{'content-range':'bytes */'+f.bytes});
    const start=m[1]?Number(m[1]):Math.max(0,f.bytes-Number(m[2])),end=m[1]?(m[2]?Math.min(Number(m[2]),f.bytes-1):f.bytes-1):f.bytes-1;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||start>=f.bytes)return publicReply(request,416,null,{'content-range':'bytes */'+f.bytes});range={offset:start,length:end-start+1};
   }
   const object=request.method==='HEAD'?await env.ARTIFACTS.head(storageKey(id,path)):await env.ARTIFACTS.get(storageKey(id,path),range?{range}:undefined);
   if(!object||object.size!==f.bytes||object.version!==receipt.r2_version||object.etag!==receipt.r2_etag){if(object?.body)await object.body.cancel().catch(()=>{});fail('stored_file_integrity',503);}
   return publicReply(request,range?206:200,request.method==='HEAD'?null:object.body,{'content-type':type,'content-length':String(range?.length??f.bytes),'accept-ranges':'bytes',etag:'"'+f.sha256+'"',...(range?{'content-range':`bytes ${range.offset}-${range.offset+range.length-1}/${f.bytes}`}:{ }),'cache-control':mutable?'no-store':'public, max-age=31536000, immutable'});
  }
  raw=await objectBytes(env,id,f);
 }
 const digest=await hash(raw);return publicReply(request,200,raw,{'content-type':type,'content-length':String(raw.length),etag:'"'+digest+'"','cache-control':mutable?'no-store':'public, max-age=31536000, immutable'});
}
async function route(request,env,context){
 const url=new URL(request.url),path=url.pathname;
 if(path==='/v1/storage'&&request.method==='GET'){if(!context.who)fail('unauthorized',401);return json(200,{schema:1,...await storageUsage(env.DB,context.who.id),metric:'retained-artifact-inventory-bytes'});}
 if(path==='/v1/account'&&request.method==='GET'){if(!context.who)fail('unauthorized',401);return json(200,{schema:1,publisher:await publisherIdentity(context.who.id,env)});}
 if(path.includes('/uploads')){const response=await multipartRoute(request,env,context,{fail,json,strictJSON,safeFile,validKey,draftRow,validateMetadata,requireStorage,storageKey,readyReceipt});if(response)return response;}
 if(path==='/v1/contracts'){
  if(request.method==='POST')return draft(request,env,context);
  if(request.method==='GET'){if(!context.who)fail('unauthorized',401);return json(200,{schema:1,publications:(await listContracts(env,context.who.id)).map(({metadata,...s})=>s)});}
 }
 let match=/^\/v1\/contracts\/([0-9a-f]{64})(?:\/(commit|files\/(.+)))?$/.exec(path);
 if(match){const id=match[1];if(request.method==='POST'&&match[2]==='commit')return commit(request,env,context,id);if(request.method==='PUT'&&match[3]){let name;try{name=decodeURIComponent(match[3]);}catch{fail('file_path');}if(!safeFile(name))fail('file_path');return upload(request,env,context,id,name);}if(request.method==='GET'&&!match[2]){if(!context.who)fail('unauthorized',401);const row=await draftRow(env,id,context.who.id);return row?json(200,summary(row,env.EXTERNAL_ORIGIN)):json(404,{error:'not_found'});}}
 if(!['GET','HEAD','OPTIONS'].includes(request.method))return null;
 match=/^\/p\/([0-9a-f]{64})\/(.*)$/.exec(path);if(match)return publicRead(request,env,match[1],decodeURIComponent(match[2]));
 match=/^\/([1-9]\d{0,19})\/zkir-(3\.[01])\/([a-z0-9-]{1,64})\/([^/]+)\/(.*)$/.exec(path);
 if(!match)return null;const[,owner,zkir,name,version,rest]=match;
 if(version!=='snapshot'&&!SEMVER.test(version))return publicReply(request,404,'Not found');
 if(version==='snapshot'&&rest==='latest.json'){
  const row=await query(env.DB,"SELECT p.* FROM contract_aliases a JOIN contract_publications p ON p.id=a.publication_id WHERE a.account_id=? AND a.zkir_version=? AND a.name=? AND a.version='snapshot' AND p.state='published'",owner,zkir,name).first();
  if(!row)return publicReply(request,404,'Not found');if(request.method==='OPTIONS')return publicReply(request,204,null);
  return publicReply(request,200,JSON.stringify(summary(row,env.EXTERNAL_ORIGIN)),{'content-type':'application/json;charset=utf-8','cache-control':'no-store'});
 }
 let row,file=rest;
 if(version==='snapshot'){
  const m=/^([0-9a-f]{64})\/(.*)$/.exec(rest);
  if(!m){row=await query(env.DB,"SELECT p.* FROM contract_aliases a JOIN contract_publications p ON p.id=a.publication_id WHERE a.account_id=? AND a.zkir_version=? AND a.name=? AND a.version='snapshot' AND p.state='published'",owner,zkir,name).first();return row?publicRead(request,env,row.id,decodeURIComponent(rest),true):publicReply(request,404,'Not found');}
  row=await query(env.DB,"SELECT * FROM contract_publications WHERE id=? AND account_id=? AND zkir_version=? AND name=? AND version='snapshot' AND state='published'",m[1],owner,zkir,name).first();file=m[2];
 }else row=await query(env.DB,"SELECT p.* FROM contract_aliases a JOIN contract_publications p ON p.id=a.publication_id WHERE a.account_id=? AND a.zkir_version=? AND a.name=? AND a.version=? AND p.state='published'",owner,zkir,name,version).first();
 if(!row)return publicReply(request,404,'Not found');return publicRead(request,env,row.id,decodeURIComponent(file));
}
export async function handleContracts(request,env,context){try{return await route(request,env,context);}catch(error){const status=error instanceof ContractError||error instanceof StorageError?error.status:400;const response=json(status,{error:error instanceof ContractError||error instanceof StorageError?error.message:'publication_request_rejected',...(error instanceof StorageError?error.details:{})});if(request.method==='GET'||request.method==='HEAD'||request.method==='OPTIONS')for(const[k,v]of Object.entries(cors))response.headers.set(k,v);return request.method==='HEAD'?new Response(null,{status:response.status,headers:response.headers}):response;}}
