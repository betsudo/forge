import {FetchZkConfigProvider as Provider5} from 'fetch-provider-v5';
import {FetchZkConfigProvider as Provider6} from 'fetch-provider-v6';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function checkProviders(baseURL,directory){
 const raw=await fs.readFile(path.join(directory,'compiler/contract-manifest.json')),manifest=JSON.parse(raw),info=JSON.parse(await fs.readFile(path.join(directory,'compiler/contract-info.json'))),pin=sha(raw),circuits=info.circuits.filter(c=>c.proof===true).map(c=>c.name),versions=[];
 for(const [version,Provider]of [['5.0.3',Provider5],['6.0.0',Provider6]]){
  const provider=new Provider(baseURL,{expectedManifestHash:pin}),files=[];
  assert.equal(await provider.getArtifactRuntimeVersion(),manifest['runtime-version']);
  for(const name of circuits){
   for(const [kind,method,relative]of [['prover','getProverKey',`keys/${name}.prover`],['verifier','getVerifierKey',`keys/${name}.verifier`],['binary_ir','getZKIR',`zkir/${name}.bzkir`]]){
    const expected=await fs.readFile(path.join(directory,relative)),actual=await provider[method](name);assert.equal(actual.length,expected.length);assert.equal(sha(actual),sha(expected));files.push({circuit:name,kind,bytes:actual.length,sha256:sha(actual)});
   }
  }
  await assert.rejects(new Provider(baseURL,{expectedManifestHash:'0'.repeat(64)}).getVerifierKey(circuits[0]));
  await assert.rejects(provider.getVerifierKey('missing_circuit'));
  versions.push({version,files,default_integrity:'require',runtime_version:manifest['runtime-version'],wrong_manifest_pin_rejected:true,missing_circuit_rejected:true});
 }
 return {base_url:baseURL,expected_manifest_hash:pin,circuit_count:circuits.length,providers:versions,scope:'Real published FetchZkConfigProvider retrieval/integrity/runtime APIs. No SDK transaction, proof-generation or cross-era compatibility claim.'};
}
if(process.argv[2]&&process.argv[3])console.log(JSON.stringify(await checkProviders(process.argv[2],process.argv[3]),null,2));
