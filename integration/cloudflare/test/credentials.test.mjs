import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const {default:worker}=await import(process.env.FORGE_TEST_WORKER_MODULE||'../worker.mjs');
const {Miniflare}=await import(process.env.FORGE_TEST_MINIFLARE||'miniflare');
const origin='https://zkir.download',owner='102033808',other='828504';
const token='synthetic-session',csrf='synthetic-csrf',keyID='111111111111';
const hash=s=>createHash('sha256').update(s).digest('hex');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function fixture(){
 const mf=new Miniflare({cf:false,enableDevRegistry:false,telemetry:{enabled:false},unsafeLocalExplorer:false,unsafeObservability:false,workers:[{config:{name:'credential-admission-test',compatibilityDate:'2026-12-15',manifest:{mainModule:'index.mjs',modules:{'index.mjs':{type:'esm',contents:'export default {fetch(){return new Response("synthetic fixture")}}'}}},env:{DB:{type:'d1',name:'credential-test-db'}}}}]});
 const db=await mf.getD1Database('DB');
 for(const sql of(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 const now=(await db.prepare("SELECT CAST((julianday('now')-2440587.5)*86400000 AS INTEGER) AS now").first()).now;
 assert.ok(Number.isSafeInteger(now)&&Math.abs(now-Date.now())<10000,'qualify the executing D1 clock');
 for(const [id,label] of [[owner,'Owner'],[other,'Other']])await db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(id,label,now).run();
 const env={DB:db,ARTIFACTS:{},EXTERNAL_ORIGIN:origin,OWNER_GITHUB_ID:owner,GITHUB_CLIENT_ID:'synthetic',GITHUB_CLIENT_SECRET:'synthetic',SERVER_SECRET:'synthetic-server-secret-'.repeat(3)};
 const session=async(t=token,c=csrf,id=owner)=>{await db.prepare('DELETE FROM sessions WHERE account_id=?').bind(id).run();await db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(hash(t),id,c,Date.now()+3600000).run();};
 await session();await session('other-session','other-csrf',other);
 await db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind(keyID,owner,hash('synthetic-key'),'Old active key','publish status',Date.now()+3600000,1).run();
 const request=(path,options={})=>new Request(origin+path,{method:'POST',headers:{cookie:'forge_session='+token,origin,accept:'text/html',...options.headers},body:options.body??'csrf='+csrf});
 const send=(path,options={})=>worker.fetch(request(path,options),env);
 const keys=()=>db.prepare('SELECT * FROM api_keys WHERE account_id=? ORDER BY id').bind(owner).all().then(r=>r.results);
 return {mf,db,env,session,request,send,keys};
}
function heldBody(f,path){
 const entered=deferred();let controller;
 const body=new ReadableStream({start(c){controller=c;}}),request=f.request(path);
 Object.defineProperty(request,'body',{get(){entered.resolve();return body;}});
 return {entered:entered.promise,result:worker.fetch(request,f.env),resume(){controller.enqueue(new TextEncoder().encode('csrf='+csrf));controller.close();}};
}
function sqlBarrier(db,match,{after=false}={}){
 const entered=deferred(),resume=deferred();
 const wrap=(statement,sql)=>new Proxy(statement,{get(target,key){
  if(key==='bind')return(...args)=>wrap(target.bind(...args),sql);
  if(key==='run'&&match.test(sql))return async()=>{if(!after){entered.resolve();await resume.promise;}const result=await target.run();if(after){entered.resolve();await resume.promise;}return result;};
  const value=target[key];return typeof value==='function'?value.bind(target):value;
 }});
 return {db:{prepare(sql){return wrap(db.prepare(sql),sql);}},entered:entered.promise,resume:()=>resume.resolve()};
}
async function seedKeys(f,total,active){
 await f.db.prepare('DELETE FROM api_keys WHERE account_id=?').bind(owner).run();
 await f.db.prepare(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i+1<?)
 INSERT INTO api_keys SELECT printf('%012x',i+100),?,'synthetic-hash','History key','publish status',?,CASE WHEN i<? THEN NULL ELSE 1 END,i FROM n`).bind(total,owner,Date.now()+3600000,active).run();
}
test('held mutation bodies cannot grant or revoke after logout, expiry or replacement session',async()=>{
 const f=await fixture();try{
  for(const path of ['/api/keys','/api/keys/'+keyID+'/revoke'])for(const change of ['logout','expire','relogin']){
   await f.session();const before=await f.keys();const held=heldBody(f,path);await held.entered;
   if(change==='logout')assert.equal((await f.send('/auth/logout')).status,303);
   if(change==='expire')await f.db.prepare('UPDATE sessions SET expires_at=0 WHERE token_hash=?').bind(hash(token)).run();
   if(change==='relogin')await f.session('replacement','replacement-csrf');
   held.resume();const response=await held.result;assert.equal(response.status,401,path+' '+change);assert.doesNotMatch(await response.text(),/fk_[a-f0-9]{12}_/);
   assert.deepEqual(await f.keys(),before,'no stale mutation may change a key row');
  }
 }finally{await f.mf.dispose();}
});
test('live session and expiry are checked at real SQL execution, not a prior JS read',async()=>{
 const f=await fixture();try{
  for(const path of ['/api/keys','/api/keys/'+keyID+'/revoke'])for(const change of ['logout','expire','relogin']){
   await f.session();const before=await f.keys();
   const gate=sqlBarrier(f.db,/^(INSERT INTO api_keys|UPDATE api_keys SET revoked_at)/);
   const pending=worker.fetch(f.request(path),{...f.env,DB:gate.db});await gate.entered;
   if(change==='logout')assert.equal((await f.send('/auth/logout')).status,303);
   if(change==='expire')await f.db.prepare('UPDATE sessions SET expires_at=0 WHERE token_hash=?').bind(hash(token)).run();
   if(change==='relogin')await f.session('replacement','replacement-csrf');
   gate.resume();const response=await pending;assert.equal(response.status,401,path+' '+change);assert.deepEqual(await f.keys(),before);
  }
 }finally{await f.mf.dispose();}
});
test('a grant already admitted before logout may finish without retroactive cancellation',async()=>{
 const f=await fixture();try{
  const gate=sqlBarrier(f.db,/^INSERT INTO api_keys/,{after:true});
  const pending=worker.fetch(f.request('/api/keys'),{...f.env,DB:gate.db});await gate.entered;
  assert.equal((await f.send('/auth/logout')).status,303);gate.resume();const response=await pending;assert.equal(response.status,200);
  const secret=(await response.text()).match(/fk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}/)?.[0];assert.ok(secret);
  assert.equal((await f.keys()).length,2);assert.equal((await f.db.prepare('SELECT count(*) n FROM sessions WHERE account_id=?').bind(owner).first()).n,0);
 }finally{await f.mf.dispose();}
});
test('active and historical quota boundaries admit exactly one concurrent key without deleting history',async()=>{
 for(const [total,active,code] of [[19,19,'key_limit'],[1999,2,'key_history_limit']]){
  const f=await fixture();try{
   await seedKeys(f,total,active);const responses=await Promise.all([f.send('/api/keys'),f.send('/api/keys')]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,429]);
   const refused=responses.find(r=>r.status===429);assert.match(await refused.text(),code==='key_limit'?/active key limit/:/history limit/);
   const granted=responses.find(r=>r.status===200);assert.match(await granted.text(),/fk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}/);
   assert.equal((await f.keys()).length,total+1);assert.equal((await f.send('/api/keys')).status,429);
   const row=(await f.keys()).find(k=>k.revoked_at===null);assert.equal((await f.send('/api/keys/'+row.id+'/revoke')).status,303);
   assert.equal((await f.send('/api/keys')).status,code==='key_limit'?200:429);assert.equal((await f.keys()).length,total+(code==='key_limit'?2:1));
  }finally{await f.mf.dispose();}
 }
});
test('expired and revoked rows consume history only, and all old active keys remain visible/revocable',async()=>{
 const f=await fixture();try{
  await seedKeys(f,35,0);
  await f.db.prepare('UPDATE api_keys SET revoked_at=NULL,expires_at=1 WHERE id=?').bind('000000000064').run();
  await f.db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind(keyID,owner,hash('not-rendered'),'Old active <unsafe>','publish status',Date.now()+3600000,-1).run();
  await f.db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('222222222222',other,hash('foreign-secret'),'Foreign label','publish status',Date.now()+3600000,Date.now()).run();
  const response=await worker.fetch(new Request(origin+'/?view=keys',{headers:{cookie:'forge_session='+token}}),f.env);assert.equal(response.status,200);const html=await response.text();
  assert.match(html,/<strong>1<\/strong> active key/);assert.match(html,/Old active &lt;unsafe&gt;/);assert.match(html,new RegExp('/api/keys/'+keyID+'/revoke'));assert.equal((html.match(/class="key-row"/g)||[]).length,21);
  for(const text of ['Foreign label','foreign-secret',hash('not-rendered')])assert.ok(!html.includes(text));
  assert.equal((await f.send('/api/keys/'+keyID+'/revoke')).status,303);assert.equal((await f.keys()).length,36);
  assert.equal((await f.send('/api/keys')).status,200,'dead rows do not exhaust active capacity');
 }finally{await f.mf.dispose();}
});
test('scoped logout is safe when repeated/expired and preserves replacement sessions and API keys',async()=>{
 const f=await fixture();try{
  const before=await f.keys();const held=heldBody(f,'/auth/logout');await held.entered;await f.session('replacement','replacement-csrf');held.resume();assert.equal((await held.result).status,303);
  assert.ok(await f.db.prepare('SELECT 1 FROM sessions WHERE token_hash=?').bind(hash('replacement')).first());
  assert.equal((await f.send('/auth/logout')).status,303,'old token already absent');assert.deepEqual(await f.keys(),before);
  assert.ok(await f.db.prepare('SELECT 1 FROM sessions WHERE token_hash=?').bind(hash('other-session')).first());
  assert.equal((await f.send('/api/keys',{headers:{cookie:'forge_session=replacement'},body:'csrf=replacement-csrf'})).status,200,'replacement session still authorizes a fresh write');
  await f.db.prepare('UPDATE sessions SET expires_at=0 WHERE token_hash=?').bind(hash('replacement')).run();
  assert.equal((await f.send('/auth/logout',{headers:{cookie:'forge_session=replacement'},body:'csrf=replacement-csrf'})).status,303);
  assert.equal(await f.db.prepare('SELECT 1 FROM sessions WHERE token_hash=?').bind(hash('replacement')).first(),null);
 }finally{await f.mf.dispose();}
});
test('browser authority and foreign-key refusals remain intact; database failure is not an empty list',async()=>{
 const f=await fixture();try{
  const before=await f.keys();
  for(const path of ['/api/keys','/api/keys/'+keyID+'/revoke','/auth/logout']){
   assert.equal((await f.send(path,{headers:{origin:'null'}})).status,403);
   assert.equal((await f.send(path,{body:'csrf=wrong'})).status,403);
   assert.equal((await f.send(path,{headers:{authorization:'Bearer synthetic'}})).status,401);
  }
  assert.equal((await f.send('/api/keys/'+keyID+'/revoke',{headers:{cookie:'forge_session=other-session'},body:'csrf=other-csrf'})).status,404);assert.deepEqual(await f.keys(),before);
  const failing={prepare(sql){if(sql.startsWith('WITH observed'))throw Error('synthetic DB fault');return f.db.prepare(sql);}};
  const response=await worker.fetch(new Request(origin+'/?view=keys',{headers:{cookie:'forge_session='+token}}),{...f.env,DB:failing});assert.notEqual(response.status,200);assert.doesNotMatch(await response.text(),/0<\/strong> active|No CLI keys yet/);
 }finally{await f.mf.dispose();}
});


test('ambiguous and oversized credentials cannot select a session or touch auth storage',async()=>{
 const f=await fixture();try{
  const before=await f.keys();let queries=0;
  const forbidden={prepare(){queries++;throw Error('auth storage must not be touched');}};
  const env={...f.env,DB:forbidden};
  const malformed=[
   {cookie:`forge_session=${token}; forge_session=other-session`},
   {cookie:`forge_session=; forge_session=${token}`},
   {cookie:`forge_session=${token}; forge_session=`},
   {cookie:`forge_session=${'x'.repeat(129)}`},
   {cookie:'forge_session='},
   {cookie:`forge_session=${token}`,authorization:''},
   {cookie:'forge_session=',authorization:'Bearer fk_111111111111_'+'a'.repeat(43)},
   {authorization:'x'.repeat(129)},
  ];
  for(const headers of malformed){
   const response=await worker.fetch(new Request(origin+'/v1/sets',{headers}),env);
   assert.equal(response.status,401,JSON.stringify(headers));
  }
  for(const cookie of [`forge_session=${token}; forge_session=other-session`,`forge_session=; forge_session=${token}`,`forge_session=${'x'.repeat(129)}`]){
   const response=await worker.fetch(new Request(origin+'/auth/logout',{method:'POST',headers:{cookie,origin},body:'csrf='+csrf}),env);assert.equal(response.status,401);
  }
  assert.equal(queries,0);assert.deepEqual(await f.keys(),before);
  // Unrelated cookie names and duplicate third-party cookies do not change a valid session.
  for(const cookie of [`__proto__=x; constructor=y; third=a; third=b; forge_session=${token}`,`forge_session=${token}; other=a=b`]){
   const response=await worker.fetch(new Request(origin+'/v1/sets',{headers:{cookie}}),f.env);assert.equal(response.status,200);
  }
  const valid='fk_222222222222_'+'a'.repeat(43);
  await f.db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('222222222222',owner,hash(valid),'Bearer control','publish status',Date.now()+3600000,Date.now()).run();
  assert.equal((await worker.fetch(new Request(origin+'/v1/sets',{headers:{authorization:'Bearer '+valid}}),f.env)).status,200);
  assert.equal((await worker.fetch(new Request(origin+'/v1/sets',{headers:{authorization:'Bearer '+valid,cookie:'forge_session='}}),env)).status,401);assert.equal(queries,0);
 }finally{await f.mf.dispose();}
});

test('OAuth callback bounds reject before state lookup while valid denial still consumes once',async()=>{
 const f=await fixture();try{
  let queries=0;const env={...f.env,DB:{prepare(){queries++;throw Error('malformed callback must not touch state');}}};
  const cookie='forge_oauth=browser';
  const paths=[
   '/auth/github/callback?state=',
   '/auth/github/callback?state='+('x'.repeat(129))+'&code=code',
   '/auth/github/callback?state=s&state=t&code=code',
   '/auth/github/callback?state=s&code=',
   '/auth/github/callback?state=s&code='+('x'.repeat(2049)),
   '/auth/github/callback?state=s&code=a&code=b',
  ];
  for(const path of paths)assert.equal((await worker.fetch(new Request(origin+path,{headers:{cookie}}),env)).status,401);
  for(const bad of ['forge_oauth=; forge_oauth=browser','forge_oauth=browser; forge_oauth=browser','forge_oauth='+('x'.repeat(129))])assert.equal((await worker.fetch(new Request(origin+'/auth/github/callback?state=s&code=code',{headers:{cookie:bad}}),env)).status,401);
  assert.equal(queries,0);
  const start=await worker.fetch(new Request(origin+'/auth/github/start'),f.env),target=new URL(start.headers.get('location')),browser=start.headers.get('set-cookie').split(';')[0];
  const request=()=>new Request(origin+'/auth/github/callback?state='+target.searchParams.get('state')+'&error=access_denied',{headers:{cookie:browser}});
  assert.equal((await worker.fetch(request(),f.env)).status,401);assert.equal((await f.db.prepare('SELECT count(*) n FROM oauth').first()).n,0);assert.equal((await worker.fetch(request(),f.env)).status,401);
 }finally{await f.mf.dispose();}
});


test('browser hardening headers cover successful pages, redirects and rejection responses',async()=>{
 const f=await fixture();try{
  const requests=[new Request(origin+'/'),new Request(origin+'/auth/github/start'),new Request(origin+'/v1/sets'),new Request(origin+'/auth/github/callback?state=bad')];
  const statuses=[200,302,401,401];
  for(let i=0;i<requests.length;i++){
   const response=await worker.fetch(requests[i],f.env);assert.equal(response.status,statuses[i]);
   assert.equal(response.headers.get('strict-transport-security'),'max-age=2592000');assert.equal(response.headers.get('referrer-policy'),response.headers.get('content-type')?.startsWith('text/html')?'same-origin':'no-referrer');
   assert.equal(response.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
   assert.equal(response.headers.get('cross-origin-opener-policy'),'same-origin');assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin');
   assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(response.headers.get('x-content-type-options'),'nosniff');assert.equal(response.headers.get('cache-control'),'no-store');
  }
 }finally{await f.mf.dispose();}
});

// Native browser evidence separately demonstrates that no-referrer produces Origin:null.
// These actual Worker response controls bind every form-bearing document policy.
test('HTML forms retain same-origin policy while JSON and rejected null-Origin requests stay private',async()=>{
 const f=await fixture();try{
  for(const path of ['/', '/?view=keys', '/getting-started']){const r=await worker.fetch(new Request(origin+path,{headers:{cookie:'forge_session='+token}}),f.env);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/^text\/html/);assert.equal(r.headers.get('referrer-policy'),'same-origin');}
  const minted=await f.send('/api/keys');assert.equal(minted.status,200);assert.match(await minted.text(),/fk_[a-f0-9]{12}_/);assert.equal(minted.headers.get('referrer-policy'),'same-origin');
  const refused=await f.send('/api/keys',{headers:{origin:'null'}});assert.equal(refused.status,403);assert.equal(refused.headers.get('referrer-policy'),'same-origin');
  const json=await worker.fetch(new Request(origin+'/v1/sets'),f.env);assert.equal(json.status,401);assert.equal(json.headers.get('referrer-policy'),'no-referrer');
  const denied=await worker.fetch(new Request(origin+'/api/keys',{method:'POST',headers:{cookie:'forge_session='+token,origin:'null'},body:'csrf='+csrf}),f.env);assert.equal(denied.status,403);assert.equal(denied.headers.get('referrer-policy'),'no-referrer');
 }finally{await f.mf.dispose();}
});
