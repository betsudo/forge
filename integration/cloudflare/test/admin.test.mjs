import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {Miniflare} from 'miniflare';
import worker from '../worker.mjs';
import {adminScript} from '../admin.mjs';

const origin='https://zkir.download',admin='102033808',other='828504';
const hash=s=>createHash('sha256').update(s).digest('hex');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function fixture(){
 const mf=new Miniflare({cf:false,enableDevRegistry:false,telemetry:{enabled:false},unsafeLocalExplorer:false,unsafeObservability:false,workers:[{config:{name:'admin-observation-test',compatibilityDate:'2026-12-15',manifest:{mainModule:'index.mjs',modules:{'index.mjs':{type:'esm',contents:'export default {fetch(){return new Response("synthetic fixture")}}'}}},env:{DB:{type:'d1',name:'admin-test-db'}}}}]});
 const db=await mf.getD1Database('DB');
 for(const sql of(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 const now=Date.now(),key='fk_123456789abc_'+'A'.repeat(43);
 for(const [id,label]of[[admin,'yshyn-iohk'],[other,'Shinbuev']]){
  await db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(id,label,now).run();
  await db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(hash('session-'+id),id,'csrf-'+id,now+3600000).run();
 }
 await db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('123456789abc',admin,hash(key),'Synthetic key','publish status',now+3600000,now).run();
 const env={DB:db,ARTIFACTS:{},EXTERNAL_ORIGIN:origin,OWNER_GITHUB_ID:admin,ADMIN_GITHUB_ID:admin,BILLING_ENABLED:'false',GITHUB_CLIENT_ID:'synthetic-client',GITHUB_CLIENT_SECRET:'synthetic-client-secret',SERVER_SECRET:'synthetic-server-secret-'.repeat(3)};
 const send=(path='/v1/admin/overview',{id=admin,headers={},method='GET',override={},body}={})=>worker.fetch(new Request(origin+path,{method,headers:{...(id?{cookie:'forge_session=session-'+id}:{}),...headers},...(body===undefined?{}:{body})}),{...env,...override});
 const snapshot=async()=>Object.fromEntries(await Promise.all(['accounts','sessions','api_keys','publications','contract_publications','contract_aliases','contract_file_receipts','storage_reservations','oauth'].map(async table=>[table,(await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results])));
 const publication=async({id='a'.repeat(64),account=admin,name='midnight-did',state='published',bytes=1234,metadata='{}',reservation=true,created=now}={})=>{
  await db.prepare('INSERT INTO contract_publications VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,account,name,'1.0.0','3.1',metadata,'synthetic-signature','{}',state,1,created,state==='published'?created:null).run();
  if(reservation)await db.prepare('INSERT INTO storage_reservations VALUES(?,?,?,?,?,?)').bind('contract',id,account,id,bytes,created).run();
 };
 return {mf,db,env,send,snapshot,publication,key,now};
}

test('admin routes require current explicit numeric-ID browser authority, not bearer or client roles',async()=>{
 const f=await fixture();try{
  const before=await f.snapshot();
  for(const path of ['/admin','/v1/admin/overview']){
   assert.equal((await f.send(path,{id:null})).status,401);
   assert.equal((await f.send(path,{id:other})).status,403);
   assert.equal((await f.send(path,{id:other,headers:{'x-role':'admin','x-github-id':admin}})).status,403);
   for(const value of ['','Bearer '+f.key,'Bearer invalid'])assert.equal((await f.send(path,{headers:{authorization:value}})).status,401);
   assert.equal((await f.send(path,{id:null,headers:{authorization:'Bearer '+f.key}})).status,401);
   for(const method of ['POST','PUT','DELETE']){const response=await f.send(path,{method});assert.equal(response.status,405);assert.equal(response.headers.get('allow'),'GET');}
  }
  const ordinary=await f.send('/');assert.equal(ordinary.status,200);assert.doesNotMatch(await ordinary.text(),/href="\/admin">Admin/);
  const peer=await f.send('/',{id:other});assert.equal(peer.status,200);assert.doesNotMatch(await peer.text(),/href="\/admin">Admin/);
  assert.deepEqual(await f.snapshot(),before,'read-only and forbidden requests must not mutate durable data');
 }finally{await f.mf.dispose();}
});

test('missing/malformed admin config fails closed without breaking normal pages or inheriting legacy owner',async()=>{
 const f=await fixture();try{
  for(const value of [undefined,'','0','0102033808','yshyn-iohk','9007199254740992']){
   const override={ADMIN_GITHUB_ID:value};
   assert.equal((await f.send('/v1/admin/overview',{override})).status,503);
   const page=await f.send('/',{override});assert.equal(page.status,200);assert.doesNotMatch(await page.text(),/href="\/admin">Admin/);
   assert.equal((await f.send('/getting-started',{id:null,override})).status,200);
  }
  const changed={ADMIN_GITHUB_ID:other};
  assert.equal((await f.send('/v1/admin/overview',{override:changed})).status,403);
  assert.equal((await f.send('/v1/admin/overview',{id:other,override:changed})).status,200,'explicit configured ID, not owner ID, grants admin');
 }finally{await f.mf.dispose();}
});

test('actual snapshot counts retained inventory, drafts, legacy sets and only live keys without exposing secrets',async()=>{
 const f=await fixture();try{
  await f.publication();await f.publication({id:'b'.repeat(64),account:other,state:'draft',bytes:765});
  const receipt=JSON.stringify({members:Object.fromEntries(['source','binary_ir','prover','verifier'].map(k=>[k,{bytes:10}]))});
  await f.db.prepare('INSERT INTO publications VALUES(?,?,?,?,?,?,?,?)').bind('c'.repeat(64),admin,'legacy','zkir31','d'.repeat(64),'e'.repeat(64),receipt,f.now).run();
  for(const [id,expires,revoked]of[['222222222222',0,null],['333333333333',f.now+3600000,1]])await f.db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,?,?)').bind(id,other,'not-exposed-hash','Old key','status',expires,revoked,f.now).run();
  const before=await f.snapshot(),response=await f.send();assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const raw=await response.text(),d=JSON.parse(raw);
  assert.equal(d.accounts,2);assert.equal(d.account_limit,15);assert.equal(d.used_bytes,2039);assert.equal(d.account_storage_limit_bytes,50000000000);
  assert.equal(d.contract_publications,1);assert.equal(d.contract_drafts,1);assert.equal(d.legacy_sets,1);assert.equal(d.active_keys,1);
  assert.equal(d.account_rows.length,2);assert.equal(d.publication_rows.length,3);assert.equal(d.account_rows_truncated,false);assert.equal(d.publication_rows_truncated,false);
  assert.ok(d.as_of_ms>=f.now&&d.as_of_ms<=Date.now()+1000);
  assert.equal(d.account_rows.reduce((n,a)=>n+a.used_bytes,0),d.used_bytes);
  assert.doesNotMatch(raw,/token_hash|not-exposed-hash|synthetic-signature|"csrf"|"metadata"|"receipt"|session-102033808|fk_123456789abc_/);
  assert.deepEqual(await f.snapshot(),before);
 }finally{await f.mf.dispose();}
});

test('snapshot remains coherent across actual concurrent account changes',async()=>{
 const f=await fixture();try{
  for(let i=0;i<5;i++){
   const id=String(1000+i);
   const [response]=await Promise.all([f.send(),f.db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(id,'Concurrent '+i,f.now+i+1).run()]);
   assert.equal(response.status,200);const d=await response.json();assert.equal(d.accounts,d.account_rows.length);
  }
 }finally{await f.mf.dispose();}
});

test('admin refuses disclosure after logout, expiry or session rotation while collecting data',async()=>{
 for(const change of ['logout','expiry','rotation']){
  const f=await fixture();try{
   const entered=deferred(),resume=deferred();
   const db={prepare:sql=>f.db.prepare(sql),batch:async statements=>{const answer=await f.db.batch(statements);entered.resolve();await resume.promise;return answer;}};
   const pending=f.send('/v1/admin/overview',{override:{DB:db}});await entered.promise;
   if(change==='logout')assert.equal((await f.send('/auth/logout',{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:'csrf=csrf-'+admin})).status,303);
   else if(change==='expiry')await f.db.prepare('UPDATE sessions SET expires_at=0 WHERE account_id=?').bind(admin).run();
   else await f.db.prepare('UPDATE sessions SET token_hash=?,csrf=? WHERE account_id=?').bind(hash('replacement'),'replacement-csrf',admin).run();
   resume.resolve();const result=await pending;assert.equal(result.status,401,change);assert.deepEqual(await result.json(),{error:'admin_session_required'});
  }finally{await f.mf.dispose();}
 }
});

test('invalid accounting or query envelopes yield unavailable instead of partial or zero success',async()=>{
 const f=await fixture();try{
  for(const metadata of ['{}','{']){
   await f.db.prepare('DELETE FROM contract_publications').run();
   await f.publication({metadata,reservation:false});
   const result=await f.send();assert.equal(result.status,503);assert.deepEqual(await result.json(),{error:'admin_unavailable'});
  }
  await f.db.prepare('DELETE FROM contract_publications').run();
  for(const result of [null,[],[{success:false,results:[]}],Array(4).fill({success:true,results:[]})]){
   const response=await f.send('/v1/admin/overview',{override:{DB:{prepare:sql=>f.db.prepare(sql),batch:async()=>result}}});
   assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'admin_unavailable'});
  }
  const authFailure={prepare(){throw Error('private authentication database details');}};
  for(const path of ['/admin','/v1/admin/overview']){
   const refused=await f.send(path,{override:{DB:authFailure}});assert.equal(refused.status,503);assert.doesNotMatch(await refused.text(),/private authentication/);
   assert.equal((await f.send(path,{headers:{authorization:''},override:{DB:authFailure}})).status,401,'bearer header rejected before any database query');
  }
  const fail={prepare:sql=>f.db.prepare(sql),batch:async()=>{throw Error('private SQL details');}};
  const html=await f.send('/admin',{override:{DB:fail}});assert.equal(html.status,503);const body=await html.text();assert.match(body,/temporarily unavailable/);assert.doesNotMatch(body,/private SQL details|No accounts yet/);
 }finally{await f.mf.dispose();}
});

test('account/publication projections are bounded, escaped and explicit about truncation',async()=>{
 const f=await fixture();try{
  await f.db.prepare('UPDATE accounts SET label=? WHERE id=?').bind('<img src=x onerror=alert(1)>',admin).run();
  for(let i=0;i<23;i++){
   await f.db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(String(10000+i),'Account '+i,f.now-i-1).run();
   await f.publication({id:(i+1).toString(16).padStart(64,'0'),name:'<img src=x onerror=alert(1)>',created:f.now+i});
  }
  const d=await(await f.send()).json();assert.equal(d.accounts,25);assert.equal(d.account_rows.length,20);assert.equal(d.publication_rows.length,20);assert.equal(d.account_rows_truncated,true);assert.equal(d.publication_rows_truncated,true);
  const response=await f.send('/admin');assert.equal(response.status,200);const html=await response.text();assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);assert.doesNotMatch(html,/<img src=x/);assert.match(html,/20 most recent/);assert.match(html,/Administration · read-only/);assert.match(html,/role="region" aria-labelledby="admin-accounts-heading"/);assert.match(html,/role="region" aria-labelledby="admin-publications-heading"/);assert.equal((html.match(/class="table-wrap admin-table" tabindex="0"/g)||[]).length,2);assert.match(html,/href="\/">Return to publications/);assert.ok(html.length<50000,'bounded rendered output');
 }finally{await f.mf.dispose();}
});

test('friendly unauthorized pages and empty success distinguish access, unavailable and real zero',async()=>{
 const f=await fixture();try{
  const missing=await f.send('/admin',{id:null});assert.equal(missing.status,401);assert.match(await missing.text(),/Sign in to continue/);
  const denied=await f.send('/admin',{id:other});assert.equal(denied.status,403);assert.match(await denied.text(),/for administrators/);
  const d=await(await f.send()).json();assert.equal(d.used_bytes,0);assert.equal(d.contract_publications,0);
  const empty=await f.send('/admin');assert.match(await empty.text(),/No publications yet/);
 }finally{await f.mf.dispose();}
});

test('admin private DOM is cleared on pagehide and revalidated on bfcache restoration',()=>{
 const events={},changes=[];let reloads=0;
 const root={replaceChildren:n=>changes.push(n)};
 vm.runInNewContext(adminScript,{document:{querySelector:s=>s==='[data-admin-content]'?root:null,createTextNode:s=>s},window:{addEventListener:(name,fn)=>events[name]=fn,location:{reload:()=>reloads++}}});
 events.pagehide();assert.deepEqual(changes,['Rechecking administrator access…']);events.pageshow({persisted:false});assert.equal(reloads,0);events.pageshow({persisted:true});assert.equal(reloads,1);
});
