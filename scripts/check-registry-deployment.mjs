import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export const ACCOUNT='3244a89b22728bb80d312fc329a4b278';
export const WORKER='forge-registry';
export const expectedWorker={name:WORKER,compatibilityDate:'2026-12-15',domains:['zkir.download'],env:{
 EXTERNAL_ORIGIN:{type:'text',value:'https://zkir.download'},OWNER_GITHUB_ID:{type:'text',value:'102033808'},ADMIN_GITHUB_ID:{type:'text',value:'102033808'},BILLING_ENABLED:{type:'text',value:'false'},
 DB:{type:'d1',name:'forge-registry',id:'516b79cc-0891-457b-8a52-ea1bb200034c'},ARTIFACTS:{type:'r2',name:'forge-registry-artifacts'},
 GITHUB_CLIENT_ID:{type:'secret'},GITHUB_CLIENT_SECRET:{type:'secret'},SERVER_SECRET:{type:'secret'}},manifest:{type:'partial',mainModule:'index.js',modules:{}}};
export function validateBuild(config,worker,bundle){
 assert.deepEqual(config,{producer:{name:'@cloudflare/vite-plugin',version:'2.0.3'},settings:{accountId:ACCOUNT},buildContext:{isPreview:false,mode:'production'}},'unexpected build mode/account/producer');
 assert.deepEqual(worker,expectedWorker,'unexpected production bindings, secrets or domain');
 assert.ok(bundle.length>100 && bundle.length<4*1024*1024,'unexpected bundle size');
 return {account:ACCOUNT,worker:WORKER,bundle_sha256:createHash('sha256').update(bundle).digest('hex')};
}
export function readBuild(){const p='integration/cloudflare/.cloudflare/output/v1/';return validateBuild(JSON.parse(readFileSync(p+'config.json')),JSON.parse(readFileSync(p+'workers/default/worker.config.json')),readFileSync(p+'workers/default/bundle/index.js'));}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(readBuild()));
