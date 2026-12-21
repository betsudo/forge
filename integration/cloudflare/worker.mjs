import {cliInstaller} from './cli-installer.mjs';
import {handleAdmin,isAdminSession,adminStyles,adminScript} from './admin.mjs';
import {StorageError,reserveStorage,storageUsage} from './quota.mjs';
import {landingStyles, landingScript} from './landing.mjs';
import { handleContracts, listContracts } from './contracts.mjs';
import { welcomePage, keysPage, guidePage, secretPage, errorPage, stylesheet, publicationStyles, publicationsPage, clientScript, themeScript, themeStyles } from './ui.mjs';
import { KINDS, DESCRIPTOR_LIMIT, validateDescriptor, profileForDescriptor, sha256Hex, tupleFromDescriptor, readBounded, descriptorKey, objectKey } from "../local-mvp/validation.mjs";
import { publishArtifactSet } from "../local-mvp/storage.mjs";
const MEMBER_LIMIT=16*1024*1024, SOURCE_LIMIT=2*1024*1024, WIRE_LIMIT=32*1024*1024;
const text=new TextEncoder(),hex=/^[0-9a-f]{64}$/,keyPattern=/^fk_([0-9a-f]{12})_([A-Za-z0-9_-]{43})$/;
const encode=b=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const random=(n=32)=>encode(crypto.getRandomValues(new Uint8Array(n)));
const hash=s=>sha256Hex(typeof s==="string"?text.encode(s):s);
function cookies(request){
 const values=Object.create(null);
 for(const item of(request.headers.get('cookie')||'').split(';')){
  const at=item.indexOf('=');if(at<1)continue;
  const name=item.slice(0,at).trim();if(name!=='forge_session'&&name!=='forge_oauth')continue;
  const value=item.slice(at+1).trim();
  values[name]=Object.hasOwn(values,name)||!value||value.length>128?null:value;
 }
 return values;
}
function reply(status,value,headers={}){return new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store',...headers}});}
function problem(status,error){return reply(status,{error});}
function browserError(request,status,code,options={}){return request.headers.get('accept')?.includes('text/html')?errorPage({status,code,...options}):problem(status,code);}
function canonicalGithubID(value){return typeof value==='string'&&/^[1-9]\d*$/.test(value)&&Number.isSafeInteger(Number(value))&&String(Number(value))===value;}
// Only a coherent successful D1 result can prove capacity or admission.
function admissionResult(results,id){
 if(!Array.isArray(results)||results.length!==3)return null;
 for(const row of results){
  if(!row||typeof row!=='object'||Array.isArray(row)||!Object.hasOwn(row,'success')||row.success!==true||row.error!=null||!Object.hasOwn(row,'results')||!Array.isArray(row.results)||!row.meta||!Number.isSafeInteger(row.meta.changes)||row.meta.changes<0)return null;
 }
 const [account,rotation,session]=results;
 if(rotation.results.length!==0||account.results.length>1||session.results.length>1)return null;
 if(account.meta.changes!==account.results.length||session.meta.changes!==session.results.length)return null;
 if(account.results.length===0&&session.results.length===0)return rotation.meta.changes===0?'full':null;
 const exact=(row,key)=>row!==null&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length===1&&Object.hasOwn(row,key)&&row[key]===id;
 return account.results.length===1&&session.results.length===1&&exact(account.results[0],'id')&&exact(session.results[0],'account_id')?'admitted':null;
}
function admissionError(request,status,code,headers={}){const response=browserError(request,status,code);return new Response(response.body,{status,headers:{...Object.fromEntries(response.headers),...headers}});}

const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
const sqlNow="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
const liveSession=`EXISTS (SELECT 1 FROM sessions JOIN accounts ON accounts.id=sessions.account_id WHERE sessions.token_hash=? AND sessions.account_id=? AND sessions.csrf=? AND sessions.expires_at>${sqlNow})`;
const signedOut=()=>new Response(null,{status:303,headers:{location:'/', 'set-cookie':'forge_session=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'}});
async function sessionIsLive(db,session,formCSRF){return Boolean(await stmt(db,`SELECT 1 AS valid WHERE ${liveSession}`,session.token_hash,session.account_id,formCSRF).first());}
async function bounded(request,cap){return readBounded({body:request.body,size:Number(request.headers.get('content-length'))||undefined},cap,'request');}
async function hmac(secret,value){const k=await crypto.subtle.importKey('raw',text.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return encode(new Uint8Array(await crypto.subtle.sign('HMAC',k,text.encode(value))));}
function decode(value,cap){if(typeof value!=='string'||value.length>Math.ceil(cap/3)*4||value.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw Error('encoding');let b;if(typeof Uint8Array.fromBase64==='function')b=Uint8Array.fromBase64(value);else{const decoded=atob(value);b=new Uint8Array(decoded.length);for(let i=0;i<decoded.length;i++)b[i]=decoded.charCodeAt(i);}if(b.length>cap)throw Error('size');return b;}
function csrf(request,session,origin,value){return session&&request.headers.get('origin')===origin&&value===session.csrf;}
async function account(request,env,scope){
 const header=request.headers.get('authorization'),authCookies=cookies(request),cookie=authCookies.forge_session;
 if(request.headers.has('authorization')){if(Object.hasOwn(authCookies,'forge_session')||!header||header.length>128)return null;const token=header.match(/^Bearer (.+)$/)?.[1],id=token?.match(keyPattern)?.[1];if(!id)return null;
 const row=await stmt(env.DB,'SELECT api_keys.* FROM api_keys JOIN accounts ON accounts.id=api_keys.account_id WHERE api_keys.id=?',id).first();if(!row||row.revoked_at||row.expires_at<=Date.now()||!row.scopes.split(' ').includes(scope)||row.token_hash!==await hash(token))return null;
 return {id:row.account_id,key:row.id};}
 if(!cookie)return null;const row=await stmt(env.DB,'SELECT sessions.* FROM sessions JOIN accounts ON accounts.id=sessions.account_id WHERE sessions.token_hash=?',await hash(cookie)).first();
 return row&&row.expires_at>Date.now()?{id:row.account_id,session:row}:null;
}
async function githubIdentity(code,verifier,env){
 const r=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{accept:'application/json','content-type':'application/json','user-agent':'Forge'},body:JSON.stringify({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,code_verifier:verifier,redirect_uri:env.EXTERNAL_ORIGIN+'/auth/github/callback'}),redirect:'manual',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('provider');const token=JSON.parse(new TextDecoder().decode(await readBounded({body:r.body},16384,'OAuth')));if(typeof token.access_token!=='string'||token.error)throw Error('provider');
 const u=await fetch('https://api.github.com/user',{headers:{authorization:'Bearer '+token.access_token,accept:'application/vnd.github+json','user-agent':'Forge'},redirect:'manual',signal:AbortSignal.timeout(15000)});if(!u.ok)throw Error('provider');return JSON.parse(new TextDecoder().decode(await readBounded({body:u.body},16384,'identity')));
}
async function publication(db,id,owner){return stmt(db,'SELECT * FROM publications WHERE id=? AND account_id=?',id,owner).first();}
async function publish(request,env,who){
 if(!who?.key)return problem(401,'publish_key_required');
 const wire=JSON.parse(new TextDecoder().decode(await bounded(request,WIRE_LIMIT)));
 const raw=decode(wire.descriptor_b64,DESCRIPTOR_LIMIT),pin=await hash(raw);if(pin!==wire.descriptor_sha256)return problem(400,'descriptor_pin_mismatch');
 const descriptor=JSON.parse(new TextDecoder().decode(raw)),expected=validateDescriptor(descriptor,raw,MEMBER_LIMIT),spec=profileForDescriptor(descriptor),r=descriptor.record,tuple=tupleFromDescriptor(descriptor);
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(r.name)||!hex.test(r.build_fingerprint||'')||!hex.test(r.parameter_digest||'')||!Number.isSafeInteger(r.k)||r.k<1||r.k>255||r.generation_ms!==null)return problem(400,'invalid_recipe');
 const members={};for(const kind of KINDS){const b=decode(wire.members?.[kind],kind==='source'?SOURCE_LIMIT:MEMBER_LIMIT);if(b.length!==expected[kind].size||await hash(b)!==expected[kind].digest)return problem(400,'member_integrity');members[kind]={bytes:b,...expected[kind]};}
 const version=JSON.parse(new TextDecoder().decode(members.source.bytes)).version;if(version?.major!==3||version.minor!==spec.minor)return problem(400,'source_version_mismatch');
 const identity=async(domain,value)=>hash(text.encode(domain+'\0'+JSON.stringify(value)));
 const generated=KINDS.slice(1).map(kind=>({kind,digest:expected[kind].digest,size:expected[kind].size}));
 const bundle=await identity('midnight-zkir-forge/bundle/v1',[r.name,r.format,expected.source.digest]);
 const recipe=await identity('midnight-zkir-forge/derive/v1',[expected.source.digest,r.profile,r.ledger_revision,r.build_fingerprint,r.k,r.parameter_digest,descriptor.keygen_recipe]);
 const worker=Object.fromEntries(['profile','source_revision','build_fingerprint','executable_sha256'].map(k=>[k,r.worker[k]]));
 const derivation=await identity('midnight-zkir-forge/derive-worker/v1',[recipe,worker]);
 if(r.artifact_set_id!==await identity('midnight-zkir-forge/artifacts/v1',generated)||r.bundle_id!==bundle||r.derivation_id!==derivation)return problem(400,'identity_mismatch');
 const old=await publication(env.DB,r.artifact_set_id,who.id);if(old&&old.descriptor_sha!==pin)return problem(409,'set_identity_conflict');
 const valid=await stmt(env.DB,'SELECT token_hash FROM api_keys WHERE id=? AND account_id=? AND revoked_at IS NULL AND expires_at>?',who.key,who.id,Date.now()).first();if(!valid)return problem(401,'revoked_key');
 await reserveStorage(env.DB,who,'set',r.artifact_set_id,pin,KINDS.reduce((n,k)=>n+expected[k].size,0));
 const receipt=await publishArtifactSet(env.ARTIFACTS,{descriptor,descriptorBytes:raw,descriptorSha256:pin,members},{memberLimit:MEMBER_LIMIT});
 await stmt(env.DB,'INSERT INTO publications(id,account_id,name,selector,source_sha,descriptor_sha,receipt,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',r.artifact_set_id,who.id,r.name,spec.selector,expected.source.digest,pin,JSON.stringify(receipt),Date.now()).run();
 const saved=await publication(env.DB,r.artifact_set_id,who.id);if(!saved||saved.descriptor_sha!==pin||saved.receipt!==JSON.stringify(receipt))return problem(409,'set_identity_conflict');
 return reply(old?200:201,{schema:1,id:saved.id,name:saved.name,profile:saved.selector,receipt});
}
async function download(env,row,kind){
 const receipt=JSON.parse(row.receipt),tuple=[receipt.bundle_id,receipt.derivation_id,receipt.artifact_set_id];
 const raw=await readBounded(await env.ARTIFACTS.get(descriptorKey(tuple)),DESCRIPTOR_LIMIT,'descriptor');if(await hash(raw)!==row.descriptor_sha)throw Error('stored_integrity');
 const descriptor=JSON.parse(new TextDecoder().decode(raw)),members=validateDescriptor(descriptor,raw,MEMBER_LIMIT);if(tupleFromDescriptor(descriptor).some((v,i)=>v!==tuple[i]))throw Error('stored_integrity');
 let b=raw,digest=row.descriptor_sha;
 if(kind!=='descriptor'){const expected=members[kind];if(expected.digest!==receipt.members[kind].sha256||expected.size!==receipt.members[kind].bytes)throw Error('stored_integrity');b=await readBounded(await env.ARTIFACTS.get(objectKey(tuple,kind,expected.digest)),MEMBER_LIMIT,kind);digest=await hash(b);if(digest!==expected.digest||b.length!==expected.size)throw Error('stored_integrity');}
 return new Response(b,{headers:{'content-type':kind==='descriptor'?'application/json':'application/octet-stream','content-length':String(b.length),'cache-control':'no-store','etag':'"'+digest+'"'}});
}
async function handle(request,env){
 const url=new URL(request.url),origin=env.EXTERNAL_ORIGIN;
 if((request.method==='GET'||request.method==='HEAD')&&url.pathname==='/install.sh')return new Response(request.method==='HEAD'?null:cliInstaller,{headers:{'content-type':'text/x-shellscript;charset=utf-8','cache-control':'no-store'}});
 if(!origin||url.origin!==origin||new URL(origin).protocol!=='https:')return problem(400,'invalid_origin');
 if(!env.DB||!env.ARTIFACTS||!env.GITHUB_CLIENT_ID||!env.GITHUB_CLIENT_SECRET||!env.SERVER_SECRET||env.SERVER_SECRET.length<32||!canonicalGithubID(env.OWNER_GITHUB_ID))return problem(503,'setup_required');
 if(request.method==='GET'&&url.pathname==='/auth/github/start'){
 await stmt(env.DB,'DELETE FROM oauth WHERE expires_at<=?',Date.now()).run();if((await stmt(env.DB,'SELECT count(*) n FROM oauth').first()).n>=32)return problem(429,'login_busy');
 const browser=random(),state=random(),verifier=await hmac(env.SERVER_SECRET,state+':'+browser),challenge=encode(new Uint8Array(await crypto.subtle.digest('SHA-256',text.encode(verifier))));
 const admitted=await stmt(env.DB,'INSERT INTO oauth SELECT ?,?,? WHERE (SELECT count(*) FROM oauth)<32',await hash(state),await hash(browser),Date.now()+600000).run();if(!admitted.meta.changes)return problem(429,'login_busy');
 const target=new URL('https://github.com/login/oauth/authorize');target.search=new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,redirect_uri:origin+'/auth/github/callback',state,code_challenge:challenge,code_challenge_method:'S256',scope:''});
 return new Response(null,{status:302,headers:{location:target.href,'set-cookie':`forge_oauth=${browser}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`}});
 }
 if(request.method==='GET'&&url.pathname==='/auth/github/callback'){
 const states=url.searchParams.getAll('state'),codes=url.searchParams.getAll('code'),browser=cookies(request).forge_oauth;if(states.length!==1||!states[0]||states[0].length>128||!browser||codes.length>1||codes.some(code=>!code||code.length>2048))return problem(401,'oauth_binding');
 const row=await stmt(env.DB,'DELETE FROM oauth WHERE state_hash=? AND browser_hash=? RETURNING expires_at',await hash(states[0]),await hash(browser)).first();if(!row||row.expires_at<=Date.now())return problem(401,'oauth_binding');
 if(codes.length!==1||url.searchParams.has('error'))return problem(401,'oauth_denied');
 let identity;try{identity=await githubIdentity(codes[0],await hmac(env.SERVER_SECRET,states[0]+':'+browser),env);}catch{return problem(502,'github_auth_failed');}
 if(typeof identity.id!=='number'||!Number.isSafeInteger(identity.id)||identity.id<=0)return browserError(request,403,'invalid_provider_identity');
 const githubID=String(identity.id),label=String(identity.login||'GitHub account').slice(0,80);
 const stamp=Date.now(),token=random(),csrf=random();let results;
 try{results=await env.DB.batch([
  stmt(env.DB,'INSERT INTO accounts(id,label,created_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE id=?) OR (SELECT count(*) FROM accounts)<15 ON CONFLICT(id) DO UPDATE SET label=excluded.label RETURNING id',githubID,label,stamp,githubID),
  stmt(env.DB,'DELETE FROM sessions WHERE account_id=? AND EXISTS(SELECT 1 FROM accounts WHERE id=?)',githubID,githubID),
  stmt(env.DB,'INSERT INTO sessions(token_hash,account_id,csrf,expires_at) SELECT ?,id,?,? FROM accounts WHERE id=? RETURNING account_id',await hash(token),csrf,stamp+8*3600000,githubID)
 ]);}catch{return admissionError(request,503,'signin_unavailable');}
 const outcome=admissionResult(results,githubID);
 if(outcome==='full')return admissionError(request,503,'preview_full',{'retry-after':'3600'});
 if(outcome!=='admitted')return admissionError(request,503,'signin_unavailable');
 return new Response(null,{status:303,headers:{location:'/', 'set-cookie':`forge_session=${token}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`}});
 }
 const adminResponse=await handleAdmin(request,env,()=>account(request,env,'status'));if(adminResponse)return adminResponse;
 const who=await account(request,env,request.method==='POST'?'publish':'status');
 const admin=isAdminSession(who,env);
 if(url.pathname==='/v1/billing'){
  if(!who)return problem(401,'unauthorized');
  if(request.method!=='GET')return problem(404,'billing_disabled');
  if(env.BILLING_ENABLED==='true')return problem(503,'billing_not_configured');
  return reply(200,{schema:1,enabled:false,provider:null});
 }
 if(url.pathname.startsWith('/v1/billing/'))return problem(404,'billing_disabled');
 const contractResponse=await handleContracts(request,env,{who,authorize:()=>account(request,env,'publish')});if(contractResponse)return contractResponse;
 if(request.method==='GET'&&url.pathname==='/landing.css')return new Response(landingStyles,{headers:{'content-type':'text/css;charset=utf-8','cache-control':'no-store'}});
 if(request.method==='GET'&&url.pathname==='/landing.js')return new Response(landingScript,{headers:{'content-type':'text/javascript;charset=utf-8','cache-control':'no-store'}});
 if(request.method==='GET'&&url.pathname==='/style.css')return new Response(stylesheet+publicationStyles+adminStyles+themeStyles,{headers:{'content-type':'text/css;charset=utf-8','cache-control':'no-store'}});
 if(request.method==='GET'&&url.pathname==='/ui.js')return new Response(clientScript+themeScript+adminScript,{headers:{'content-type':'text/javascript;charset=utf-8','cache-control':'no-store'}});
 if(request.method==='GET'&&(url.pathname==='/getting-started'||(url.pathname==='/'&&url.searchParams.get('view')==='guide')))return guidePage({csrf:who?.session?.csrf??null,origin,admin});
 if(request.method==='GET'&&url.pathname==='/'){
 if(!who?.session)return welcomePage();
 const rows=(await stmt(env.DB,'SELECT id,name,selector,source_sha,created_at FROM publications WHERE account_id=? ORDER BY created_at DESC LIMIT 50',who.id).all()).results;
 const keys=(await stmt(env.DB,`WITH observed(now) AS (SELECT ${sqlNow}), active AS (
 SELECT id,label,expires_at,revoked_at,created_at,observed.now AS observed_at,1 AS active FROM api_keys,observed WHERE account_id=? AND revoked_at IS NULL AND expires_at>observed.now
 ), history AS (
 SELECT id,label,expires_at,revoked_at,created_at,observed.now AS observed_at,0 AS active FROM api_keys,observed WHERE account_id=? AND NOT(revoked_at IS NULL AND expires_at>observed.now) ORDER BY created_at DESC,id LIMIT 20
 ) SELECT * FROM active UNION ALL SELECT * FROM history ORDER BY active DESC,created_at DESC,id`,who.id,who.id).all()).results;
 const csrf=who.session.csrf,view=url.searchParams.get('view');
 if(view==='keys')return keysPage({keys,csrf,admin});
 if(view==='guide')return guidePage({csrf,origin,admin});
 const query=(url.searchParams.get('q')||'').slice(0,100),selected=url.searchParams.get('profile'),profile=['3.0','3.1'].includes(selected)?selected:'';
 return publicationsPage({admin,publications:await listContracts(env,who.id),csrf,query,profile,legacyCount:rows.length,storage:await storageUsage(env.DB,who.id)});
 }
 if(request.method==='POST'&&(url.pathname.startsWith('/api/keys')||url.pathname==='/auth/logout')){
 if(request.headers.has('authorization'))return browserError(request,401,'session_required');
 let session=who?.session;
 const authCookies=cookies(request);if(url.pathname==='/auth/logout'&&Object.hasOwn(authCookies,'forge_session')&&!authCookies.forge_session)return browserError(request,401,'session_required');
 if(url.pathname==='/auth/logout'&&!session){const token=cookies(request).forge_session;if(token)session=await stmt(env.DB,'SELECT sessions.* FROM sessions JOIN accounts ON accounts.id=sessions.account_id WHERE sessions.token_hash=?',await hash(token)).first();}
 if(!session&&url.pathname!=='/auth/logout')return browserError(request,401,'session_required');
 const form=new URLSearchParams(new TextDecoder().decode(await bounded(request,4096))),formCSRF=form.get('csrf');
 if(request.headers.get('origin')!==origin||(session&&!csrf(request,session,origin,formCSRF)))return browserError(request,403,'csrf',{csrf:session?.csrf??null});
 if(url.pathname==='/auth/logout'){if(session)await stmt(env.DB,'DELETE FROM sessions WHERE token_hash=? AND account_id=?',session.token_hash,session.account_id).run();return signedOut();}
 if(url.pathname==='/api/keys'){
 const id=Array.from(crypto.getRandomValues(new Uint8Array(6)),v=>v.toString(16).padStart(2,'0')).join(''),token='fk_'+id+'_'+random();
 const result=await stmt(env.DB,`INSERT INTO api_keys SELECT ?,?,?,?,?,${sqlNow}+30*86400000,NULL,${sqlNow} WHERE ${liveSession} AND (SELECT count(*) FROM api_keys WHERE account_id=? AND revoked_at IS NULL AND expires_at>${sqlNow})<20 AND (SELECT count(*) FROM api_keys WHERE account_id=?)<2000`,id,who.id,await hash(token),'Forge CLI','publish status',session.token_hash,who.id,formCSRF,who.id,who.id).run();
 if(result.meta.changes!==1){
  if(!await sessionIsLive(env.DB,session,formCSRF))return browserError(request,401,'session_required');
  const counts=await stmt(env.DB,`SELECT count(*) AS total,sum(CASE WHEN revoked_at IS NULL AND expires_at>${sqlNow} THEN 1 ELSE 0 END) AS active FROM api_keys WHERE account_id=?`,who.id).first();
  const code=counts.total>=2000?'key_history_limit':counts.active>=20?'key_limit':'key_not_created';
  return browserError(request,code==='key_not_created'?409:429,code,{csrf:session.csrf});
 }
 return secretPage({admin,token,csrf:session.csrf});
 }
 const match=/^\/api\/keys\/([0-9a-f]{12})\/revoke$/.exec(url.pathname);if(!match)return problem(404,'not_found');
 const result=await stmt(env.DB,`UPDATE api_keys SET revoked_at=${sqlNow} WHERE id=? AND account_id=? AND revoked_at IS NULL AND ${liveSession}`,match[1],who.id,session.token_hash,who.id,formCSRF).run();
 if(result.meta.changes===1)return new Response(null,{status:303,headers:{location:'/?view=keys'}});
 return await sessionIsLive(env.DB,session,formCSRF)?problem(404,'not_found'):browserError(request,401,'session_required');
 }
 if(!who)return problem(401,'unauthorized');
 if(request.method==='POST'&&url.pathname==='/v1/sets'){if(who.id!==env.OWNER_GITHUB_ID)return problem(403,'legacy_export_owner_only_use_contract_publications');return publish(request,env,who);}
 if(request.method==='GET'&&url.pathname==='/v1/sets'){const rows=(await stmt(env.DB,'SELECT id,name,selector,source_sha,created_at FROM publications WHERE account_id=? ORDER BY created_at DESC LIMIT 50',who.id).all()).results;return reply(200,{schema:1,sets:rows});}
 const match=/^\/v1\/sets\/([0-9a-f]{64})(?:\/artifacts\/(descriptor|source|binary_ir|prover|verifier))?$/.exec(url.pathname);
 if(request.method==='GET'&&match){const row=await publication(env.DB,match[1],who.id);if(!row)return problem(404,'not_found');if(match[2])return download(env,row,match[2]);return reply(200,{schema:1,id:row.id,name:row.name,profile:row.selector,receipt:JSON.parse(row.receipt)});}
 return problem(404,'not_found');
}
export default{async fetch(request,env){let response;try{response=await handle(request,env);}catch(error){response=error instanceof StorageError?reply(error.status,{error:error.message,...error.details}):problem(400,'request_rejected');}const headers=new Headers(response.headers);if(!headers.has('cache-control'))headers.set('cache-control','no-store');for(const[k,v]of Object.entries({'referrer-policy':response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='text/html'?'same-origin':'no-referrer','strict-transport-security':'max-age=2592000','permissions-policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()','cross-origin-opener-policy':'same-origin','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; style-src 'self'; script-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}))headers.set(k,v);if(!headers.has('cross-origin-resource-policy'))headers.set('cross-origin-resource-policy','same-origin');return new Response(response.body,{status:response.status,headers});}};
