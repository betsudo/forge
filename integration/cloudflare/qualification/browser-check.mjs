import {FetchZkConfigProvider as V5} from 'fetch-provider-v5';
import {FetchZkConfigProvider as V6} from 'fetch-provider-v6';
import fixture from './browser-fixture.json';
const button=document.querySelector('#run'),output=document.querySelector('#result');
const digest=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
button.addEventListener('click',async()=>{
 button.disabled=true;output.textContent='RUNNING';const start=performance.now(),results=[];
 try{
  const base=document.querySelector('#base').value;
  for(const [name,Provider]of[['5.0.3',V5],['6.0.0',V6]]){
   const provider=new Provider(base,{fetchFunc:(url,init)=>globalThis.fetch(url,init),expectedManifestHash:fixture.manifest_sha256});
   if(await provider.getArtifactRuntimeVersion()!==fixture.runtime)throw Error('wrong runtime');
   for(const f of fixture.files){const raw=await provider[{prover:'getProverKey',verifier:'getVerifierKey',zkir:'getZKIR'}[f.kind]](f.circuit);const sha=await digest(raw);if(raw.byteLength!==f.bytes||sha!==f.sha256)throw Error('wrong bytes: '+f.circuit+'/'+f.kind);results.push({provider:name,circuit:f.circuit,kind:f.kind,bytes:raw.byteLength,sha256:sha});}
   for(const [test,p,circuit]of[['wrong-pin',new Provider(base,{fetchFunc:(url,init)=>globalThis.fetch(url,init),expectedManifestHash:'0'.repeat(64)}),'deactivate'],['missing-circuit',provider,'not_a_real_circuit']]){let rejected=false;try{await p.getVerifierKey(circuit);}catch{rejected=true;}if(!rejected)throw Error(test+' accepted');}
  }
  output.textContent=JSON.stringify({result:'PASS',base_url:base,expected_manifest_hash:fixture.manifest_sha256,elapsed_ms:Math.round(performance.now()-start),artifact_checks:results.length,checks:results},null,2);
 }catch(error){output.textContent=JSON.stringify({result:'FAIL',message:String(error),cause:String(error.cause),completed:results.length},null,2);}finally{button.disabled=false;}
});
