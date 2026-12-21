// Real local TLS CLI -> Worker/D1/R2 -> SDK qualification; synthetic bytes only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer,request as httpsRequest} from 'node:https';
import {Readable} from 'node:stream';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare} from 'miniflare';
import {FetchZkConfigProvider as Provider5} from 'fetch-provider-v5';
import {FetchZkConfigProvider as Provider6} from 'fetch-provider-v6';

const execute=promisify(execFile),root=path.resolve(fileURLToPath(new URL('../../../',import.meta.url)));
const target=process.argv[2],receipt=process.argv[3];
assert.ok(target&&path.isAbsolute(target)&&receipt&&path.isAbsolute(receipt),'pass registered fresh target and private receipt paths');
const sha=b=>createHash('sha256').update(b).digest('hex'),owner='102033808',size=394373597,records=[];
await fs.mkdir(target,{mode:0o700});
const home=path.join(target,'home'),gpg=path.join(target,'gpg'),compiler=path.join(target,'compiler-output');
await fs.mkdir(home,{mode:0o700});await fs.mkdir(gpg,{mode:0o700});await fs.mkdir(compiler,{mode:0o700});
const env={PATH:process.env.PATH,HOME:home,GNUPGHOME:gpg,PYTHONDONTWRITEBYTECODE:'1',SSL_CERT_FILE:path.join(target,'tls.pem')};
async function run(name,program,args,options={}){
 const start=performance.now();try{
  const result=await execute(program,args,{cwd:root,env,timeout:180000,maxBuffer:1024*1024,...options});records.push({name,seconds:(performance.now()-start)/1000,exit:0});
  await fs.writeFile(path.join(target,name+'.stdout'),result.stdout);await fs.writeFile(path.join(target,name+'.stderr'),result.stderr);return result;
 }catch(error){records.push({name,exit:error.code??null,error:String(error.message).slice(0,1000)});throw error;}
}
let mf,server;
try{
 await run('tls','openssl',['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost','-addext','basicConstraints=critical,CA:TRUE','-keyout',path.join(target,'tls.key'),'-out',path.join(target,'tls.pem')]);
 await run('gpg-create','gpg',['--batch','--pinentry-mode','loopback','--passphrase','','--quick-generate-key','Forge large synthetic fixture <fixture@example.invalid>','ed25519','sign','1d']);
 const listed=await run('gpg-list','gpg',['--batch','--with-colons','--list-keys']);const fingerprint=listed.stdout.split('\n').find(s=>s.startsWith('fpr:')).split(':')[9];
 const publicKey=(await run('gpg-export','gpg',['--batch','--armor','--export',fingerprint])).stdout;
 const files=new Map();
 async function file(name,raw){const full=path.join(compiler,name);await fs.mkdir(path.dirname(full),{recursive:true});await fs.writeFile(full,raw);files.set(name,{type:'file',hash:sha(raw),size:raw.length});}
 const prover=path.join(compiler,'keys/alpha.prover');await fs.mkdir(path.dirname(prover),{recursive:true});const output=await fs.open(prover,'wx');const hash=createHash('sha256'),block=Buffer.alloc(8*1024*1024,90);
 try{for(let offset=0;offset<size;offset+=block.length){const chunk=block.subarray(0,Math.min(block.length,size-offset));await output.write(chunk);hash.update(chunk);}}finally{await output.close();}
 const proverHash=hash.digest('hex');files.set('keys/alpha.prover',{type:'file',hash:proverHash,size});
 await file('keys/alpha.verifier',Buffer.alloc(1593,86));await file('zkir/alpha.bzkir',Buffer.alloc(1024,66));await file('zkir/alpha.zkir',Buffer.from(JSON.stringify({version:{major:3,minor:1}})));await file('contract/index.js',Buffer.from('export const synthetic = true;\n'));
 const info={'compiler-version':'0.36.0','runtime-version':'0.21.0',circuits:[{name:'alpha',proof:true}],padding:''};info.padding='x'.repeat(521888-Buffer.byteLength(JSON.stringify(info)));await file('compiler/contract-info.json',Buffer.from(JSON.stringify(info)));
 for(let i=0;i<262;i++)await file('contract/fixture-'+String(i).padStart(3,'0')+'.json',Buffer.from('{}'));
 const manifest={'manifest-version':'1','compiler-version':'0.36.0','runtime-version':'0.21.0'};
 for(const [name,entry]of files){const [directory,file]=name.split('/');manifest[directory]??={type:'directory'};manifest[directory][file]=entry;}
 const manifestRaw=Buffer.from(JSON.stringify(manifest));await file('compiler/contract-manifest.json',manifestRaw);assert.equal(files.size,269);
 server=createServer({key:await fs.readFile(path.join(target,'tls.key')),cert:await fs.readFile(path.join(target,'tls.pem'))},async(req,res)=>{
  try{const response=await mf.dispatchFetch(origin+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Readable.toWeb(req),duplex:'half'});res.writeHead(response.status,Object.fromEntries(response.headers));if(response.body){const stream=Readable.fromWeb(response.body);res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);}else res.end();}
  catch{res.writeHead(500).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='https://127.0.0.1:'+server.address().port;
 const worker=await fs.readFile(new URL('../.cloudflare/output/v1/workers/default/bundle/index.js',import.meta.url),'utf8');
 mf=new Miniflare({cf:false,enableDevRegistry:false,telemetry:{enabled:false},unsafeLocalExplorer:false,unsafeObservability:false,workers:[{config:{name:'large-local-qualification',compatibilityDate:'2026-12-15',manifest:{mainModule:'worker.mjs',modulesRoot:fileURLToPath(new URL('../',import.meta.url)),modules:{'worker.mjs':{type:'esm',contents:worker}}},env:{DB:{type:'d1',name:'large-local-db'},ARTIFACTS:{type:'r2',name:'large-local-files'},EXTERNAL_ORIGIN:{type:'text',value:origin},OWNER_GITHUB_ID:{type:'text',value:owner},SERVER_SECRET:{type:'text',value:'synthetic-secret-'.repeat(4)},GITHUB_CLIENT_ID:{type:'text',value:'synthetic-client'},GITHUB_CLIENT_SECRET:{type:'text',value:'synthetic-secret'}}},dev:{outboundService:{type:'fetcher',handler:async req=>{
  const url=new URL(req.url);assert.equal(url.origin,'https://api.github.com');if(url.pathname==='/user/'+owner)return Response.json({id:Number(owner),login:'Fixture'});assert.equal(url.pathname,'/users/Fixture/gpg_keys');return Response.json([{can_sign:true,revoked:false,raw_key:publicKey}]);
 }}}}]});
 const db=await mf.getD1Database('DB');for(const sql of(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 const token='fk_'+'a'.repeat(12)+'_'+'b'.repeat(43),key=path.join(target,'synthetic.key');await fs.writeFile(key,token,{mode:0o600});
 await db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(owner,'Fixture',Date.now()).run();await db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('a'.repeat(12),owner,sha(token),'Synthetic local','publish status',Date.now()+3600000,Date.now()).run();
 const config=path.join(target,'config/account.json');await run('configure','python3',['zkforge.py','--config',config,'configure','--server',origin,'--api-key-file',key]);
 const args=['zkforge.py','--config',config,'--timeout','180','publish','--from-compiler',compiler,'--contract-name','large-fixture','--contract-version','1.0.0','--zkir-version','3.1','--description','Synthetic large transport qualification; not real proving keys.','--signing-key',fingerprint];
 const published=JSON.parse((await run('actual-cli-publish','python3',args)).stdout);assert.equal(published.state,'published');assert.equal(published.expected_manifest_hash,sha(manifestRaw));
 await run('actual-cli-idempotent-replay','python3',args);assert.equal((await db.prepare('SELECT count(*) n FROM contract_publications').first()).n,1);
 const ca=await fs.readFile(path.join(target,'tls.pem'));
 const fetchFunc=(url,init={})=>new Promise((resolve,reject)=>{
  assert.equal(new URL(url).origin,origin);const request=httpsRequest(url,{ca,method:init.method||'GET',headers:init.headers},response=>resolve(new Response(Readable.toWeb(response),{status:response.statusCode,headers:response.headers})));request.on('error',reject);request.end();
 });
 const providers=[];
 for(const [version,Provider]of [['5.0.3',Provider5],['6.0.0',Provider6]]){
  const observed=await(async()=>{const provider=new Provider(published.pinned_base_url,{expectedManifestHash:sha(manifestRaw),fetchFunc}),start=performance.now();const key=await provider.getProverKey('alpha');assert.equal(key.length,size);assert.equal(sha(key),proverHash);assert.equal(await provider.getArtifactRuntimeVersion(),'0.21.0');await assert.rejects(new Provider(published.pinned_base_url,{expectedManifestHash:'0'.repeat(64),fetchFunc}).getVerifierKey('alpha'));return {version,bytes:key.length,sha256:sha(key),seconds:(performance.now()-start)/1000,default_integrity:'require',wrong_manifest_rejected:true};})();providers.push(observed);global.gc?.();
 }
 const session=await db.prepare('SELECT * FROM contract_upload_sessions').first();assert.equal(session.state,'ready');assert.equal(session.cleanup_pending,0);assert.equal((await db.prepare('SELECT count(*) n FROM contract_upload_parts').first()).n,Math.ceil(size/(8*1024*1024)));
 await fs.writeFile(receipt,JSON.stringify({result:'PASS',scope:'actual local TLS CLI/signature/upload/commit/public SDK retrieval of394373597B synthetic file and269-file bundle; no proof or real account/production mutation',prover_bytes:size,prover_sha256:proverHash,files:files.size,compiler_info_bytes:521888,publication:published,providers,records,node_max_rss_platform_units:process.resourceUsage().maxRSS},null,2)+'\n');console.log('PASS actual local large CLI + both default-integrity SDKs');
}catch(error){await fs.writeFile(receipt,JSON.stringify({result:'FAILED',error:String(error.stack),records},null,2)+'\n');throw error;}
finally{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}await mf?.dispose();try{await execute('gpgconf',['--homedir',gpg,'--kill','gpg-agent'],{env,timeout:10000});}catch{/* no live user agent is targeted */}}
