import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const origin='https://zkir.download';
const manifest='/102033808/zkir-3.1/midnight-did/1.0.0/compiler/contract-manifest.json';
const pin='f3267b83f5d71ef921643bb79cb7c625d9eab1607a234d925be0a8dd569e0d18';
export async function smoke(fetcher=fetch){
 const signal=AbortSignal.timeout(45000),observed=[];
 for(const [path,status,cap] of [['/',200,262144],['/getting-started',200,262144],['/landing.css',200,131072],['/landing.js',200,131072],['/v1/sets',401,4096],[manifest,200,131072]]){
  const r=await fetcher(origin+path,{method:'GET',redirect:'manual',credentials:'omit',signal});assert.equal(r.status,status,'unexpected live HTTP status');
  const reader=r.body.getReader(),chunks=[];let length=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;assert.ok(length<=cap,'oversized smoke response');chunks.push(value);}}
  catch(error){void reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
  const bytes=Buffer.concat(chunks),text=bytes.toString('utf8');
  if(path==='/'){assert.match(text,/Forge/);assert.match(r.headers.get('content-security-policy')||'',/default-src 'none'/);}
  if(path==='/getting-started')assert.match(text,/FetchZkConfigProvider/);
  if(path==='/landing.css'){assert.match(r.headers.get('content-type')||'',/^text\/css(?:;|$)/i,'landing CSS content type');assert.match(text,/\.site-header\b/,'landing stylesheet missing');}
  if(path==='/landing.js'){assert.match(r.headers.get('content-type')||'',/^(?:text|application)\/javascript(?:;|$)/i,'landing JS content type');assert.match(text,/motion-toggle/,'landing motion script missing');assert.match(text,/appearance/,'landing theme script missing');}
  if(path===manifest)assert.equal(createHash('sha256').update(bytes).digest('hex'),pin,'original manifest changed');
  observed.push({path,status,bytes:length});
 }
 return {status:'PASS_READ_ONLY_SMOKE',origin,observed,compiler_manifest_sha256:pin,scope:'public UI/guide/landing assets, anonymous denial and original pinned manifest; no login, publishing, key or database mutation'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await smoke()));}catch{console.error('Registry smoke failed; deployment may already be live. Inspect the recorded version; no automatic rollback attempted.');process.exitCode=1;}}
