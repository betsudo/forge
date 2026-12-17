import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
const { Miniflare } = await import(process.env.FORGE_TEST_MINIFLARE || 'miniflare');
const origin='https://zkir.download', owner='102033808';
const sha=b=>createHash('sha256').update(b).digest('hex');
const key='fk_0123456789ab_'+'a'.repeat(43), csrf='synthetic-csrf', session='synthetic-session';
const sourceRoot=fileURLToPath(new URL('../../',import.meta.url));
function assertBrowserPolicy(response){
 assert.equal(response.headers.get('strict-transport-security'),'max-age=2592000');
 assert.equal(response.headers.get('referrer-policy'),response.headers.get('content-type')?.startsWith('text/html')?'same-origin':'no-referrer');
 assert.equal(response.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
 assert.equal(response.headers.get('cross-origin-opener-policy'),'same-origin');
 assert.equal(response.headers.get('x-content-type-options'),'nosniff');
 assert.equal(response.headers.get('cross-origin-resource-policy'),response.headers.get('access-control-allow-origin')==='*'?'cross-origin':'same-origin');
 assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
}
async function fixture(){
 const modules={'cloudflare/worker.mjs':{type:'esm',contents:await fs.readFile(new URL('../.cloudflare/output/v1/workers/default/bundle/index.js',import.meta.url),'utf8')}};
 const provider={id:Number(owner),calls:0};
 const mf=new Miniflare({cf:false,enableDevRegistry:false,telemetry:{enabled:false},unsafeLocalExplorer:false,unsafeObservability:false,workers:[{config:{name:'forge-registry-test',compatibilityDate:'2026-12-15',manifest:{mainModule:'cloudflare/worker.mjs',modulesRoot:sourceRoot,modules},env:{DB:{type:'d1',name:'test-db'},ARTIFACTS:{type:'r2',name:'test-artifacts'},EXTERNAL_ORIGIN:{type:'text',value:origin},OWNER_GITHUB_ID:{type:'text',value:owner},SERVER_SECRET:{type:'text',value:'synthetic-server-secret-'.repeat(3)},GITHUB_CLIENT_ID:{type:'text',value:'synthetic-client'},GITHUB_CLIENT_SECRET:{type:'text',value:'synthetic-provider-secret'}}},dev:{outboundService:{type:'fetcher',handler:async req=>{provider.calls++;provider.last=req.url;if(req.url==='https://github.com/login/oauth/access_token'){const body=await req.json();assert.match(body.code_verifier,/^[A-Za-z0-9_-]{43}$/);return Response.json({access_token:'synthetic-provider-token'});}assert.equal(req.url,'https://api.github.com/user');return Response.json({id:provider.id,login:'Owner'});}}}}]});
 const db=await mf.getD1Database('DB');
 for(const sql of (await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean)) await db.prepare(sql).run();
 await db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(owner,'Owner',Date.now()).run();
 await db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(sha(session),owner,csrf,Date.now()+3600000).run();
 await db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('0123456789ab',owner,sha(key),'Test','publish status',Date.now()+3600000,Date.now()).run();
 return {mf,db,provider,fetch:async(p,init)=>{const response=await mf.dispatchFetch(origin+p,{redirect:'manual',...init});assertBrowserPolicy(response);return response;}};
}
async function wire(directory){
 const raw=await fs.readFile(path.join(directory,'descriptor.json'));const d=JSON.parse(raw),name=d.record.name;
 const members={};for(const[k,p]of Object.entries({source:`source/${name}.zkir`,binary_ir:`zkir/${name}.bzkir`,prover:`keys/${name}.prover`,verifier:`keys/${name}.verifier`})){const file=k==='source'?(await fs.access(path.join(directory,`zkir/${name}.zkir`)).then(()=>`zkir/${name}.zkir`).catch(()=>p)):p;members[k]=(await fs.readFile(path.join(directory,file))).toString('base64');}
 return {descriptor_b64:raw.toString('base64'),descriptor_sha256:sha(raw),members};
}
const auth={authorization:'Bearer '+key};
const cookie={cookie:'forge_session='+session};
test('admitted sessions, CSRF, one-time keys and single-use OAuth state',async()=>{
 const f=await fixture();try{
 assert.equal((await f.fetch('/v1/sets')).status,401);
 const publicGuide=await f.fetch('/getting-started');assert.equal(publicGuide.status,200);assert.match(await publicGuide.text(),/FetchZkConfigProvider/);
 const home=await f.fetch('/?view=keys',{headers:cookie});assert.equal(home.status,200);assert.match(await home.text(),/Create a CLI key/);
 assert.equal((await f.fetch('/api/keys',{method:'POST',headers:{...cookie,origin},body:'csrf=wrong'})).status,403);
 assert.equal((await f.fetch('/api/keys',{method:'POST',headers:auth,body:'csrf='+csrf})).status,401);
 const minted=await f.fetch('/api/keys',{method:'POST',headers:{...cookie,origin},body:'csrf='+csrf});assert.equal(minted.status,200);const secret=(await minted.text()).match(/fk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}/)?.[0];assert.ok(secret);
 assert.ok(!(await(await f.fetch('/?view=keys',{headers:cookie})).text()).includes(secret));
 const css=await f.fetch('/style.css');assert.equal(css.status,200);assert.match(css.headers.get('content-type'),/text\/css/);assert.match(await css.text(),/--accent:/);
 assert.equal(home.headers.get('referrer-policy'),'same-origin');
 assert.match(home.headers.get('content-security-policy'),/default-src 'none'; style-src 'self'/);
 for(const view of ['','keys','guide']){const response=await f.fetch('/?view='+view,{headers:cookie});assert.equal(response.status,200);assert.match(await response.text(),/href="\/style.css"/);}
 await f.db.prepare('INSERT INTO publications VALUES(?,?,?,?,?,?,?,?)').bind('a'.repeat(64),owner,'unsafe "><img src=x onerror=alert(1)>','zkir31','b'.repeat(64),'c'.repeat(64),JSON.stringify({members:Object.fromEntries(['source','binary_ir','prover','verifier'].map(k=>[k,{sha256:'b'.repeat(64),bytes:1}]))}),Date.now()).run();
 const escaped=await(await f.fetch('/',{headers:cookie})).text();assert.doesNotMatch(escaped,/<img|unsafe|onerror=alert/);assert.match(escaped,/earlier circuit sets/);
 assert.doesNotMatch(await(await f.fetch('/?q=missing',{headers:cookie})).text(),/artifacts\/prover/);
 assert.doesNotMatch(await(await f.fetch('/')).text(),/unsafe|a{64}|Your workspace/);
 await f.db.prepare('DELETE FROM publications').run();
 const id=secret.split('_')[1];assert.equal((await f.fetch('/api/keys/'+id+'/revoke',{method:'POST',headers:{...cookie,origin},body:'csrf='+csrf})).status,303);
 assert.equal((await f.fetch('/v1/sets',{headers:{authorization:'Bearer '+secret}})).status,401);
 const start=await f.fetch('/auth/github/start');assert.equal(start.status,302);const target=new URL(start.headers.get('location'));assert.equal(target.searchParams.get('code_challenge_method'),'S256');assert.equal(target.searchParams.get('scope'),'');
 const cb='/auth/github/callback?state='+target.searchParams.get('state')+'&error=access_denied';const browser=start.headers.get('set-cookie').split(';')[0];
 assert.equal((await f.fetch(cb,{headers:{cookie:browser}})).status,401);assert.equal((await f.db.prepare('SELECT count(*) n FROM oauth').first()).n,0);
 assert.equal((await f.fetch(cb,{headers:{cookie:browser}})).status,401);
 assert.equal((await f.fetch('/v1/sets',{headers:{...auth,...cookie}})).status,401);
 const login=async()=>{const r=await f.fetch('/auth/github/start'),t=new URL(r.headers.get('location'));return f.fetch('/auth/github/callback?state='+t.searchParams.get('state')+'&code=synthetic-code',{headers:{cookie:r.headers.get('set-cookie').split(';')[0]}});};
 f.provider.id=0;const denied=await login();assert.equal(denied.status,403,JSON.stringify({calls:f.provider.calls,url:f.provider.last}));
 f.provider.id=Number(owner);const signed=await login();assert.equal(signed.status,303);assert.match(signed.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/);assert.equal(f.provider.calls,4);
 const dbKey=await f.db.prepare('SELECT token_hash FROM api_keys WHERE id=?').bind('0123456789ab').first();assert.equal(dbKey.token_hash,sha(key));
 await f.db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind('999','Foreign',Date.now()).run();
 await f.db.prepare('UPDATE api_keys SET account_id=? WHERE id=?').bind('999','0123456789ab').run();
 // A valid key assigned to an admitted member has that member's authority, not the owner's.
 assert.equal((await f.fetch('/v1/sets',{headers:auth})).status,200);
 assert.equal((await f.fetch('/v1/sets',{method:'POST',headers:auth,body:'{}'})).status,403);
 }finally{await f.mf.dispose();}
});
test('friendly browser CSRF/identity errors preserve status and two admitted accounts stay isolated',async()=>{
 const f=await fixture();try{
  const before=(await f.db.prepare('SELECT count(*) n FROM api_keys').first()).n;
  for(const originValue of ['null','https://evil.example',undefined]){
   const headers={...cookie,accept:'text/html'};if(originValue)headers.origin=originValue;
   const r=await f.fetch('/api/keys',{method:'POST',headers,body:'csrf='+csrf});assert.equal(r.status,403);assert.match(await r.text(),/No key was created or revoked/);
  }
  assert.equal((await f.db.prepare('SELECT count(*) n FROM api_keys').first()).n,before);
  const login=async id=>{f.provider.id=id;const r=await f.fetch('/auth/github/start'),t=new URL(r.headers.get('location'));return f.fetch('/auth/github/callback?state='+t.searchParams.get('state')+'&code=synthetic-code',{headers:{cookie:r.headers.get('set-cookie').split(';')[0],accept:'text/html'}});};
  const deny=await login(0);assert.equal(deny.status,403);assert.match(await deny.text(),/identity could not be verified/);
  const admitted=await login(828504);assert.equal(admitted.status,303);const bcookie=admitted.headers.get('set-cookie').split(';')[0];
  const bpage=await f.fetch('/?view=keys',{headers:{cookie:bcookie}});const html=await bpage.text();assert.doesNotMatch(html,/0123456789ab/);
  const bcsrf=html.match(/name="csrf" value="([^"]+)"/)[1];const created=await f.fetch('/api/keys',{method:'POST',headers:{cookie:bcookie,origin},body:'csrf='+bcsrf});assert.equal(created.status,200);const secret=(await created.text()).match(/fk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}/)[0];
  assert.equal((await f.fetch('/v1/sets',{headers:{authorization:'Bearer '+secret}})).status,200);
  const bucket=await f.mf.getR2Bucket('ARTIFACTS');assert.equal((await bucket.list()).objects.length,0);
  const legacy=await f.fetch('/v1/sets',{method:'POST',headers:{authorization:'Bearer '+secret},body:'{}'});assert.equal(legacy.status,403);assert.equal((await legacy.json()).error,'legacy_export_owner_only_use_contract_publications');assert.equal((await bucket.list()).objects.length,0);
  assert.equal((await f.fetch('/api/keys/0123456789ab/revoke',{method:'POST',headers:{cookie:bcookie,origin},body:'csrf='+bcsrf})).status,404);
  assert.equal((await f.fetch('/v1/sets',{headers:auth})).status,200);
  assert.equal((await f.fetch('/?view=keys',{headers:cookie})).status,200); // secondary login preserves first session
 }finally{await f.mf.dispose();}
});
test('publish both existing qualified v3 exports, replay and verify downloads through CLI',async()=>{
 assert.ok(process.env.FORGE_TEST_EXPORTS,'set FORGE_TEST_EXPORTS to the two qualified export directories parent');
 const f=await fixture();let bridge;const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'forge-registry-cli-'));
 try{
 const exports=process.env.FORGE_TEST_EXPORTS;
 const cli=(...args)=>new Promise((resolve,reject)=>{const c=spawn(process.env.PYTHON||'python3',[path.join(sourceRoot,'../zkforge.py'),'--config',path.join(temporary,'account.json'),...args]);let out='',err='';c.stdout.on('data',b=>out+=b);c.stderr.on('data',b=>err+=b);c.on('error',reject);c.on('close',code=>code===0?resolve(JSON.parse(out)):reject(Error(err||out)));});
 // Test-only HTTP adapter dispatches to the actual HTTPS Worker. Production has no test route.
 bridge=http.createServer(async(req,res)=>{try{assert.equal(req.headers['user-agent'],'zkforge-cli/1');const chunks=[];for await(const b of req)chunks.push(b);const response=await f.fetch(req.url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch{res.writeHead(500).end();}});await new Promise(r=>bridge.listen(0,'127.0.0.1',r));
 await fs.chmod(temporary,0o700);const keyfile=path.join(temporary,'key');await fs.writeFile(keyfile,key,{mode:0o600});await cli('configure','--server','http://127.0.0.1:'+bridge.address().port,'--api-key-file',keyfile);
 const directories=[['zkir3',path.join(exports,'zkir3')],['zkir31',path.join(exports,'zkir31')]];if(process.env.FORGE_TEST_DID_EXPORT)directories.push(['zkir31',process.env.FORGE_TEST_DID_EXPORT]);
 for(const [profile,directory] of directories){
 const payload=await wire(directory),d=JSON.parse(Buffer.from(payload.descriptor_b64,'base64')),id=d.record.artifact_set_id;
 assert.equal((await f.fetch('/v1/sets',{method:'POST',headers:cookie,body:JSON.stringify(payload)})).status,401);
 const value=await cli('publish','--from-export',directory);assert.equal(value.id,id);assert.equal(value.profile,profile);
 const replay=await cli('publish','--from-export',directory);assert.deepEqual(value.receipt,replay.receipt);
 for(const kind of ['source','binary_ir','prover','verifier']){
 const output=path.join(temporary,id+'-'+kind);await cli('download',id,kind,'--output',output);assert.equal(sha(await fs.readFile(output)),value.receipt.members[kind].sha256);
 }
 assert.equal((await cli('metadata',id)).receipt.descriptor_sha256,payload.descriptor_sha256);
 const bad={...payload,members:{...payload.members,prover:Buffer.from('bad').toString('base64')}};assert.equal((await f.fetch('/v1/sets',{method:'POST',headers:auth,body:JSON.stringify(bad)})).status,400);
 }
 const original=await wire(path.join(exports,'zkir3'));
 for(const field of ['artifact_set_id','bundle_id','derivation_id']){
 const d=JSON.parse(Buffer.from(original.descriptor_b64,'base64'));d.record[field]='f'.repeat(64);const raw=Buffer.from(JSON.stringify(d));
 const bad={...original,descriptor_b64:raw.toString('base64'),descriptor_sha256:sha(raw)};
 assert.equal((await f.fetch('/v1/sets',{method:'POST',headers:auth,body:JSON.stringify(bad)})).status,400);
 }
 assert.equal((await cli('catalog')).sets.length,directories.length);
 await f.db.prepare('UPDATE api_keys SET revoked_at=? WHERE id=?').bind(Date.now(),'0123456789ab').run();assert.equal((await f.fetch('/v1/sets',{headers:auth})).status,401);
 }finally{if(bridge)await new Promise(r=>bridge.close(r));await f.mf.dispose();await fs.rm(temporary,{recursive:true});}
});

test('concurrent anonymous OAuth starts cannot exceed the durable bound',async()=>{const f=await fixture();try{const results=await Promise.all(Array.from({length:40},()=>f.fetch('/auth/github/start')));assert.ok(results.every(r=>[302,429].includes(r.status)));assert.equal((await f.db.prepare('SELECT count(*) n FROM oauth').first()).n,32);}finally{await f.mf.dispose();}});


test('public error and preflight responses preserve cross-origin consumption with hardening headers',async()=>{
 const f=await fixture();try{
  // Malformed auth has no principal but must not bypass public route handling/CORS.
  for(const method of ['GET','HEAD','OPTIONS']){
   const response=await f.fetch('/p/'+'f'.repeat(64)+'/missing',{method,headers:{cookie:'forge_session=; forge_session=attacker',authorization:''}});
   assert.equal(response.status,404);assert.equal(response.headers.get('access-control-allow-origin'),'*');assert.equal(response.headers.get('cross-origin-resource-policy'),'cross-origin');assert.equal(response.headers.get('cache-control'),'no-store');if(method==='HEAD')assert.equal(await response.text(),'');
  }
  // Route-level 204 returns before metadata parsing: no credentials or provider work.
  await f.db.prepare('INSERT INTO contract_publications(id,account_id,name,version,zkir_version,metadata,signature,verification,state,created_at,circuit_count) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind('a'.repeat(64),owner,'example','1.0.0','3.1','{}','synthetic','{}','published',Date.now(),0).run();
  const options=await f.fetch('/p/'+'a'.repeat(64)+'/keys/alpha.prover',{method:'OPTIONS',headers:{origin:'https://app.example'}});assert.equal(options.status,204);assert.equal(await options.text(),'');assert.equal(options.headers.get('access-control-allow-methods'),'GET, HEAD, OPTIONS');assert.equal(f.provider.calls,0);
 }finally{await f.mf.dispose();}
});
test('billing is disabled by default, authenticated and cannot create checkout or payment side effects',async()=>{
 const f=await fixture();try{
  const before=f.provider.calls;assert.equal((await f.fetch('/v1/billing')).status,401);
  for(const headers of [auth,cookie])assert.deepEqual(await(await f.fetch('/v1/billing',{headers})).json(),{schema:1,enabled:false,provider:null});
  for(const method of ['GET','POST'])assert.equal((await f.fetch('/v1/billing/checkout',{method,headers:auth})).status,404);
  assert.equal((await f.fetch('/v1/billing',{method:'POST',headers:auth})).status,404);assert.equal(f.provider.calls,before);
  const {default:actual}=await import('../worker.mjs'),env={DB:f.db,ARTIFACTS:{},EXTERNAL_ORIGIN:origin,OWNER_GITHUB_ID:owner,BILLING_ENABLED:'true',GITHUB_CLIENT_ID:'synthetic',GITHUB_CLIENT_SECRET:'synthetic',SERVER_SECRET:'synthetic-secret-'.repeat(3)};
  const unavailable=await actual.fetch(new Request(origin+'/v1/billing',{headers:auth}),env);assert.equal(unavailable.status,503);assert.equal((await unavailable.json()).error,'billing_not_configured');
 }finally{await f.mf.dispose();}
});
