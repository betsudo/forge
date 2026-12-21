import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {welcomePage,publicationsPage,keysPage,secretPage,guidePage,clientScript,themeScript,errorPage} from '../ui.mjs';
import {pilotRequestURL} from '../landing.mjs';
const csrf='test-csrf',id='a'.repeat(64),pin='b'.repeat(64),base='https://zkir.download/102033808/zkir-3.1/midnight-did/1.0.0/';
const publication={id,state:'published',contract:{name:'midnight-did',version:'1.0.0'},publisher:{github_id:'102033808',github_login:'Owner'},zkir_version:'3.1',description:'DID contract',circuit_count:12,published_at:1700000000000,base_url:base,expected_manifest_hash:pin,publication_url:base+'publication.json',signature_url:base+'publication.json.asc',verification_url:base+'verification.json',metadata:{compiler:{version:'0.36.0',runtime_version:'0.21.0'},signing_fingerprint:'c'.repeat(40),source:null,files:[{path:'compiler/contract-info.json',bytes:100,sha256:'d'.repeat(64)},{path:'compiler/contract-manifest.json',bytes:200,sha256:pin},{path:'contract/index.js',bytes:480904,sha256:'e'.repeat(64)},{path:'keys/deactivate.prover',bytes:8395465,sha256:'f'.repeat(64)}]},verification:{schema:1,github_id:'102033808',github_login:'Owner',primary_fingerprint:'c'.repeat(40),signing_fingerprint:'c'.repeat(40),checked_at:'2026-12-15T20:00:00.000Z',method:'detached-openpgp-and-current-GitHub-registration'}};
test('public onboarding has a real client acquisition and runnable pinned provider example',async()=>{
 const html=await guidePage({origin:'https://zkir.download'}).text();
 assert.match(html,/releases\/tag\/registry-cli-2026\.12\.21-beta\.1/);assert.match(html,/curl -fsSL https:\/\/zkir.download\/install.sh/);assert.match(html,/zkir-download\/account.json/);assert.match(html,/--api-key-env FORGE_API_KEY/);assert.doesNotMatch(html,/forge-cloudflare/);assert.match(html,/gpg --verify SHA256SUMS.asc SHA256SUMS/);assert.match(html,/shasum -a 256 -c SHA256SUMS/);assert.match(html,/68177A52E5E37FDCF31DAEF04BEFC05538080D6E/);
 assert.match(html,/id="try-example"/);assert.match(html,/@midnightntwrk\/midnight-js-fetch-zk-config-provider@6\.0\.0/);assert.match(html,/getVerifierKey\(&#39;deactivate&#39;\)/);assert.match(html,/f3267b83f5d71ef921643bb79cb7c625d9eab1607a234d925be0a8dd569e0d18/);assert.match(html,/Node 22\.12/);assert.match(html,/1593/);
 const example=html.match(/Save as read-example\.mjs<\/div><pre><code>([\s\S]*?)<\/code>/)?.[1];assert.ok(example);assert.ok(example.includes('\nconst provider'));assert.ok(!example.includes('\\n'));
 assert.match(html,/<details class="help-details"><summary>Sources, snapshots and optional provenance<\/summary>/);assert.doesNotMatch(html,/<details[^>]*open/);assert.doesNotMatch(html,/name="csrf"|\/api\/keys/);assert.match(html,/artifacts and any selected sources or provenance are public/);
 const request=new URL(pilotRequestURL);assert.equal(request.origin,'https://github.com');assert.equal(request.pathname,'/betsudo/forge/issues/new');assert.match(request.searchParams.get('body'),/Do not include API keys/);assert.doesNotMatch(html,/invitation|invited|remaining slots/i);assert.match(html,/first 15 total GitHub accounts/);
});
test('active key rendering uses the database observation and refusal pages remain friendly',async()=>{
 const keys=[{id:'0123456789ab',label:'DB active',expires_at:2,revoked_at:null,observed_at:1,active:1},{id:'1123456789ab',label:'DB expired',expires_at:9999999999999,revoked_at:null,observed_at:1,active:0}];
 const html=await keysPage({keys,csrf}).text();assert.match(html,/<strong>1<\/strong> active key/);assert.match(html,/\/api\/keys\/0123456789ab\/revoke/);assert.doesNotMatch(html,/\/api\/keys\/1123456789ab\/revoke/);
 for(const [code,status,text] of [['key_limit',429,'active key limit'],['key_history_limit',429,'history limit'],['key_not_created',409,'not created'],['preview_full',503,'preview is full'],['signin_unavailable',503,'temporarily unavailable'],['invalid_provider_identity',403,'identity could not be verified']]){
  const response=errorPage({code,status});assert.equal(response.status,status);const body=await response.text();assert.ok(body.includes(text));assert.ok([...body.matchAll(/href="([^"]+)"/g)].map(([,href])=>new URL(href,'https://zkir.download')).some(link=>link.origin==='https://github.com'&&link.pathname==='/betsudo/forge/issues/new'));assert.doesNotMatch(body,/\{"error"/);
 }
});
test('welcome describes app/provider consumption and exposes one GitHub CTA without private controls',async()=>{
 const html=await welcomePage().text();assert.match(html,/Smart-contract/);assert.doesNotMatch(html,/ZKIR 3\.0|ZKIR 3\.1/);assert.match(html,/href="\/getting-started"/);assert.match(html,/Fetch in your app/);assert.match(html,/For Midnight builders, with love/);assert.equal((html.match(/href="\/auth\/github\/start"/g)||[]).length,1);assert.doesNotMatch(html,/<script>|\/api\/keys|artifacts\/prover/);
});
test('publication UI groups a complete release with provider URL, SDK pin, metadata and literal filtering',async()=>{
 let html=await publicationsPage({publications:[publication],csrf}).text();assert.match(html,/1<\/strong> published release/);assert.match(html,/12 circuits/);assert.match(html,/Copy provider URL/);assert.match(html,/FetchZkConfigProvider/);assert.match(html,new RegExp(pin));assert.match(html,/fetchFunc:/);assert.match(html,/globalThis.fetch/);assert.match(html,/Verified signature/);assert.match(html,/publication\.json\.asc/);assert.doesNotMatch(html,/artifacts\/prover|>Verifier</);assert.match(html,/aria-current="page">Publications/);
 html=await publicationsPage({publications:[publication],csrf,query:'missing'}).text();assert.match(html,/No matching publications/);assert.doesNotMatch(html,/class="publication-row"/);
 html=await publicationsPage({publications:[publication],csrf,profile:'3.0'}).text();assert.doesNotMatch(html,/class="publication-row"/);
});
test('publication names/descriptions and key labels render as inert text',async()=>{
 const malicious='"><img src=x onerror=alert(1)>';
 const html=await publicationsPage({publications:[{...publication,description:malicious}],csrf}).text();assert.doesNotMatch(html,/<img/);assert.match(html,/&lt;img/);
 const key=await keysPage({keys:[{id:'0123456789ab',label:malicious,expires_at:Date.now()+10000}],csrf}).text();assert.doesNotMatch(key,/<img/);assert.match(key,/&lt;img/);
});
test('once-only key is absent from copy controls and later pages; expired/revoked keys cannot be revoked again',async()=>{
 const token='fk_0123456789ab_'+'a'.repeat(43),keys=[{id:'0123456789ab',label:'Forge CLI',expires_at:Date.now()+10000},{id:'1123456789ab',label:'Expired',expires_at:1},{id:'2123456789ab',label:'Revoked',expires_at:Date.now()+10000,revoked_at:1}];
 const html=await keysPage({keys,csrf}).text();assert.match(html,/1<\/strong> active key/);assert.equal((html.match(/action="\/api\/keys\/.*\/revoke"/g)||[]).length,1);assert.doesNotMatch(html,new RegExp(token));
 const reveal=await secretPage({token,csrf}).text();assert.equal(reveal.split(token).length-1,1);assert.doesNotMatch(reveal,/data-copy|localStorage|aria-live|<script>/);assert.match(reveal,/chmod 600/);
});
test('quickstart uses full compiler output, GPG and Fetch provider config with current origin',async()=>{
 const html=await guidePage({csrf,origin:'https://registry.example'}).text();assert.match(html,/--server https:\/\/registry.example/);assert.match(html,/--from-compiler/);assert.match(html,/--contract-version 1.0.0/);assert.match(html,/FULL_GPG_PRIMARY_FINGERPRINT/);assert.match(html,/expectedManifestHash/);assert.match(html,/globalThis.fetch/);assert.match(html,/latest\.json/);assert.doesNotMatch(html,/--from-export|zkir-forge prepare|fk_[a-f0-9]{12}_|<script>/);
});
test('copy script runs only on explicit button clicks and handles unavailable clipboard without fetching or storing',async()=>{
 const values=[],status={textContent:''};let click;
 const button={parentElement:{querySelector:()=>status},getAttribute:()=>base,addEventListener:(event,handler)=>{assert.equal(event,'click');click=handler;}};
 const context={document:{querySelectorAll:selector=>{assert.equal(selector,'button[data-copy]');return [button];}},navigator:{clipboard:{writeText:async value=>values.push(value)}}};
 vm.runInNewContext(clientScript,context);assert.deepEqual(values,[]);await click();assert.deepEqual(values,[base]);assert.equal(status.textContent,'Copied');
 context.navigator.clipboard.writeText=async()=>{throw Error('denied');};await click();assert.match(status.textContent,/Copy unavailable/);assert.doesNotMatch(clientScript,/fetch\(|localStorage|sessionStorage/);
});

test('source references open the exact signed code revision and fall back only when absent',async()=>{
 const source={repository:'https://github.com/midnightntwrk/midnight-did',revision:'a'.repeat(40)};
 let html=await publicationsPage({publications:[{...publication,metadata:{...publication.metadata,source}}],csrf}).text();assert.match(html,new RegExp('href="'+source.repository+'/tree/'+source.revision+'"'));
 html=await publicationsPage({publications:[{...publication,metadata:{...publication.metadata,source:{...source,revision:null}}}],csrf}).text();assert.match(html,new RegExp('href="'+source.repository+'"'));assert.doesNotMatch(html,/\/tree\//);
 html=await publicationsPage({publications:[{...publication,metadata:{...publication.metadata,source:{repository:'javascript:alert(1)',revision:source.revision}}}],csrf}).text();assert.doesNotMatch(html,/javascript:|Source reference/);
});
test('verified details bind account and full fingerprints, and unavailable records never invent a green badge',async()=>{
 const html=await publicationsPage({publications:[publication],csrf}).text();assert.match(html,/Signed publication verified/);assert.match(html,/2026-12-15T20:00:00.000Z/);assert.match(html,/Signing fingerprint/);assert.match(html,/not GitHub’s commit verification/);
 for(const verification of[undefined,{...publication.verification,github_id:'99'},{...publication.verification,primary_fingerprint:'a'.repeat(40)},{...publication.verification,checked_at:'not a date'}]){const bad=await publicationsPage({publications:[{...publication,verification}],csrf}).text();assert.match(bad,/Signature record unavailable/);assert.doesNotMatch(bad,/Verified signature<|Signed publication verified/);}
});
test('file inventory shows pinned paths, exact per-file bytes and logical total without a billing claim',async()=>{
 const snap={...publication,base_url:'https://zkir.download/102033808/zkir-3.1/did/snapshot/',pinned_base_url:'https://zkir.download/102033808/zkir-3.1/did/snapshot/'+id+'/'};
 const html=await publicationsPage({publications:[snap],csrf}).text();const total=publication.metadata.files.reduce((n,f)=>n+f.bytes,0);
 assert.match(html,new RegExp(new Intl.NumberFormat('en').format(total)+' bytes across'));assert.match(html,/8,395,465 bytes/);assert.match(html,/8.01 MiB/);assert.match(html,/contract\/index.js/);assert.match(html,/logical size is not a storage or transfer bill/);assert.match(html,new RegExp('href="'+snap.pinned_base_url+'keys/deactivate.prover"'));assert.match(html,/<details class="publication-files">/);assert.doesNotMatch(html,/<details class="publication-files" open/);
});
test('malformed inventory cannot create unsafe links or a plausible partial size',async()=>{
 for(const files of[undefined,[{path:'keys/../stolen',bytes:1,sha256:'a'.repeat(64)}],[{path:'keys/a',bytes:-1,sha256:'a'.repeat(64)}],[{path:'keys/a',bytes:1,sha256:'wrong'}]]){
  const html=await publicationsPage({publications:[{...publication,metadata:{...publication.metadata,files}}],csrf}).text();assert.match(html,/Size unavailable/);assert.match(html,/File inventory and bundle size unavailable/);assert.doesNotMatch(html,/package-file-list|stolen/);
 }
});

test('workspace theme buttons preserve the existing preference without form submission',()=>{
 const store=new Map([['forge-theme','dark']]),buttons=['system','light','dark'].map(value=>({dataset:{themeChoice:value},setAttribute(){},addEventListener(event,fn){assert.equal(event,'click');this.click=fn;}}));
 const root={dataset:{}};vm.runInNewContext(themeScript,{document:{documentElement:root,querySelectorAll:()=>buttons},window:{addEventListener(){}},matchMedia:()=>({matches:false,addEventListener(){}}),localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
 assert.equal(root.dataset.theme,'dark');buttons[1].click();assert.equal(store.get('forge-theme'),'light');buttons[2].dataset.themeChoice='javascript:bad';buttons[2].click();assert.equal(store.get('forge-theme'),'system');assert.equal(root.dataset.theme,'light');assert.equal(store.size,1);
});
test('error recovery uses safe GET links and never automatically retries mutations',async()=>{
 const r=errorPage({status:403,code:'csrf',csrf});assert.equal(r.status,403);const html=await r.text();assert.match(html,/Reload API keys/);assert.doesNotMatch(html,/action="\/api\/keys"|fk_/);assert.match(html,/Independent tooling for Midnight developers/);assert.match(html,/Color theme/);
});
test('source files and related registry reference appear only from safe optional metadata',async()=>{
 const m={...publication.metadata,schema:'forge.publication/v2',source_package:{manifest_path:'sources/source-manifest.json',manifest_sha256:'a'.repeat(64)},package_url:'https://www.npmjs.com/package/@midnight-ntwrk/did/v/1.0.0',files:[...publication.metadata.files,{path:'sources/project/did.compact',bytes:12,sha256:'b'.repeat(64)},{path:'sources/source-manifest.json',bytes:50,sha256:'a'.repeat(64)}]};
 let html=await publicationsPage({publications:[{...publication,metadata:m}],csrf}).text();assert.match(html,/Related package/);assert.match(html,/import report/);assert.match(html,/sources\//);assert.match(html,/no independent rebuild/);assert.match(html,/compiler and source-package files/);
 html=await publicationsPage({publications:[{...publication,metadata:{...m,package_url:'https://evil.example/secret'}}],csrf}).text();assert.doesNotMatch(html,/evil.example|Related package/);
});
