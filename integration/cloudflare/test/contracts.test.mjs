import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {generateKey,readKey,readPrivateKey,readSignature,createMessage,sign,verify} from 'openpgp';
import {Miniflare} from 'miniflare';
import {handleContracts,listContracts} from '../contracts.mjs';
import plainWorker from '../worker.mjs';
const origin='https://zkir.download',owner='102033808',token='fk_0123456789ab_'+'a'.repeat(43),auth={authorization:'Bearer '+token};
const sha=b=>createHash('sha256').update(b).digest('hex'),enc=s=>Buffer.from(s);
const pair=await generateKey({type:'rsa',rsaBits:2048,userIDs:[{name:'Owner synthetic test'}],format:'armored'});
const privateKey=await readPrivateKey({armoredKey:pair.privateKey}),fingerprint=(await readKey({armoredKey:pair.publicKey})).getFingerprint();
const worker=await fs.readFile(new URL('../.cloudflare/output/v1/workers/default/bundle/index.js',import.meta.url),'utf8');
async function fixture(){
 const provider={id:Number(owner),login:'Owner',requests:[],redirect:false,keys:[{can_sign:true,revoked:false,raw_key:pair.publicKey}]};
 const mf=new Miniflare({cf:false,enableDevRegistry:false,telemetry:{enabled:false},unsafeLocalExplorer:false,unsafeObservability:false,workers:[{config:{name:'contract-test',compatibilityDate:'2026-12-15',manifest:{mainModule:'worker.mjs',modulesRoot:fileURLToPath(new URL('../',import.meta.url)),modules:{'worker.mjs':{type:'esm',contents:worker}}},env:{DB:{type:'d1',name:'test-contract-db'},ARTIFACTS:{type:'r2',name:'test-contract-files'},EXTERNAL_ORIGIN:{type:'text',value:origin},OWNER_GITHUB_ID:{type:'text',value:owner},SERVER_SECRET:{type:'text',value:'synthetic-secret-'.repeat(4)},GITHUB_CLIENT_ID:{type:'text',value:'synthetic-client'},GITHUB_CLIENT_SECRET:{type:'text',value:'synthetic-secret'}}},dev:{outboundService:{type:'fetcher',handler:async req=>{
  provider.requests.push(req.url);const u=new URL(req.url);assert.equal(u.origin,'https://api.github.com');assert.equal(req.headers.get('authorization'),'Basic '+Buffer.from('synthetic-client:synthetic-secret').toString('base64'));if(provider.redirect)return new Response(null,{status:302,headers:{location:'https://example.invalid/credential-trap'}});
  if(u.pathname==='/user/'+owner)return Response.json({id:provider.id,login:provider.login});
  assert.equal(u.pathname,'/users/'+provider.login+'/gpg_keys');return Response.json(provider.keys);
 }}}}]});
 const db=await mf.getD1Database('DB'),bucket=await mf.getR2Bucket('ARTIFACTS');
 for(const sql of (await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 await db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(owner,'Owner',Date.now()).run();
 await db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('0123456789ab',owner,sha(token),'Test','publish status',Date.now()+3600000,Date.now()).run();
 return {mf,db,bucket,provider,fetch:(path,init={})=>mf.dispatchFetch(origin+path,{redirect:'manual',...init})};
}
async function publication({version='1.0.0',name='example',description='Synthetic protocol test; not real proving keys.',files:given,minor=1}={}){
 const files=given||new Map([
  ['keys/alpha.prover',enc('synthetic-prover')],['keys/alpha.verifier',enc('synthetic-verifier')],['zkir/alpha.bzkir',enc('synthetic-binary-ir')],['zkir/alpha.zkir',enc(JSON.stringify({version:{major:3,minor}}))]
 ]);
 if(!given){
  const info={'compiler-version':'0.37.0','runtime-version':'0.22.0',circuits:[{name:'alpha',proof:true}]};files.set('compiler/contract-info.json',enc(JSON.stringify(info)));
  const manifest={'manifest-version':'1','compiler-version':'0.37.0','runtime-version':'0.22.0'};
  for(const [path,b]of files){const [dir,file]=path.split('/');manifest[dir]??={type:'directory'};manifest[dir][file]={type:'file',size:b.length,hash:sha(b)};}
  files.set('compiler/contract-manifest.json',enc(JSON.stringify(manifest)));
 }
 const compiler=JSON.parse(files.get('compiler/contract-manifest.json'));
 const meta={schema:'forge.publication/v1',publisher:{github_id:owner,github_login:'Owner'},contract:{name,version},zkir_version:'3.1',description,source:null,compiler:{version:compiler['compiler-version'],runtime_version:compiler['runtime-version']},integrity:{manifest_path:'compiler/contract-manifest.json',manifest_sha256:sha(files.get('compiler/contract-manifest.json'))},files:[...files].sort(([a],[b])=>a<b?-1:1).map(([path,b])=>({path,sha256:sha(b),bytes:b.length})),signing_fingerprint:fingerprint};
 const raw=enc(JSON.stringify(meta)),signature=await sign({message:await createMessage({binary:raw}),signingKeys:privateKey,detached:true});
 return {meta,raw,id:sha(raw),signature,files,payload:{publication_b64:raw.toString('base64'),signature,compiler_manifest_b64:files.get('compiler/contract-manifest.json').toString('base64'),compiler_info_b64:files.get('compiler/contract-info.json').toString('base64')}};
}
async function admit(f,p){const r=await f.fetch('/v1/contracts',{method:'POST',headers:{...auth,'content-type':'application/json'},body:JSON.stringify(p.payload)});return {response:r,value:await r.json()};}
async function upload(f,p,skip){for(const [path,b]of p.files){if(path===skip)continue;const r=await f.fetch('/v1/contracts/'+p.id+'/files/'+path,{method:'PUT',headers:auth,body:b});assert.equal(r.status,200,JSON.stringify(await r.json()));}}
async function commit(f,p){return f.fetch('/v1/contracts/'+p.id+'/commit',{method:'POST',headers:auth});}

async function alteredPublication(path,raw){
 const original=await publication(),files=original.files;files.set(path,raw);
 const manifest=JSON.parse(files.get('compiler/contract-manifest.json'));const [dir,name]=path.split('/');manifest[dir][name]={type:'file',size:raw.length,hash:sha(raw)};files.set('compiler/contract-manifest.json',enc(JSON.stringify(manifest)));
 return publication({files});
}
async function startUpload(f,p,path){
 const response=await f.fetch('/v1/contracts/'+p.id+'/uploads',{method:'POST',headers:{...auth,'content-type':'application/json'},body:JSON.stringify({path})});const state=await response.json();assert.equal(response.status,200,JSON.stringify(state));return state;
}
async function partUpload(f,p,state,number,raw,headers={}){return f.fetch('/v1/contracts/'+p.id+'/uploads/'+state.id+'/parts/'+number,{method:'PUT',headers:{...auth,'x-forge-sha256':sha(raw),...headers},body:raw});}
async function finishUpload(f,p,state){return f.fetch('/v1/contracts/'+p.id+'/uploads/'+state.id+'/complete',{method:'POST',headers:auth});}

test('compiler JSON accepts two MiB independently while publication metadata stays small',async()=>{
 const f=await fixture();try{
  const base={'compiler-version':'0.37.0','runtime-version':'0.22.0',circuits:[{name:'alpha',proof:true}],padding:''};const overhead=Buffer.byteLength(JSON.stringify(base));base.padding='x'.repeat(2*1024*1024-overhead);
  const raw=enc(JSON.stringify(base));assert.equal(raw.length,2*1024*1024);const p=await alteredPublication('compiler/contract-info.json',raw);assert.equal((await admit(f,p)).response.status,201);
  const over=await alteredPublication('compiler/contract-info.json',Buffer.concat([raw,enc(' ')]));assert.equal((await admit(f,over)).response.status,400);
  const oversized={...p,payload:{...p.payload,publication_b64:Buffer.alloc(128*1024+1,32).toString('base64')}};assert.equal((await admit(f,oversized)).response.status,400);
 }finally{await f.mf.dispose();}
});
test('multipart verifies large file, preserves replay, streams full/range/HEAD and refuses replaced versions',async()=>{
 const f=await fixture();try{
  const path='keys/alpha.prover',raw=Buffer.alloc(33*1024*1024+123,73),p=await alteredPublication(path,raw);assert.equal((await admit(f,p)).response.status,201);
  let state=await startUpload(f,p,path);assert.equal(state.state,'open');assert.ok(!Object.hasOwn(state,'upload_id'));assert.ok(!Object.hasOwn(state,'staging_key'));
  assert.equal((await finishUpload(f,p,state)).status,409);
  for(let offset=0,number=1;offset<raw.length;offset+=8*1024*1024,number++){
   const block=raw.subarray(offset,offset+8*1024*1024),response=await partUpload(f,p,state,number,block);assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
   if(number===1){assert.equal((await partUpload(f,p,state,1,block)).status,200);const changed=Buffer.from(block);changed[0]^=1;assert.equal((await partUpload(f,p,state,1,changed)).status,409);}
  }
  state=await startUpload(f,p,path);assert.equal(state.parts.length,5);
  const completed=await finishUpload(f,p,state);assert.equal(completed.status,200,JSON.stringify(await completed.clone().json()));assert.deepEqual(await completed.json(),{path,sha256:sha(raw),bytes:raw.length});
  assert.equal((await finishUpload(f,p,state)).status,200);assert.equal((await startUpload(f,p,path)).state,'ready');
  for(const [name,data]of p.files)if(name!==path){const r=await f.fetch('/v1/contracts/'+p.id+'/files/'+name,{method:'PUT',headers:auth,body:data});assert.equal(r.status,200);}
  assert.equal((await commit(f,p)).status,201);
  const base='/p/'+p.id+'/'+path,head=await f.fetch(base,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(raw.length));assert.equal(await head.text(),'');
  const partial=await f.fetch(base,{headers:{range:'bytes=123-456'}});assert.equal(partial.status,206);assert.equal(partial.headers.get('content-range'),`bytes 123-456/${raw.length}`);assert.deepEqual(Buffer.from(await partial.arrayBuffer()),raw.subarray(123,457));
  assert.equal((await f.fetch(base,{headers:{range:'bytes=99999999999-'}})).status,416);
  const full=await f.fetch(base);assert.equal(full.status,200);assert.equal(sha(Buffer.from(await full.arrayBuffer())),sha(raw));assert.equal(full.headers.get('etag'),'"'+sha(raw)+'"');
  const session=await f.db.prepare('SELECT * FROM contract_upload_sessions WHERE id=?').bind(state.id).first();assert.equal(session.cleanup_pending,0);assert.equal(await f.bucket.head(session.staging_key),null);
  await f.bucket.put('contract-publications/'+p.id+'/'+path,raw);assert.equal((await f.fetch(base)).status,503);
 }finally{await f.mf.dispose();}
});
test('multipart authority, corruption, active staging bounds and abort never expose incomplete files',async()=>{
 const f=await fixture();try{
  const raw=Buffer.alloc(17*1024*1024+1,75),path='keys/alpha.prover',p=await alteredPublication(path,raw);await admit(f,p);const state=await startUpload(f,p,path);
  const first=raw.subarray(0,8*1024*1024);assert.equal((await partUpload(f,p,state,1,first.subarray(1))).status,400);
  const wrong=Buffer.from(first);wrong[0]^=1;assert.equal((await partUpload(f,p,state,1,wrong)).status,200);
  for(let offset=8*1024*1024,n=2;offset<raw.length;offset+=8*1024*1024,n++)assert.equal((await partUpload(f,p,state,n,raw.subarray(offset,offset+8*1024*1024))).status,200);
  assert.notEqual((await finishUpload(f,p,state)).status,200);assert.equal(await f.bucket.head('contract-publications/'+p.id+'/'+path),null);assert.equal((await f.fetch('/p/'+p.id+'/'+path)).status,404);
  await f.db.prepare('UPDATE api_keys SET revoked_at=?').bind(Date.now()).run();assert.equal((await finishUpload(f,p,state)).status,401);
  assert.equal((await f.db.prepare('SELECT state FROM contract_upload_sessions WHERE id=?').bind(state.id).first()).state,'completing');assert.ok(await f.bucket.head('contract-upload-staging/'+state.id+'/'+sha(raw)));
  await f.db.prepare('UPDATE api_keys SET revoked_at=NULL').run();const abort=await f.fetch('/v1/contracts/'+p.id+'/uploads/'+state.id+'/abort',{method:'POST',headers:auth});assert.equal(abort.status,200);
  assert.equal((await f.db.prepare('SELECT count(*) n FROM storage_reservations WHERE object_id=?').bind(p.id).first()).n,1);assert.equal(await f.bucket.head('contract-publications/'+p.id+'/'+path),null);
  assert.notEqual((await startUpload(f,p,path)).id,state.id);
 }finally{await f.mf.dispose();}
});
test('multipart session isolation, finite active admission and concurrent identical part identity',async()=>{
 const f=await fixture();try{
  const raw=Buffer.alloc(17*1024*1024+1,76),path='keys/alpha.prover',p=await alteredPublication(path,raw);await admit(f,p);const state=await startUpload(f,p,path);
  const other='828504',foreign='fk_'+'b'.repeat(12)+'_'+'c'.repeat(43),foreignAuth={authorization:'Bearer '+foreign};
  await f.db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(other,'Other',Date.now()).run();await f.db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('b'.repeat(12),other,sha(foreign),'Other','publish status',Date.now()+3600000,Date.now()).run();
  const foreignUsage=await(await f.fetch('/v1/storage',{headers:foreignAuth})).json();assert.equal(foreignUsage.limit_bytes,50_000_000_000);assert.equal(foreignUsage.used_bytes,0);
  const base='/v1/contracts/'+p.id+'/uploads/'+state.id;
  for(const [method,suffix]of [['GET',''],['POST','/abort'],['PUT','/parts/1']])assert.equal((await f.fetch(base+suffix,{method,headers:foreignAuth,body:method==='GET'?undefined:enc('foreign')})).status,404);
  assert.equal((await f.db.prepare('SELECT count(*) n FROM contract_upload_parts').first()).n,0);
  const first=raw.subarray(0,8*1024*1024),responses=await Promise.all([partUpload(f,p,state,1,first),partUpload(f,p,state,1,first)]);assert.ok(responses.some(r=>r.status===200));assert.ok(responses.every(r=>[200,409].includes(r.status)));
  for(let offset=8*1024*1024,n=2;offset<raw.length;offset+=8*1024*1024,n++)assert.equal((await partUpload(f,p,state,n,raw.subarray(offset,offset+8*1024*1024))).status,200);
  assert.equal((await finishUpload(f,p,state)).status,200);assert.equal((await f.fetch(base+'/abort',{method:'POST',headers:auth})).status,409);
  for(let i=0;i<4;i++){
   const next=await publication({name:'staging-'+i,files:p.files});await admit(f,next);await startUpload(f,next,path);
  }
  const last=await publication({name:'staging-limit',files:p.files});await admit(f,last);const refused=await f.fetch('/v1/contracts/'+last.id+'/uploads',{method:'POST',headers:{...auth,'content-type':'application/json'},body:JSON.stringify({path})});assert.equal(refused.status,429);assert.equal((await refused.json()).error,'upload_session_limit');
 }finally{await f.mf.dispose();}
});
test('multipart SQL admission cannot dispatch after key revocation during part or complete admission',{timeout:20000},async()=>{
 for(const phase of ['part','complete']){
  const f=await fixture();let resume;try{
   const raw=Buffer.alloc(17*1024*1024+1,77),path='keys/alpha.prover',p=await alteredPublication(path,raw);await admit(f,p);const state=await startUpload(f,p,path);
   if(phase==='complete')for(let offset=0,n=1;offset<raw.length;offset+=8*1024*1024,n++)assert.equal((await partUpload(f,p,state,n,raw.subarray(offset,offset+8*1024*1024))).status,200);
   let entered;const atSQL=new Promise(r=>entered=r),continueSQL=new Promise(r=>resume=r);const pattern=phase==='part'?/^INSERT INTO contract_upload_parts/:/^UPDATE contract_upload_sessions SET state='completing'/;
   const wrap=(statement,sql)=>new Proxy(statement,{get(target,key){if(key==='bind')return(...args)=>wrap(target.bind(...args),sql);if(key==='run'&&pattern.test(sql))return async()=>{entered();await continueSQL;return target.run();};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
   let dispatched=0;const bucket=new Proxy(f.bucket,{get(target,key){if(key==='resumeMultipartUpload')return()=>{dispatched++;throw Error('must not dispatch after denied admission');};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
   const env={DB:{prepare(sql){return wrap(f.db.prepare(sql),sql);}},ARTIFACTS:bucket,EXTERNAL_ORIGIN:origin,OWNER_GITHUB_ID:owner,GITHUB_CLIENT_ID:'synthetic',GITHUB_CLIENT_SECRET:'synthetic',SERVER_SECRET:'synthetic-server-secret-'.repeat(3)};
   const body=phase==='part'?raw.subarray(0,8*1024*1024):undefined,suffix=phase==='part'?'/parts/1':'/complete';
   const pending=plainWorker.fetch(new Request(origin+'/v1/contracts/'+p.id+'/uploads/'+state.id+suffix,{method:phase==='part'?'PUT':'POST',headers:{...auth,...(body?{'x-forge-sha256':sha(body)}:{})},body}),env);
   await Promise.race([atSQL,pending.then(async response=>{throw Error('request finished before '+phase+' SQL barrier: '+response.status+' '+await response.text());})]);await f.db.prepare('UPDATE api_keys SET revoked_at=?').bind(Date.now()).run();resume();const response=await pending;assert.equal(response.status,401);assert.equal(dispatched,0);assert.equal(await f.bucket.head('contract-publications/'+p.id+'/'+path),null);
  }finally{resume?.();await f.mf.dispose();}
 }
});

test('abort retains unresolved completion debt, including a stale open read',{timeout:20000},async()=>{
 for(const stale of [false,true]){
  const f=await fixture();let resume;try{
   const raw=Buffer.alloc(17*1024*1024+1,78),path='keys/alpha.prover',p=await alteredPublication(path,raw);await admit(f,p);const state=await startUpload(f,p,path);
   for(let offset=0,n=1;offset<raw.length;offset+=8*1024*1024,n++)assert.equal((await partUpload(f,p,state,n,raw.subarray(offset,offset+8*1024*1024))).status,200);
   let entered;const atSQL=new Promise(r=>entered=r),continueSQL=new Promise(r=>resume=r);
   const wrap=(statement,sql)=>new Proxy(statement,{get(target,key){if(key==='bind')return(...args)=>wrap(target.bind(...args),sql);if(key==='run'&&/^UPDATE contract_upload_sessions SET state='aborted'/.test(sql))return async()=>{entered();await continueSQL;return target.run();};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
   let storageWrites=0;const bucket=new Proxy(f.bucket,{get(target,key){if(['delete','resumeMultipartUpload'].includes(key))return()=>{storageWrites++;throw Error('unresolved completion must not be cleaned');};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
   const env={DB:{prepare(sql){return wrap(f.db.prepare(sql),sql);}},ARTIFACTS:bucket,EXTERNAL_ORIGIN:origin,OWNER_GITHUB_ID:owner,GITHUB_CLIENT_ID:'synthetic',GITHUB_CLIENT_SECRET:'synthetic',SERVER_SECRET:'synthetic-server-secret-'.repeat(3)};
   if(!stale)await f.db.prepare("UPDATE contract_upload_sessions SET state='completing' WHERE id=?").bind(state.id).run();
   const pending=plainWorker.fetch(new Request(origin+'/v1/contracts/'+p.id+'/uploads/'+state.id+'/abort',{method:'POST',headers:auth}),env);
   if(stale){await Promise.race([atSQL,pending.then(r=>{throw Error('abort finished before barrier '+r.status);})]);await f.db.prepare("UPDATE contract_upload_sessions SET state='completing' WHERE id=?").bind(state.id).run();resume();}
   assert.equal((await pending).status,409);assert.equal(storageWrites,0);
   const retained=await f.db.prepare('SELECT state,cleanup_pending FROM contract_upload_sessions WHERE id=?').bind(state.id).first();assert.equal(retained.state,'completing');assert.equal(retained.cleanup_pending,1);assert.equal((await startUpload(f,p,path)).id,state.id);
  }finally{resume?.();await f.mf.dispose();}
 }
});

test('GPG registration and account binding are required; bad signatures and duplicate JSON refuse admission',async()=>{
 const f=await fixture();try{
  const p=await publication();let result=await admit(f,p);assert.equal(result.response.status,201,JSON.stringify(result.value));
  assert.equal((await f.fetch('/p/'+p.id+'/publication.json')).status,404);
  const bad={...p,payload:{...p.payload,signature:p.signature.replace('BEGIN PGP SIGNATURE','BEGIN INVALID')}};assert.equal((await admit(f,bad)).response.status,400);
  const tamperedRaw=enc(JSON.stringify({...p.meta,description:'Changed after signing'}));const tampered={...p,payload:{...p.payload,publication_b64:tamperedRaw.toString('base64')}};assert.equal((await admit(f,tampered)).response.status,403);
  f.provider.keys=[];assert.equal((await admit(f,p)).response.status,403);
  f.provider.keys=[{can_sign:true,revoked:false,raw_key:pair.publicKey}];f.provider.id=999;assert.equal((await admit(f,p)).response.status,400);
  f.provider.id=Number(owner);const dup={...p,payload:{...p.payload,publication_b64:enc(p.raw.toString().replace('"schema":','"schema":"duplicate","schema":')).toString('base64')}};assert.equal((await admit(f,dup)).response.status,400);
  assert.equal((await f.fetch('/v1/contracts',{method:'POST',body:JSON.stringify(p.payload)})).status,401);
  const count=await f.db.prepare('SELECT count(*) n FROM contract_publications').first();assert.equal(count.n,1);const beforeRedirect=f.provider.requests.length;f.provider.redirect=true;assert.equal((await admit(f,p)).response.status,503);assert.equal(f.provider.requests.length,beforeRedirect+1);f.provider.redirect=false;
 }finally{await f.mf.dispose();}
});
test('draft/upload/commit publishes complete original files only; public MIME/CORS/HEAD/404/integrity stay correct',async()=>{
 const f=await fixture();try{
  const p=await publication();assert.equal((await admit(f,p)).response.status,201);
  await upload(f,p,'keys/alpha.verifier');assert.notEqual((await commit(f,p)).status,201);assert.equal((await f.fetch('/p/'+p.id+'/keys/alpha.prover')).status,404);
  const r=await f.fetch('/v1/contracts/'+p.id+'/files/keys/alpha.verifier',{method:'PUT',headers:auth,body:p.files.get('keys/alpha.verifier')});assert.equal(r.status,200);
  const committed=await commit(f,p);assert.equal(committed.status,201,JSON.stringify(await committed.clone().json()));const receipt=await committed.json();assert.equal(receipt.expected_manifest_hash,p.meta.integrity.manifest_sha256);
  for(const [path,b]of p.files){const got=await f.fetch('/'+owner+'/zkir-3.1/example/1.0.0/'+path);assert.equal(got.status,200);assert.equal(sha(Buffer.from(await got.arrayBuffer())),sha(b));assert.equal(got.headers.get('access-control-allow-origin'),'*');assert.match(got.headers.get('content-type'),path.endsWith('.json')?/application\/json/:/application\/octet-stream/);}
  const head=await f.fetch('/p/'+p.id+'/keys/alpha.prover',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');assert.equal(Number(head.headers.get('content-length')),p.files.get('keys/alpha.prover').length);
  assert.equal((await f.fetch('/p/'+p.id+'/missing')).status,404);assert.equal((await f.fetch('/p/'+p.id+'/keys/alpha.prover',{method:'OPTIONS'})).status,204);
  const meta=await f.fetch('/p/'+p.id+'/publication.json');assert.deepEqual(Buffer.from(await meta.arrayBuffer()),p.raw);
  const owned=await(await f.fetch('/v1/contracts',{headers:auth})).json();assert.equal(owned.publications.length,1);const rendered=await(await f.fetch('/v1/contracts/'+p.id,{headers:auth})).json();assert.equal(rendered.id,p.id);
  const verify=await(await f.fetch('/p/'+p.id+'/verification.json')).json();assert.equal(verify.primary_fingerprint,fingerprint);assert.equal(verify.github_id,owner);assert.ok(!verify.public_key);const projections=await listContracts({DB:f.db,EXTERNAL_ORIGIN:origin},owner);assert.deepEqual(projections[0].verification,verify);assert.ok(!Object.hasOwn(projections[0].verification,'public_key'));
  const before=await(await f.fetch('/p/'+p.id+'/verification.json')).text();await commit(f,p);assert.equal(await(await f.fetch('/p/'+p.id+'/verification.json')).text(),before);
  await f.bucket.put('contract-publications/'+p.id+'/keys/alpha.prover',enc('corrupt'));assert.equal((await f.fetch('/p/'+p.id+'/keys/alpha.prover')).status,503);
 }finally{await f.mf.dispose();}
});
test('semver conflicts cannot overwrite; snapshot discovery moves but old immutable reads do not',async()=>{
 const f=await fixture();try{
  const p=await publication(),other=await publication({description:'Different metadata, competing immutable release'});
  for(const item of [p,other]){assert.equal((await admit(f,item)).response.status,201);await upload(f,item);}
  const results=await Promise.all([commit(f,p),commit(f,other)]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  const count=await f.db.prepare("SELECT count(*) n FROM contract_publications WHERE state='published'").first();assert.equal(count.n,1);
  const a=await publication({version:'snapshot',description:'First snapshot'}),b=await publication({version:'snapshot',description:'Second snapshot'});
  for(const item of [a,b]){await admit(f,item);await upload(f,item);assert.equal((await commit(f,item)).status,201);}
  const latest=await(await f.fetch('/'+owner+'/zkir-3.1/example/snapshot/latest.json')).json();assert.equal(latest.id,b.id);assert.equal(latest.base_url,origin+'/'+owner+'/zkir-3.1/example/snapshot/');assert.equal(latest.pinned_base_url,latest.base_url+b.id+'/');
  const old=await f.fetch('/'+owner+'/zkir-3.1/example/snapshot/'+a.id+'/publication.json');assert.equal(old.status,200);assert.deepEqual(Buffer.from(await old.arrayBuffer()),a.raw);
  const moving='/'+owner+'/zkir-3.1/example/snapshot/';let current=await f.fetch(moving+'publication.json');assert.deepEqual(Buffer.from(await current.arrayBuffer()),b.raw);assert.equal(current.headers.get('cache-control'),'no-store');await commit(f,a);current=await f.fetch(moving+'publication.json');assert.deepEqual(Buffer.from(await current.arrayBuffer()),a.raw);assert.equal((await f.fetch(moving+b.id+'/publication.json')).status,200);
 }finally{await f.mf.dispose();}
});
test('revoked publishing key or removed GPG registration prevents public commit; wrong bytes never replace objects',async()=>{
 const f=await fixture();try{
  const p=await publication();await admit(f,p);await upload(f,p);
  assert.equal((await f.fetch('/v1/contracts/'+p.id+'/files/keys/alpha.prover',{method:'PUT',headers:auth,body:enc('bad')})).status,400);
  f.provider.keys=[];assert.equal((await commit(f,p)).status,403);assert.equal((await f.fetch('/p/'+p.id+'/publication.json')).status,404);
  f.provider.keys=[{can_sign:true,raw_key:pair.publicKey}];await f.db.prepare('UPDATE api_keys SET revoked_at=?').bind(Date.now()).run();assert.equal((await commit(f,p)).status,401);assert.equal((await f.fetch('/p/'+p.id+'/publication.json')).status,404);
 }finally{await f.mf.dispose();}
});

test('original DID compiler bundle is consumed by real Fetch providers with default integrity and independent pin',async()=>{
 const directory=process.env.FORGE_TEST_COMPILER_BUNDLE;assert.ok(directory,'set FORGE_TEST_COMPILER_BUNDLE to an independently verified complete compiler output');
 const f=await fixture();let bridge;try{
  const files=new Map();
  async function walk(root,relative=''){for(const entry of await fs.readdir(root,{withFileTypes:true})){const rel=relative?relative+'/'+entry.name:entry.name;if(entry.isDirectory())await walk(new URL(entry.name+'/',root),rel);else files.set(rel,await fs.readFile(new URL(entry.name,root)));}}
  await walk(new URL('file://'+directory.replace(/\/$/,'')+'/'));
  const p=await publication({name:'midnight-did',description:'Original DID fixture with original compiler manifest',files});
  const admitted=await admit(f,p);assert.equal(admitted.response.status,201,JSON.stringify(admitted.value));await upload(f,p);const completed=await commit(f,p);assert.equal(completed.status,201,JSON.stringify(await completed.clone().json()));
  const {createServer}=await import('node:http');
  bridge=createServer(async(req,res)=>{try{const response=await f.fetch(req.url,{method:req.method,headers:req.headers});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch{res.writeHead(500).end();}});
  await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+bridge.address().port+'/'+owner+'/zkir-3.1/midnight-did/1.0.0/';
  const {checkProviders}=await import('../qualification/sdk-check.mjs');const result=await checkProviders(base,directory);assert.equal(result.circuit_count,12);assert.equal(result.providers.length,2);
  if(process.env.FORGE_SDK_RECEIPT)await fs.writeFile(process.env.FORGE_SDK_RECEIPT,JSON.stringify(result,null,2)+'\n');
 }finally{if(bridge)await new Promise(r=>bridge.close(r));await f.mf.dispose();}
});

 test('a replaced R2 object version cannot be committed even when replacement bytes match',async()=>{
 const f=await fixture();try{const p=await publication();await admit(f,p);await upload(f,p);await f.bucket.put('contract-publications/'+p.id+'/keys/alpha.prover',p.files.get('keys/alpha.prover'));assert.equal((await commit(f,p)).status,409);assert.equal((await f.fetch('/p/'+p.id+'/publication.json')).status,404);}finally{await f.mf.dispose();}
});

async function directCommit(f,p,beforeBatch){
 const original=globalThis.fetch;globalThis.fetch=async input=>{const u=new URL(String(input));if(u.pathname==='/user/'+owner)return Response.json({id:Number(owner),login:'Owner'});assert.equal(u.pathname,'/users/Owner/gpg_keys');return Response.json([{can_sign:true,revoked:false,raw_key:pair.publicKey}]);};
 try{return await handleContracts(new Request(origin+'/v1/contracts/'+p.id+'/commit',{method:'POST'}),{EXTERNAL_ORIGIN:origin,GITHUB_CLIENT_ID:'synthetic-client',GITHUB_CLIENT_SECRET:'synthetic-secret',ARTIFACTS:f.bucket,DB:{prepare:f.db.prepare.bind(f.db),batch:async statements=>{await beforeBatch();return f.db.batch(statements);}}},{authorize:async()=>({id:owner,key:'0123456789ab'})});}finally{globalThis.fetch=original;}
}
test('snapshot final key-admission barrier refuses false reselection success',async()=>{
 const f=await fixture();try{
  const a=await publication({version:'snapshot',description:'Original'}),b=await publication({version:'snapshot',description:'Current'});
  for(const p of[a,b]){await admit(f,p);await upload(f,p);assert.equal((await commit(f,p)).status,201);}
  const response=await directCommit(f,a,()=>f.db.prepare('UPDATE api_keys SET revoked_at=1').run());assert.equal(response.status,409);
  const pointer=await f.db.prepare('SELECT publication_id FROM contract_aliases').first();assert.equal(pointer.publication_id,b.id);
 }finally{await f.mf.dispose();}
});
test('key expiry after alias admission cannot strand a release alias on a private draft',async()=>{
 const f=await fixture();try{
  const p=await publication();await admit(f,p);await upload(f,p);
  await f.db.prepare('CREATE TRIGGER expire_after_alias AFTER INSERT ON contract_aliases BEGIN UPDATE api_keys SET expires_at=1; END').run();
  const response=await commit(f,p);assert.equal(response.status,201,await response.text());
  assert.equal((await f.db.prepare('SELECT state FROM contract_publications WHERE id=?').bind(p.id).first()).state,'published');
  assert.equal((await f.fetch('/p/'+p.id+'/publication.json')).status,200);
 }finally{await f.mf.dispose();}
});
test('draft resign race freezes the exact signature that commit actually verified',async()=>{
 const f=await fixture();try{
  const p=await publication();await admit(f,p);await upload(f,p);
  const replacement=p.signature.replace('-----BEGIN PGP SIGNATURE-----','-----BEGIN PGP SIGNATURE-----\nComment: Concurrent valid armor refresh');
  const verified=await verify({message:await createMessage({binary:p.raw}),signature:await readSignature({armoredSignature:replacement}),verificationKeys:await readKey({armoredKey:pair.publicKey})});await verified.signatures[0].verified;
  // The replacement remains cryptographically valid; commit must freeze its captured verified signature.
  const response=await directCommit(f,p,()=>f.db.prepare('UPDATE contract_publications SET signature=? WHERE id=?').bind(replacement,p.id).run());
  assert.equal(response.status,201,await response.text());const stored=await(await f.fetch('/p/'+p.id+'/publication.json.asc')).text();assert.equal(stored,p.signature);assert.notEqual(stored,replacement);
 }finally{await f.mf.dispose();}
});
test('signed inventories do not make malformed ZKIR minor types valid',async()=>{
 const f=await fixture();try{for(const minor of['1',true,1.5,-1]){const p=await publication({name:'invalid-'+String(minor).replace('.','-'),minor});assert.equal((await admit(f,p)).response.status,201);const r=await f.fetch('/v1/contracts/'+p.id+'/files/zkir/alpha.zkir',{method:'PUT',headers:auth,body:p.files.get('zkir/alpha.zkir')});assert.equal(r.status,400);assert.equal((await f.fetch('/p/'+p.id+'/zkir/alpha.zkir')).status,404);}}finally{await f.mf.dispose();}
});

async function sourcePublication({badGraph=false,packageOnly=false}={}){
 const p=await publication({name:'source-example'});p.meta.schema='forge.publication/v2';p.meta.package_url='https://www.npmjs.com/package/@midnight-ntwrk/did/v/1.0.0';p.meta.source_package=null;
 if(!packageOnly){
  const path='sources/project/contract.compact',raw=enc('import CompactStandardLibrary;');p.files.set(path,raw);
  const manifest={schema:'forge.sources/v1',roots:['sources/project'],entrypoints:[path],files:[{path,sha256:sha(raw),bytes:raw.length}],imports:[{from:path,kind:'import',specifier:'CompactStandardLibrary',status:'builtin',target:null}],resolution:{algorithm:'compact-lexical-scan/v1',complete:true},compiler_version:p.meta.compiler.version,omitted:[]};
  if(badGraph)manifest.entrypoints=['sources/project/missing.compact'];
  const sourceRaw=enc(JSON.stringify(manifest));p.files.set('sources/source-manifest.json',sourceRaw);p.meta.source_package={manifest_path:'sources/source-manifest.json',manifest_sha256:sha(sourceRaw)};p.payload.source_manifest_b64=sourceRaw.toString('base64');
 }
 p.meta.files=[...p.files].sort(([a],[b])=>a<b?-1:1).map(([path,b])=>({path,sha256:sha(b),bytes:b.length}));p.raw=enc(JSON.stringify(p.meta));p.id=sha(p.raw);p.signature=await sign({message:await createMessage({binary:p.raw}),signingKeys:privateKey,detached:true});p.payload.publication_b64=p.raw.toString('base64');p.payload.signature=p.signature;return p;
}
test('optional signed source manifest is separate from unchanged SDK manifest and tampering is refused',async()=>{
 const f=await fixture();try{
  const p=await sourcePublication(),original=p.files.get('compiler/contract-manifest.json');assert.equal((await admit(f,p)).response.status,201);await upload(f,p);
  const tampered=await f.fetch('/v1/contracts/'+p.id+'/files/sources/project/contract.compact',{method:'PUT',headers:auth,body:enc('tampered')});assert.equal(tampered.status,400);
  assert.equal((await commit(f,p)).status,201);for(const path of['sources/source-manifest.json','sources/project/contract.compact']){const r=await f.fetch('/p/'+p.id+'/'+path);assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),p.files.get(path));}
  assert.deepEqual(Buffer.from(await(await f.fetch('/p/'+p.id+'/compiler/contract-manifest.json')).arrayBuffer()),original);
  const invalid=await sourcePublication({badGraph:true});assert.equal((await admit(f,invalid)).response.status,400);
  const altered={...p,payload:{...p.payload,source_manifest_b64:enc('{}').toString('base64')}};assert.equal((await admit(f,altered)).response.status,400);
  const changed=await listContracts({DB:f.db,EXTERNAL_ORIGIN:origin},owner);assert.equal(changed[0].metadata.schema,'forge.publication/v2');
 }finally{await f.mf.dispose();}
});
test('package-only v2 and artifact-only v1 retain SDK inventories; invalid package references reject',async()=>{
 const f=await fixture();try{
  const p=await sourcePublication({packageOnly:true});assert.equal((await admit(f,p)).response.status,201);await upload(f,p);assert.equal((await commit(f,p)).status,201);
  for(const url of ['https://u:secret@npmjs.com/package/did','https://npmjs.com.evil/package/did','https://npmjs.com/package/did?token=secret']){
   const bad={...p.meta,package_url:url};const raw=enc(JSON.stringify(bad));const r=await admit(f,{...p,payload:{...p.payload,publication_b64:raw.toString('base64')}});assert.equal(r.response.status,400);
  }
 }finally{await f.mf.dispose();}
});

test('quota reserves before R2, exact boundary is idempotent and distinct over-cap drafts are refused',async()=>{
 const f=await fixture();try{
  const p=await publication(),size=p.meta.files.reduce((n,x)=>n+x.bytes,0),fill=50_000_000_000-size;
  await f.db.prepare('INSERT INTO storage_reservations VALUES(?,?,?,?,?,?)').bind('contract','a'.repeat(64),owner,'a'.repeat(64),fill,1).run();
  const first=await admit(f,p);assert.equal(first.response.status,201,JSON.stringify(first.value));
  const usage=await(await f.fetch('/v1/storage',{headers:auth})).json();assert.deepEqual(usage,{schema:1,used_bytes:50_000_000_000,limit_bytes:50_000_000_000,available_bytes:0,metric:'retained-artifact-inventory-bytes'});
  assert.equal((await admit(f,p)).response.status,200);assert.equal((await f.db.prepare('SELECT count(*) n FROM storage_reservations').first()).n,2);
  const other=await publication({name:'too-large'}),before=(await f.bucket.list()).objects.map(x=>[x.key,x.size,x.etag]);const denied=await admit(f,other);assert.equal(denied.response.status,413);assert.equal(denied.value.error,'storage_quota_exceeded');assert.equal(denied.value.available_bytes,0);assert.equal(denied.value.requested_bytes,other.meta.files.reduce((n,x)=>n+x.bytes,0));assert.deepEqual((await f.bucket.list()).objects.map(x=>[x.key,x.size,x.etag]),before);
  await upload(f,p);assert.equal((await commit(f,p)).status,201);assert.equal((await(await f.fetch('/v1/storage',{headers:auth})).json()).used_bytes,50_000_000_000);
  await f.db.prepare('UPDATE api_keys SET revoked_at=1').run();assert.equal((await admit(f,p)).response.status,401);assert.equal((await f.fetch('/v1/storage',{headers:auth})).status,401);
 }finally{await f.mf.dispose();}
});
test('concurrent distinct drafts cannot exceed the last capacity; failed upload keeps reservation',async()=>{
 const f=await fixture();try{
  const a=await publication({name:'race-a'}),b=await publication({name:'race-b'}),size=a.meta.files.reduce((n,x)=>n+x.bytes,0);assert.equal(size,b.meta.files.reduce((n,x)=>n+x.bytes,0));
  await f.db.prepare('INSERT INTO storage_reservations VALUES(?,?,?,?,?,?)').bind('contract','b'.repeat(64),owner,'b'.repeat(64),50_000_000_000-size,1).run();
  const raced=await Promise.all([admit(f,a),admit(f,b)]);assert.deepEqual(raced.map(r=>r.response.status).sort(),[201,413]);
  const admitted=raced[0].response.status===201?a:b,usage=await(await f.fetch('/v1/storage',{headers:auth})).json();assert.equal(usage.used_bytes,50_000_000_000);
  const failed=await f.fetch('/v1/contracts/'+admitted.id+'/files/keys/alpha.prover',{method:'PUT',headers:auth,body:'wrong'});assert.equal(failed.status,400);assert.equal((await(await f.fetch('/v1/storage',{headers:auth})).json()).used_bytes,usage.used_bytes);
 }finally{await f.mf.dispose();}
});
test('historical fallback survives repeated migration and late rows, snapshots count, invalid bytes fail closed',async()=>{
 const f=await fixture();try{
  const p=await publication({version:'snapshot'});assert.equal((await admit(f,p)).response.status,201);await upload(f,p);assert.equal((await commit(f,p)).status,201);
  const q=await publication({version:'snapshot',description:'second retained revision'});assert.equal((await admit(f,q)).response.status,201);await upload(f,q);assert.equal((await commit(f,q)).status,201);
  const expected=p.meta.files.reduce((n,x)=>n+x.bytes,0)+q.meta.files.reduce((n,x)=>n+x.bytes,0);
  await f.db.prepare('DELETE FROM storage_reservations').run();
  for(let i=0;i<2;i++)for(const sql of(await fs.readFile(new URL('../quota-schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await f.db.prepare(sql).run();
  assert.equal((await(await f.fetch('/v1/storage',{headers:auth})).json()).used_bytes,expected);
  // Adoption is a replacement, not a second charge, including historical above-cap usage.
  await f.db.prepare('INSERT INTO storage_reservations VALUES(?,?,?,?,?,?)').bind('contract','c'.repeat(64),owner,'c'.repeat(64),50_000_000_000,1).run();assert.equal((await admit(f,p)).response.status,200);assert.equal((await(await f.fetch('/v1/storage',{headers:auth})).json()).used_bytes,expected+50_000_000_000);
  const bad={...q.meta,files:[{path:'keys/a',bytes:'999',sha256:'f'.repeat(64)}]};await f.db.prepare('UPDATE contract_publications SET metadata=? WHERE id=?').bind(JSON.stringify(bad),q.id).run();const r=await f.fetch('/v1/storage',{headers:auth});assert.equal(r.status,503);assert.equal((await r.json()).error,'storage_accounting_unavailable');
  assert.equal((await admit(f,await publication({name:'fail-closed'}))).response.status,503);
 }finally{await f.mf.dispose();}
});
test('reservations bind legacy descriptor pins, retain R2 failures and reject revoked replay and foreign reuse',async()=>{
 const {reserveStorage,storageUsage,requireStorage}=await import('../quota.mjs');const f=await fixture();try{
  const id='d'.repeat(64),pin='e'.repeat(64),who={id:owner,key:'0123456789ab'};
  await reserveStorage(f.db,who,'set',id,pin,100);await reserveStorage(f.db,who,'set',id,pin,100);assert.equal((await storageUsage(f.db,owner)).used_bytes,100);
  await assert.rejects(reserveStorage(f.db,who,'set',id,'f'.repeat(64),100),{message:'storage_identity_conflict'});
  await assert.rejects(requireStorage(f.db,'set',id,'999',pin,100),{message:'storage_accounting_unavailable'});
  const p=await publication();const result=await admit(f,p);assert.equal(result.response.status,201);
  const broken=await handleContracts(new Request(origin+'/v1/contracts/'+p.id+'/files/keys/alpha.prover',{method:'PUT',headers:auth,body:p.files.get('keys/alpha.prover')}),{DB:f.db,ARTIFACTS:{get:async()=>{throw Error('synthetic R2 outage');}}},{authorize:async()=>who});assert.equal(broken.status,400);assert.equal((await storageUsage(f.db,owner)).used_bytes,100+p.meta.files.reduce((n,x)=>n+x.bytes,0));
  await f.db.prepare('UPDATE api_keys SET revoked_at=1').run();await assert.rejects(reserveStorage(f.db,who,'set',id,pin,100),{message:'revoked_key'});
 }finally{await f.mf.dispose();}
});
test('known draft-capacity refusal and DB failure cannot charge a new reservation or write R2',async()=>{
 const f=await fixture();try{
  const base=await publication();for(let i=0;i<32;i++)await f.db.prepare("INSERT INTO contract_publications VALUES(?,?,?,?,?,?,?,?,'draft',?,?,NULL)").bind(i.toString(16).padStart(64,'0'),owner,'old-'+i,'snapshot','3.1',base.raw.toString(),base.signature,'{}',1,1).run();
  const before=await(await f.fetch('/v1/storage',{headers:auth})).json(),p=await publication({name:'no-slot'}),result=await admit(f,p);assert.equal(result.response.status,409);assert.equal(result.value.error,'draft_limit');assert.equal((await f.db.prepare('SELECT count(*) n FROM storage_reservations').first()).n,0);assert.equal((await f.bucket.list()).objects.length,0);assert.deepEqual(await(await f.fetch('/v1/storage',{headers:auth})).json(),before);
  await f.db.prepare('DELETE FROM contract_publications').run();await f.db.prepare("CREATE TRIGGER broken_draft BEFORE INSERT ON contract_publications BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();assert.equal((await admit(f,p)).response.status,503);assert.equal((await f.db.prepare('SELECT count(*) n FROM storage_reservations').first()).n,0);assert.equal((await f.bucket.list()).objects.length,0);
 }finally{await f.mf.dispose();}
});
