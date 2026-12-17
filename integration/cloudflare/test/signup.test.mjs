import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {generateKey,readKey,readPrivateKey,createMessage,sign} from 'openpgp';
const {Miniflare}=await import(process.env.FORGE_TEST_MINIFLARE||'miniflare');
const origin='https://zkir.download',owner='102033808',sourceRoot=fileURLToPath(new URL('../../',import.meta.url)),hash=value=>createHash('sha256').update(value).digest('hex');
const identities=new Map();
async function fixture({allowOrphans=false}={}){
 const modules={'cloudflare/worker.mjs':{type:'esm',contents:await fs.readFile(new URL('../.cloudflare/output/v1/workers/default/bundle/index.js',import.meta.url),'utf8')}};
 const mf=new Miniflare({cf:false,enableDevRegistry:false,telemetry:{enabled:false},unsafeLocalExplorer:false,unsafeObservability:false,workers:[{config:{name:'signup-test',compatibilityDate:'2026-12-15',manifest:{mainModule:'cloudflare/worker.mjs',modulesRoot:sourceRoot,modules},env:{DB:{type:'d1',name:'signup-db'},ARTIFACTS:{type:'r2',name:'signup-artifacts'},EXTERNAL_ORIGIN:{type:'text',value:origin},OWNER_GITHUB_ID:{type:'text',value:owner},SERVER_SECRET:{type:'text',value:'synthetic-server-secret-'.repeat(3)},GITHUB_CLIENT_ID:{type:'text',value:'client'},GITHUB_CLIENT_SECRET:{type:'text',value:'secret'}}},dev:{outboundService:{type:'fetcher',handler:async request=>{
  if(request.url==='https://github.com/login/oauth/access_token'){const {code}=await request.json();return Response.json({access_token:'token-'+code});}
  const url=new URL(request.url);
  if(url.pathname.startsWith('/user/'))return Response.json([...identities.values()].find(x=>String(x.id)===url.pathname.slice(6))??{id:null});
  if(url.pathname.startsWith('/users/')){const login=decodeURIComponent(url.pathname.split('/')[2]);return Response.json([...identities.values()].find(x=>x.login===login)?.keys??[]);}
  const code=request.headers.get('authorization')?.slice('Bearer token-'.length);return Response.json(identities.get(code)??{id:null,login:'invalid'});
 }}}}]});
 const db=await mf.getD1Database('DB');// Corrupt-credential fixture alone omits account foreign keys; normal fixtures use exact production schema.
 for(const sql of(allowOrphans?(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).replaceAll(' REFERENCES accounts(id)',''):await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 const fetch=(path,init)=>mf.dispatchFetch(origin+path,{redirect:'manual',...init});
 const login=async(code,accept='application/json')=>{const start=await fetch('/auth/github/start'),target=new URL(start.headers.get('location'));return fetch('/auth/github/callback?state='+target.searchParams.get('state')+'&code='+code,{headers:{cookie:start.headers.get('set-cookie').split(';')[0],accept}});};
 return {mf,db,fetch,login};
}
async function seed(db,count=29){for(let i=0;i<count;i++){const id=i===0?owner:i===1?'828504':String(200000+i);await db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(id,'Seed '+i,1).run();}}
const cookie=response=>response.headers.get('set-cookie')?.split(';')[0];
test('29 to 30 concurrent distinct callbacks admit one, return friendly full, and returning member still rotates',async()=>{
 const f=await fixture();try{await seed(f.db);identities.set('a',{id:900001,login:'A'});identities.set('b',{id:900002,login:'B'});
  const results=await Promise.all([f.login('a','text/html'),f.login('b','text/html')]);assert.deepEqual(results.map(r=>r.status).sort(),[303,503]);
  const full=results.find(r=>r.status===503);assert.equal(full.headers.get('retry-after'),'3600');const body=await full.text();assert.match(body,/preview is full/i);assert.match(body,/Existing members can still sign in/);assert.doesNotMatch(body,/remaining|automatically/);assert.equal(cookie(full),undefined);
  assert.equal((await f.db.prepare('SELECT count(*) n FROM accounts').first()).n,30);assert.equal((await f.db.prepare('SELECT count(*) n FROM sessions').first()).n,1);
  const oldCookie=cookie(results.find(r=>r.status===303));const admitted=(await f.db.prepare("SELECT id FROM accounts WHERE id IN ('900001','900002')").first()).id;const oldCSRF=(await f.db.prepare('SELECT csrf FROM sessions WHERE account_id=?').bind(admitted).first()).csrf;await f.db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('abcdefabcdef',admitted,hash('synthetic-stale-revoke'),'Existing key','status publish',Date.now()+3600000,1).run();identities.set('return',{id:Number(admitted),login:'Updated label'});const createdBefore=(await f.db.prepare('SELECT created_at FROM accounts WHERE id=?').bind(admitted).first()).created_at;const again=await f.login('return');assert.equal(again.status,303);assert.ok(cookie(again));assert.equal((await f.fetch('/v1/sets',{headers:{cookie:oldCookie}})).status,401);assert.equal((await f.fetch('/v1/sets',{headers:{cookie:cookie(again)}})).status,200);const beforeKeys=(await f.db.prepare('SELECT * FROM api_keys').all()).results;for(const path of ['/api/keys','/api/keys/abcdefabcdef/revoke']){const denied=await f.fetch(path,{method:'POST',headers:{cookie:oldCookie,origin},body:'csrf='+oldCSRF});assert.equal(denied.status,401);}assert.deepEqual((await f.db.prepare('SELECT * FROM api_keys').all()).results,beforeKeys);assert.equal((await f.db.prepare('SELECT created_at FROM accounts WHERE id=?').bind(admitted).first()).created_at,createdBefore);assert.equal((await f.db.prepare('SELECT count(*) n FROM accounts').first()).n,30);assert.equal((await f.db.prepare('SELECT label FROM accounts WHERE id=?').bind(admitted).first()).label,'Updated label');assert.equal((await f.db.prepare('SELECT count(*) n FROM sessions WHERE account_id=?').bind(admitted).first()).n,1);
 }finally{await f.mf.dispose();}
});
test('same identity consumes one slot, session failure rolls account back, and invalid provider ids are denied',async()=>{
 const f=await fixture();try{await seed(f.db,28);identities.set('same-a',{id:910001,login:'Same'});identities.set('same-b',{id:910001,login:'Same'});const same=await Promise.all([f.login('same-a'),f.login('same-b')]);assert.ok(same.every(r=>r.status===303));const authorities=await Promise.all(same.map(r=>f.fetch('/v1/sets',{headers:{cookie:cookie(r)}})));assert.deepEqual(authorities.map(r=>r.status).sort(),[200,401]);assert.equal((await f.db.prepare("SELECT count(*) n FROM accounts WHERE id='910001'").first()).n,1);assert.equal((await f.db.prepare("SELECT count(*) n FROM sessions WHERE account_id='910001'").first()).n,1);
  await f.db.prepare("CREATE TRIGGER refuse_session BEFORE INSERT ON sessions WHEN NEW.account_id='910002' BEGIN SELECT RAISE(ABORT,'synthetic session failure'); END").run();identities.set('rollback',{id:910002,login:'Rollback'});const failed=await f.login('rollback');assert.equal(failed.status,503);assert.equal((await failed.json()).error,'signin_unavailable');assert.equal((await f.db.prepare("SELECT count(*) n FROM accounts WHERE id='910002'").first()).n,0);
  for(const [code,id] of [['zero',0],['negative',-1],['fraction',1.5],['string','910003'],['unsafe',Number.MAX_SAFE_INTEGER+1]]){identities.set(code,{id,login:'Forged',role:'admin'});const denied=await f.login(code);assert.equal(denied.status,403,code);}
 }finally{await f.mf.dispose();}
});
test('membership joins reject explicitly corrupt orphan fixtures and new members work without a legacy allowlist',async()=>{
 const f=await fixture({allowOrphans:true});try{identities.set('new',{id:920001,login:'New'});const admitted=await f.login('new');assert.equal(admitted.status,303);const page=await f.fetch('/',{headers:{cookie:cookie(admitted)}});assert.equal(page.status,200);const html=await page.text();assert.match(html,/Publications/);const csrf=html.match(/name="csrf" value="([^"]+)"/)?.[1];assert.ok(csrf);const minted=await f.fetch('/api/keys',{method:'POST',headers:{cookie:cookie(admitted),origin},body:'csrf='+csrf});assert.equal(minted.status,200);const key=(await minted.text()).match(/fk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}/)?.[0];assert.ok(key);assert.equal((await f.fetch('/v1/sets',{headers:{authorization:'Bearer '+key}})).status,200);
  await f.db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind('999999','Former member',1).run();await f.db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(hash('raw-orphan'),'999999','csrf',Date.now()+10000).run();await f.db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('abcdefabcdef','999999',hash('fk_abcdefabcdef_'+'a'.repeat(43)),'Orphan','status publish',Date.now()+10000,1).run();await f.db.prepare("DELETE FROM accounts WHERE id='999999'").run();
  assert.equal((await f.fetch('/v1/sets',{headers:{cookie:'forge_session=raw-orphan'}})).status,401);assert.equal((await f.fetch('/v1/sets',{headers:{authorization:'Bearer fk_abcdefabcdef_'+'a'.repeat(43)}})).status,401);
 }finally{await f.mf.dispose();}
});

test('many distinct callbacks stop at30; full existing-member failure restores label and session',async()=>{
 const f=await fixture();try{await seed(f.db,27);
  const codes=Array.from({length:8},(_,i)=>'many-'+i);for(const [i,code] of codes.entries())identities.set(code,{id:930000+i,login:code});
  const responses=await Promise.all(codes.map(code=>f.login(code)));assert.equal(responses.filter(r=>r.status===303).length,3);assert.equal(responses.filter(r=>r.status===503).length,5);assert.equal((await f.db.prepare('SELECT count(*) n FROM accounts').first()).n,30);
  const row=await f.db.prepare('SELECT * FROM accounts WHERE id>=? ORDER BY id LIMIT 1').bind('930000').first();const before=(await f.db.prepare('SELECT * FROM sessions WHERE account_id=?').bind(row.id).all()).results;
  await f.db.prepare("CREATE TRIGGER existing_session_failure BEFORE INSERT ON sessions WHEN NEW.account_id='"+row.id+"' BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END").run();
  identities.set('existing-failure',{id:Number(row.id),login:'Must rollback'});const failed=await f.login('existing-failure');assert.equal(failed.status,503);assert.equal((await failed.json()).error,'signin_unavailable');assert.equal(cookie(failed),undefined);assert.deepEqual(await f.db.prepare('SELECT * FROM accounts WHERE id=?').bind(row.id).first(),row);assert.deepEqual((await f.db.prepare('SELECT * FROM sessions WHERE account_id=?').bind(row.id).all()).results,before);
  identities.set('fresh-full',{id:939999,login:'Full'});const jsonFull=await f.login('fresh-full');assert.equal(jsonFull.status,503);assert.deepEqual(await jsonFull.json(),{error:'preview_full'});assert.equal(jsonFull.headers.get('retry-after'),'3600');
 }finally{await f.mf.dispose();}
});

async function mint(f,session){
 const html=await(await f.fetch('/?view=keys',{headers:{cookie:session}})).text(),csrf=html.match(/name="csrf" value="([^"]+)"/)?.[1];assert.ok(csrf);
 const response=await f.fetch('/api/keys',{method:'POST',headers:{cookie:session,origin},body:'csrf='+csrf});assert.equal(response.status,200);const key=(await response.text()).match(/fk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}/)?.[0];assert.ok(key);return {key,csrf,session};
}
async function signedPackage(identity,pair){
 const bytes=x=>Buffer.from(x),files=new Map([['keys/alpha.prover',bytes('synthetic-prover-not-proof')],['keys/alpha.verifier',bytes('synthetic-verifier-not-proof')],['zkir/alpha.bzkir',bytes('synthetic-ir')],['zkir/alpha.zkir',bytes(JSON.stringify({version:{major:3,minor:1}}))],['compiler/contract-info.json',bytes(JSON.stringify({'compiler-version':'0.37.0','runtime-version':'0.22.0',circuits:[{name:'alpha',proof:true}]}))]]);
 const manifest={'manifest-version':'1','compiler-version':'0.37.0','runtime-version':'0.22.0'};for(const[path,b]of files){const[dir,name]=path.split('/');manifest[dir]??={type:'directory'};manifest[dir][name]={type:'file',size:b.length,hash:hash(b)};}files.set('compiler/contract-manifest.json',bytes(JSON.stringify(manifest)));
 const fingerprint=(await readKey({armoredKey:pair.publicKey})).getFingerprint(),privateKey=await readPrivateKey({armoredKey:pair.privateKey});
 const meta={schema:'forge.publication/v1',publisher:{github_id:String(identity.id),github_login:identity.login},contract:{name:'preview-fixture',version:'1.0.0'},zkir_version:'3.1',description:'Synthetic account-bound protocol fixture, no real proving keys.',source:null,compiler:{version:'0.37.0',runtime_version:'0.22.0'},integrity:{manifest_path:'compiler/contract-manifest.json',manifest_sha256:hash(files.get('compiler/contract-manifest.json'))},files:[...files].sort(([a],[b])=>a<b?-1:1).map(([path,b])=>({path,sha256:hash(b),bytes:b.length})),signing_fingerprint:fingerprint};
 const raw=bytes(JSON.stringify(meta)),signature=await sign({message:await createMessage({binary:raw}),signingKeys:privateKey,detached:true});return {id:hash(raw),files,payload:{publication_b64:raw.toString('base64'),signature,compiler_manifest_b64:files.get('compiler/contract-manifest.json').toString('base64'),compiler_info_b64:files.get('compiler/contract-info.json').toString('base64')}};
}
test('two newly signed-in members publish only their own GPG packages and cannot mutate foreign drafts or keys',async()=>{
 const f=await fixture();try{await seed(f.db,2);const users=[];
  for(const [code,id] of [['publisher-a',940001],['publisher-b',940002]]){const pair=await generateKey({type:'rsa',rsaBits:2048,userIDs:[{name:code+' synthetic'}],format:'armored'}),identity={id,login:code,role:'admin',keys:[{can_sign:true,revoked:false,raw_key:pair.publicKey}]};identities.set(code,identity);const login=await f.login(code);assert.equal(login.status,303);users.push({...await mint(f,cookie(login)),identity,p:await signedPackage(identity,pair)});}
  const [a,b]=users,auth=u=>({authorization:'Bearer '+u.key});
  for(const u of users){const r=await f.fetch('/v1/contracts',{method:'POST',headers:auth(u),body:JSON.stringify(u.p.payload)});assert.equal(r.status,201,await r.clone().text());assert.equal((await f.fetch('/v1/sets',{method:'POST',headers:auth(u),body:'{}'})).status,403);}
  const forged=await f.fetch('/v1/contracts',{method:'POST',headers:auth(b),body:JSON.stringify(a.p.payload)});assert.equal(forged.status,403);assert.equal((await f.fetch('/v1/contracts/'+a.p.id,{headers:auth(b)})).status,404);
  const foreign=await f.fetch('/v1/contracts/'+a.p.id+'/files/keys/alpha.prover',{method:'PUT',headers:auth(b),body:'foreign'});assert.equal(foreign.status,404);
  const revoke=await f.fetch('/api/keys/'+a.key.split('_')[1]+'/revoke',{method:'POST',headers:{cookie:b.session,origin},body:'csrf='+b.csrf});assert.equal(revoke.status,404);
  for(const u of users){for(const[path,bytes]of u.p.files){const r=await f.fetch('/v1/contracts/'+u.p.id+'/files/'+path,{method:'PUT',headers:auth(u),body:bytes});assert.equal(r.status,200,await r.clone().text());}const r=await f.fetch('/v1/contracts/'+u.p.id+'/commit',{method:'POST',headers:auth(u)});assert.equal(r.status,201,await r.clone().text());const listed=await(await f.fetch('/v1/contracts',{headers:auth(u)})).json();assert.deepEqual(listed.publications.map(p=>p.id),[u.p.id]);const read=await f.fetch('/p/'+u.p.id+'/keys/alpha.verifier');assert.equal(read.status,200);assert.equal(hash(Buffer.from(await read.arrayBuffer())),hash(u.p.files.get('keys/alpha.verifier')));assert.equal(read.headers.get('referrer-policy'),'no-referrer');}
  assert.equal((await f.db.prepare('SELECT count(*) n FROM accounts').first()).n,4);
 }finally{await f.mf.dispose();}
});

// Faults are injected at the D1 adapter boundary of the actual Worker, not through production hooks.
// The positive capacity/rollback tests above still execute real D1 batches.
test('malformed or uncertain D1 batch envelopes never claim capacity, admission or a cookie',async()=>{
 const {default:actualWorker}=await import('../worker.mjs'),f=await fixture();const originalFetch=globalThis.fetch;
 const ok=(rows=[],changes=rows.length)=>({success:true,results:rows,meta:{changes}}),empty=()=>[ok(),ok(),ok()],id='950001';
 const shapes=[undefined,null,{},[],[ok()],[...empty(),ok()], [undefined,ok(),ok()],[{results:[],meta:{changes:0}},ok(),ok()], [{success:false,results:[],meta:{changes:0}},ok(),ok()], [{success:true,results:null,meta:{changes:0}},ok(),ok()], [{success:true,results:[],meta:{changes:0},error:'uncertain'},ok(),ok()], [ok([{id}]),ok(),ok()], [ok(),ok(),ok([{account_id:id}])], [ok([{id:'950002'}]),ok(),ok([{account_id:id}])], [ok([{id},{id}]),ok(),ok([{account_id:id}])], [ok([{id,extra:true}]),ok(),ok([{account_id:id}])], [ok([{id}]),ok([{unexpected:true}]),ok([{account_id:id}])], [ok([],1),ok(),ok()], [ok(),ok([],1),ok()], [{success:true,results:[],meta:{}},ok(),ok()], [ok([{id}]),ok(),ok([{account_id:'950002'}])], [ok([null]),ok(),ok([{account_id:id}])], [ok([{id}]),ok(),ok([{account_id:id,extra:true}])]];
 try{await seed(f.db,2);globalThis.fetch=async input=>{const url=String(input);assert.ok(url==='https://github.com/login/oauth/access_token'||url==='https://api.github.com/user');return Response.json(url.endsWith('/access_token')?{access_token:'synthetic-fault-token'}:{id:Number(id),login:'Fault'});};
  for(const [index,shape] of shapes.entries()){
   const env={DB:{prepare:sql=>f.db.prepare(sql),batch:async()=>shape},ARTIFACTS:{},EXTERNAL_ORIGIN:origin,OWNER_GITHUB_ID:owner,GITHUB_CLIENT_ID:'synthetic',GITHUB_CLIENT_SECRET:'synthetic',SERVER_SECRET:'synthetic-server-secret-'.repeat(3)};
   const start=await actualWorker.fetch(new Request(origin+'/auth/github/start'),env);assert.equal(start.status,302);const target=new URL(start.headers.get('location'));const response=await actualWorker.fetch(new Request(origin+'/auth/github/callback?state='+target.searchParams.get('state')+'&code=fault-'+index,{headers:{cookie:cookie(start)}}),env);
   assert.equal(response.status,503,'shape '+index);assert.deepEqual(await response.json(),{error:'signin_unavailable'},'shape '+index);assert.equal(cookie(response),undefined);assert.equal(response.headers.get('retry-after'),null);assert.equal((await f.db.prepare('SELECT count(*) n FROM accounts').first()).n,2);assert.equal((await f.db.prepare('SELECT count(*) n FROM sessions').first()).n,0);
  }
 }finally{globalThis.fetch=originalFetch;await f.mf.dispose();}
});
