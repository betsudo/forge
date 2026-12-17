import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAuthority,checkFreshness,boundedJSON} from './registry-deploy-guard.mjs';
import {validateBuild,expectedWorker,ACCOUNT} from './check-registry-deployment.mjs';
import {smoke} from './smoke-registry.mjs';
const sha='a'.repeat(40),env={GITHUB_REPOSITORY:'betsudo/forge',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/main',GITHUB_SHA:sha,CLOUDFLARE_ACCOUNT_ID:ACCOUNT,GITHUB_TOKEN:'synthetic-metadata-only'};
const event={repository:{full_name:'betsudo/forge'},ref:'refs/heads/main',after:sha,deleted:false};
test('only matching same-repository push/main/checkout/account is admitted',()=>{
 validateAuthority(env,event,sha);
 for(const change of [{GITHUB_REPOSITORY:'attacker/forge'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_EVENT_NAME:'workflow_run'},{GITHUB_REF:'refs/heads/release/x'},{GITHUB_SHA:'bad'},{CLOUDFLARE_ACCOUNT_ID:'b'.repeat(32)}])assert.throws(()=>validateAuthority({...env,...change},event,sha));
 for(const change of [{after:'b'.repeat(40)},{deleted:true},{repository:{full_name:'attacker/forge'}},{ref:'refs/heads/development'}])assert.throws(()=>validateAuthority(env,{...event,...change},sha));
 assert.throws(()=>validateAuthority(env,event,'b'.repeat(40)));
});
test('freshness refuses newer main and API redirects/errors without forwarding credentials',async()=>{
 let calls=0;const api=async(url,init)=>{calls++;assert.equal(url,'https://api.github.com/repos/betsudo/forge/git/ref/heads/main');assert.equal(init.redirect,'manual');return Response.json({ref:'refs/heads/main',object:{type:'commit',sha}});};
 await checkFreshness(env,api);assert.equal(calls,1);
 await assert.rejects(checkFreshness(env,async()=>Response.json({ref:'refs/heads/main',object:{type:'commit',sha:'b'.repeat(40)}})),/superseded/);
 await assert.rejects(checkFreshness(env,async()=>new Response(null,{status:302,headers:{location:'https://example.invalid'}})));
 await assert.rejects(checkFreshness({...env,GITHUB_TOKEN:''},api));assert.equal(calls,1);
 await assert.rejects(boundedJSON(new Response('x'.repeat(65537))),/oversized/);
});
test('unexpected resources, raw secret values, modes and domains fail before deployment',()=>{
 const config={producer:{name:'@cloudflare/vite-plugin',version:'2.0.3'},settings:{accountId:ACCOUNT},buildContext:{isPreview:false,mode:'production'}},bytes=Buffer.alloc(500);
 assert.match(validateBuild(config,expectedWorker,bytes).bundle_sha256,/^[a-f0-9]{64}$/);
 for(const edit of [w=>w.env.DB.id='b'.repeat(32),w=>w.domains=['example.invalid'],w=>w.env.SERVER_SECRET.value='synthetic-secret',w=>w.env.PUBLISHER_GITHUB_IDS={type:'text',value:'999'},w=>w.env.EXTRA={type:'text',value:'unexpected'}]){const w=structuredClone(expectedWorker);edit(w);assert.throws(()=>validateBuild(config,w,bytes));}
 assert.throws(()=>validateBuild({...config,buildContext:{mode:'staging',isPreview:true}},expectedWorker,bytes));
});
test('smoke uses bounded public GETs and rejects changed manifest instead of claiming success',async()=>{
 const requests=[];const fake=async(url,init)=>{requests.push({url,init});if(url.endsWith('/landing.css'))return new Response('.site-header{display:flex}',{headers:{'content-type':'text/css'}});if(url.endsWith('/landing.js'))return new Response('/* motion-toggle appearance */',{headers:{'content-type':'text/javascript'}});if(url.endsWith('/v1/sets'))return Response.json({error:'unauthorized'},{status:401});return new Response(url.includes('/compiler/')?'changed manifest':'Forge FetchZkConfigProvider',{headers:{'content-security-policy':"default-src 'none'"}});};
 await assert.rejects(smoke(fake),/manifest changed/);assert.equal(requests.length,6);assert.deepEqual(requests.map(q=>new URL(q.url).pathname),['/','/getting-started','/landing.css','/landing.js','/v1/sets','/102033808/zkir-3.1/midnight-did/1.0.0/compiler/contract-manifest.json']);for(const q of requests){assert.equal(q.init.method,'GET');assert.equal(q.init.redirect,'manual');assert.equal(q.init.credentials,'omit');assert.ok(q.url.startsWith('https://zkir.download/'));assert.equal(q.init.headers,undefined);}
 await assert.rejects(smoke(async()=>new Response(null,{status:302})),/HTTP status/);
});

test('smoke refuses missing or oversized landing assets before later reads',async()=>{
 for(const [badPath,body,headers,pattern] of [
  ['/landing.css','not CSS',{'content-type':'text/html'},/CSS content type/],
  ['/landing.css','.site-header'+ 'x'.repeat(131072),{'content-type':'text/css'},/oversized/],
  ['/landing.js','not the script',{'content-type':'text/javascript'},/motion script missing/]
 ]){
  const paths=[];
  const fake=async(url,init)=>{const path=new URL(url).pathname;paths.push(path);assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'manual');assert.equal(init.headers,undefined);
   if(path===badPath)return new Response(body,{headers});
   if(path==='/landing.css')return new Response('.site-header{}',{headers:{'content-type':'text/css'}});
   return new Response('Forge FetchZkConfigProvider',{headers:{'content-security-policy':"default-src 'none'"}});};
  await assert.rejects(smoke(fake),pattern);assert.equal(paths.at(-1),badPath);assert.ok(!paths.includes('/v1/sets'));
 }
});
