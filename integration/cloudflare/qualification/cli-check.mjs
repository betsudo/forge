// Qualification only: real Python CLI/GPG, workerd D1/R2 and public GitHub identity.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {Miniflare} from 'miniflare';
const run=promisify(execFile),origin='https://zkir.download',owner='102033808';
const [directory,evidence]=process.argv.slice(2);if(!directory||!evidence)throw Error('compiler directory and evidence directory required');
const root=fileURLToPath(new URL('../../../',import.meta.url)),temporary=await fs.mkdtemp(path.join(evidence,'cli-private-'));
await fs.chmod(temporary,0o700);
const token='fk_0123456789ab_'+randomBytes(32).toString('base64url'),keyfile=path.join(temporary,'key'),config=path.join(temporary,'config.json');
const worker=await fs.readFile(new URL('../.cloudflare/output/v1/workers/default/bundle/index.js',import.meta.url),'utf8');
let mf,bridge;
try{
 mf=new Miniflare({cf:false,enableDevRegistry:false,telemetry:{enabled:false},unsafeLocalExplorer:false,unsafeObservability:false,workers:[{config:{name:'cli-contract-check',compatibilityDate:'2026-12-15',manifest:{mainModule:'worker.mjs',modulesRoot:fileURLToPath(new URL('../',import.meta.url)),modules:{'worker.mjs':{type:'esm',contents:worker}}},env:{DB:{type:'d1',name:'cli-test-db'},ARTIFACTS:{type:'r2',name:'cli-test-artifacts'},EXTERNAL_ORIGIN:{type:'text',value:origin},OWNER_GITHUB_ID:{type:'text',value:owner},SERVER_SECRET:{type:'text',value:'synthetic-local-only-'.repeat(4)},GITHUB_CLIENT_ID:{type:'text',value:'synthetic'},GITHUB_CLIENT_SECRET:{type:'text',value:'synthetic'}}},dev:{outboundService:{type:'fetcher',handler:async req=>{const u=new URL(req.url);if(u.origin!=='https://api.github.com'||!/^\/(user\/102033808|users\/yshyn-iohk\/gpg_keys)$/.test(u.pathname))throw Error('unexpected upstream');return fetch(u,{headers:{accept:'application/vnd.github+json','user-agent':'Forge-qualification'},redirect:'manual'});}}}}]});
 const db=await mf.getD1Database('DB');for(const sql of(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 await db.prepare('INSERT INTO accounts VALUES(?,?,?)').bind(owner,'yshyn-iohk',Date.now()).run();
 await db.prepare('INSERT INTO api_keys VALUES(?,?,?,?,?,?,NULL,?)').bind('0123456789ab',owner,createHash('sha256').update(token).digest('hex'),'Synthetic local CLI qualification','publish status',Date.now()+3600000,Date.now()).run();
 bridge=createServer(async(req,res)=>{try{const chunks=[];for await(const chunk of req)chunks.push(chunk);const response=await mf.dispatchFetch(origin+req.url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});let raw=Buffer.from(await response.arrayBuffer());if(req.url.startsWith('/v1/contracts')&&response.headers.get('content-type')?.includes('json')){
 // Fixed loopback transport adapter only: runtime uses the configured HTTPS origin.
 const value=JSON.parse(raw);for(const field of ['base_url','pinned_base_url','publication_url','signature_url','verification_url'])if(typeof value[field]==='string'&&value[field].startsWith(origin+'/'))value[field]=local+value[field].slice(origin.length);raw=Buffer.from(JSON.stringify(value));}
 const headers=Object.fromEntries(response.headers);delete headers['content-length'];res.writeHead(response.status,headers);res.end(raw);
 }catch(error){res.writeHead(500).end(String(error));}});
 await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve));const local='http://127.0.0.1:'+bridge.address().port;
 await fs.writeFile(keyfile,token+'\n',{mode:0o600,flag:'wx'});
 await run('python3',[path.join(root,'zkforge.py'),'--config',config,'configure','--server',local,'--api-key-file',keyfile],{cwd:root,timeout:30000});
 const start=Date.now();const result=await run('python3',[path.join(root,'zkforge.py'),'--config',config,'--timeout','600','publish','--from-compiler',directory,'--contract-name','midnight-did','--contract-version','1.0.0','--zkir-version','3.1','--description','Midnight DID v1.0.0 compiler bundle. Original manifest-anchored index.js footer restored from npm packaging omission; see Forge publication provenance.','--signing-key','68177a52e5e37fdcf31daef04befc05538080d6e','--repository','https://github.com/midnightntwrk/midnight-did','--revision','1a8142ef572990c61235186f59d7820d74085501'],{cwd:root,timeout:610000,maxBuffer:1024*1024});
 const receipt={result:'PASS',elapsed_ms:Date.now()-start,scope:'Real Python CLI and configured owner GPG signing; real public GitHub key registration; local workerd D1/R2. Fixed origin response fields adapted to loopback only in qualification bridge.',publication:JSON.parse(result.stdout)};
 await fs.writeFile(path.join(evidence,'local-cli-receipt.json'),JSON.stringify(receipt,null,2)+'\n');process.stdout.write(JSON.stringify({result:receipt.result,elapsed_ms:receipt.elapsed_ms,id:receipt.publication.id})+'\n');
}finally{if(bridge)await new Promise(r=>bridge.close(r));if(mf)await mf.dispose();await fs.rm(temporary,{recursive:true});}
