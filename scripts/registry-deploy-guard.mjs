import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {ACCOUNT,readBuild} from './check-registry-deployment.mjs';
export function validateAuthority(env,event,head){
 assert.equal(env.GITHUB_REPOSITORY,'betsudo/forge','wrong repository');
 assert.equal(env.GITHUB_EVENT_NAME,'push','only a main push deploys');
 assert.equal(env.GITHUB_REF,'refs/heads/main','wrong ref');
 assert.match(env.GITHUB_SHA||'',/^[a-f0-9]{40}$/,'invalid commit');
 assert.equal(event.repository?.full_name,env.GITHUB_REPOSITORY,'event repository mismatch');
 assert.equal(event.ref,env.GITHUB_REF,'event ref mismatch');
 assert.equal(event.after,env.GITHUB_SHA,'event commit mismatch');
 assert.notEqual(event.deleted,true,'deleted ref');
 assert.equal(head,env.GITHUB_SHA,'checkout mismatch');
 assert.equal(env.CLOUDFLARE_ACCOUNT_ID,ACCOUNT,'wrong Cloudflare account');
}
export async function boundedJSON(response,limit=65536){
 assert.ok(response.ok,'upstream API request failed');const reader=response.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;assert.ok(total<=limit,'oversized API response');chunks.push(value);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch(error){void reader.cancel().catch(()=>{});throw error;}
 finally{reader.releaseLock();}
}
export async function checkFreshness(env,fetcher=fetch){
 assert.ok(env.GITHUB_TOKEN,'GitHub metadata token absent');
 const response=await fetcher('https://api.github.com/repos/betsudo/forge/git/ref/heads/main',{headers:{authorization:'Bearer '+env.GITHUB_TOKEN,accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'manual',signal:AbortSignal.timeout(15000)});
 const ref=await boundedJSON(response);assert.equal(ref.ref,'refs/heads/main','wrong remote ref');
 assert.equal(ref.object?.type,'commit','remote ref is not a commit');assert.equal(ref.object.sha,env.GITHUB_SHA,'superseded main commit; no deployment attempted');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
 const env=process.env;assert.ok(env.CLOUDFLARE_API_TOKEN,'production deployment token absent');
 validateAuthority(env,JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')),execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim());
 assert.equal(execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}),'','tracked source changed during build');
 const build=readBuild();await checkFreshness(env);console.log(JSON.stringify({status:'AUTHORIZED_EXACT_MAIN',commit:env.GITHUB_SHA,...build}));
 }catch{console.error('Registry deployment refused: invalid authority, stale source, missing token or unexpected build. No Cloudflare deployment was invoked by this guard.');process.exitCode=1;}
}
