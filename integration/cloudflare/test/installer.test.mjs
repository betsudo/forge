import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {cliInstaller} from '../cli-installer.mjs';

test('installer is a credential-free bounded static GET/HEAD, not an upload route',async()=>{
 for(const method of ['GET','HEAD']){
  const response=await worker.fetch(new Request('https://zkir.download/install.sh',{method}),{});
  assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/^text\/x-shellscript/);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(await response.text(),method==='GET'?cliInstaller:'');
 }
 assert.ok(cliInstaller.length<80000);assert.ok(cliInstaller.startsWith('#!/bin/sh\n'));
 assert.match(cliInstaller,/68177A52E5E37FDCF31DAEF04BEFC05538080D6E/);
 assert.match(cliInstaller,/--install-deps/);assert.doesNotMatch(cliInstaller,/BEGIN PGP PRIVATE KEY/);
 const denied=await worker.fetch(new Request('https://zkir.download/install.sh',{method:'POST'}),{});assert.notEqual(denied.status,200);
});
