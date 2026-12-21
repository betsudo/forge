#!/usr/bin/env python3
import argparse
import io
from unittest import mock
import hashlib
import json
import os
import subprocess
import pathlib
import tempfile
import unittest
import forge_client as client
import forge_publications as publications

class CompilerInputTests(unittest.TestCase):
 def setUp(self):
  self.temporary=tempfile.TemporaryDirectory(prefix='forge-publication-input-');self.root=pathlib.Path(self.temporary.name)
  self.files={'keys/alpha.prover':b'prover','keys/alpha.verifier':b'verifier','zkir/alpha.bzkir':b'binary','zkir/alpha.zkir':json.dumps({'version':{'major':3,'minor':1}}).encode(),'compiler/contract-info.json':json.dumps({'compiler-version':'0.37.0','runtime-version':'0.22.0','circuits':[{'name':'alpha','proof':True}]}).encode()}
  manifest={'manifest-version':'1','compiler-version':'0.37.0','runtime-version':'0.22.0'}
  for name,data in self.files.items():
   directory,file=name.split('/');manifest.setdefault(directory,{'type':'directory'})[file]={'type':'file','size':len(data),'hash':hashlib.sha256(data).hexdigest()}
   p=self.root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data)
  (self.root/'compiler/contract-manifest.json').write_text(json.dumps(manifest))
  self.args=argparse.Namespace(from_compiler=self.root,contract_name='my-contract',contract_version='1.0.0',zkir_version='3.1',description='Synthetic test only',repository=None,revision=None,signing_key='a'*40)
  self.publisher={'github_id':'102033808','github_login':'Owner'}
 def tearDown(self):self.temporary.cleanup()
 def prepare(self):return publications.prepare(client,self.args,self.publisher)
 def test_original_compiler_bytes_and_deterministic_metadata(self):
  before=(self.root/'compiler/contract-manifest.json').read_bytes();one=self.prepare();two=self.prepare();self.assertEqual(one[2],two[2]);self.assertEqual(one[3],before);self.assertEqual((self.root/'compiler/contract-manifest.json').read_bytes(),before);self.assertEqual(len(one[1]['files']),6)
 def test_git_and_gpg_children_omit_selected_environment_credentials(self):
  name='FORGE_PUBLICATION_FIXTURE_KEY';one='fk_'+'a'*12+'_'+'b'*43;two='fk_'+'c'*12+'_'+'d'*43
  self.args.signing_key=None;self.args.credential_env=name;seen=[]
  def child(command,**kwargs):
   seen.append(command[0]);self.assertNotIn(name,kwargs['env']);self.assertNotIn('FORGE_API_KEY',kwargs['env']);self.assertEqual(kwargs['env']['KEEP_MARKER'],'retained');self.assertNotIn(one,str(command));self.assertNotIn(two,str(command))
   if command[0]=='git':return subprocess.CompletedProcess(command,0,stdout='a'*40+'\n',stderr='')
   self.assertEqual(command[0],'gpg');self.assertNotIn(one,kwargs['input'].decode());pathlib.Path(command[command.index('--output')+1]).write_text('synthetic-signature');return subprocess.CompletedProcess(command,0,stdout=b'',stderr=b'')
  with mock.patch.dict(os.environ,{name:one,'FORGE_API_KEY':two,'KEEP_MARKER':'retained'},clear=True),mock.patch.object(publications.subprocess,'run',side_effect=child):
   prepared=self.prepare();signature=publications.sign_metadata(client,prepared[2],'a'*40,5,name);self.assertEqual(signature,'synthetic-signature');self.assertEqual(os.environ[name],one)
  self.assertEqual(seen,['git','gpg'])
 def test_modified_declared_key_is_rejected(self):
  (self.root/'keys/alpha.prover').write_bytes(b'changed')
  with self.assertRaisesRegex(RuntimeError,'differs from original manifest'):self.prepare()
 def replace_file(self,path,raw):
  (self.root/path).write_bytes(raw)
  file=self.root/'compiler/contract-manifest.json';manifest=json.loads(file.read_bytes());directory,name=path.split('/');manifest.setdefault(directory,{'type':'directory'})[name]={'type':'file','size':len(raw),'hash':hashlib.sha256(raw).hexdigest()};file.write_text(json.dumps(manifest))
 def test_missing_source_map_footer_is_diagnosed_without_rewriting(self):
  (self.root/'contract').mkdir();raw=b'export const contract = {};\n';self.replace_file('contract/index.js',raw+b'//# sourceMappingURL=index.js.map\n');(self.root/'contract/index.js').write_bytes(raw)
  with self.assertRaisesRegex(RuntimeError,'exact 34-byte source-map footer is missing'):self.prepare()
  self.assertEqual((self.root/'contract/index.js').read_bytes(),raw)
 def test_managed_parent_suggests_contract_without_choosing(self):
  managed=self.root/'managed';child=managed/'trust-registry';child.mkdir(parents=True)
  for name in ['compiler','keys','zkir']:(self.root/name).rename(child/name)
  self.args.from_compiler=managed
  with self.assertRaisesRegex(RuntimeError,'Choose the contract output directory') as observed:self.prepare()
  self.assertIn(str(child),str(observed.exception));self.assertIn('--from-compiler',str(observed.exception));self.assertNotIn('symlink',str(observed.exception))
 def test_missing_directory_and_file_are_not_called_symlinks(self):
  self.args.from_compiler=self.root/'missing'
  with self.assertRaisesRegex(RuntimeError,'does not exist'):self.prepare()
  self.args.from_compiler=self.root/'compiler/contract-info.json'
  with self.assertRaisesRegex(RuntimeError,'must be a directory'):self.prepare()
  self.args.from_compiler=self.root;(self.root/'compiler/contract-info.json').unlink()
  with self.assertRaisesRegex(RuntimeError,'compiler artifact is missing: compiler/contract-info.json'):self.prepare()
 def test_compiler_info_uses_its_separate_two_mib_boundary(self):
  info=json.loads((self.root/'compiler/contract-info.json').read_bytes());info['padding']=''
  base=json.dumps(info,separators=(',',':')).encode();info['padding']='x'*(publications.MAX_COMPILER_JSON-len(base));raw=json.dumps(info,separators=(',',':')).encode()
  self.assertEqual(len(raw),2*1024*1024);self.replace_file('compiler/contract-info.json',raw)
  self.assertEqual(self.prepare()[4],raw)
  self.replace_file('compiler/contract-info.json',raw+b' ')
  with self.assertRaisesRegex(RuntimeError,'compiler/contract-info.json is 2,097,153 bytes; limit is 2,097,152 bytes'):self.prepare()
 def test_large_file_is_hashed_with_bounded_reads(self):
  raw=b'p'*(17*1024*1024+123);self.replace_file('keys/alpha.prover',raw)
  root,metadata,*_=self.prepare();item=next(f for f in metadata['files'] if f['path']=='keys/alpha.prover')
  self.assertEqual(item['bytes'],len(raw));self.assertEqual(item['sha256'],hashlib.sha256(raw).hexdigest())
  with self.assertRaisesRegex(RuntimeError,'limit is'):publications.read_bundle_file(client,root,item['path'])
 def test_multipart_resume_skips_only_verified_identical_parts(self):
  raw=b'p'*(17*1024*1024+123);self.replace_file('keys/alpha.prover',raw);root,metadata,*_=self.prepare();item=next(f for f in metadata['files'] if f['path']=='keys/alpha.prover');calls=[];first=hashlib.sha256(raw[:publications.PART_SIZE]).hexdigest()
  def request(server,key,path,method='GET',body=None,headers=None,timeout=30):
   calls.append((path,method,len(body or b'')))
   if path.endswith('/uploads'):return {'schema':1,'id':'a'*32,**item,'part_size':publications.PART_SIZE,'state':'open','parts':[{'number':1,'sha256':first,'bytes':publications.PART_SIZE,'etag':'first'}]}
   if path.endswith('/complete'):return item
   number=int(path.rsplit('/',1)[1]);self.assertLessEqual(len(body),publications.PART_SIZE);return {'number':number,'bytes':len(body),'sha256':hashlib.sha256(body).hexdigest(),'etag':'part'}
  with mock.patch.object(client,'request',side_effect=request),mock.patch.object(client,'emit'):
   self.assertEqual(publications.upload_multipart(client,'https://example.invalid','synthetic',root,item,'b'*64,30),item)
  self.assertEqual([c[0].rsplit('/',1)[1] for c in calls if c[1]=='PUT'],['2','3'])
 def test_open_bundle_file_detects_same_length_mutation(self):
  path='keys/alpha.prover'
  with self.assertRaisesRegex(RuntimeError,'changed while reading'):
   with publications.open_bundle_file(client,self.root,path) as stream:
    stream.read(1);(self.root/path).write_bytes(b'xxxxxx')
 def test_large_deadlines_remain_finite_and_bounded(self):
  self.assertEqual(client.positive_timeout('86400'),86400)
  for value in ['86400.1','inf','nan','0','-1']:
   with self.assertRaises(argparse.ArgumentTypeError):client.positive_timeout(value)
 def test_missing_compiler_file_is_rejected(self):
  (self.root/'keys/alpha.verifier').unlink()
  with self.assertRaises(RuntimeError):self.prepare()
 def test_symlink_parent_is_rejected(self):
  actual=self.root/'actual-keys';(self.root/'keys').rename(actual);(self.root/'keys').symlink_to(actual,target_is_directory=True)
  with self.assertRaisesRegex(RuntimeError,'symlink'):self.prepare()
 def test_credential_like_metadata_is_rejected(self):
  self.args.description='fk_0123456789ab_'+'a'*43
  with self.assertRaisesRegex(RuntimeError,'credential'):self.prepare()
 def test_unsupported_version_and_unsafe_contract_paths_are_rejected(self):
  self.args.zkir_version='2.0'
  with self.assertRaises(RuntimeError):self.prepare()
  self.args.zkir_version='3.1';self.args.contract_name='../contract'
  with self.assertRaises(RuntimeError):self.prepare()
 def test_unmanifested_private_files_are_never_uploaded(self):
  (self.root/'private-key').write_text('must not be inventoried')
  names={item['path'] for item in self.prepare()[1]['files']};self.assertNotIn('private-key',names)
 def test_boolean_minor_is_not_a_numeric_zkir_version(self):
  raw=json.dumps({'version':{'major':3,'minor':True}}).encode();(self.root/'zkir/alpha.zkir').write_bytes(raw)
  path=self.root/'compiler/contract-manifest.json';manifest=json.loads(path.read_bytes());manifest['zkir']['alpha.zkir']={'type':'file','size':len(raw),'hash':hashlib.sha256(raw).hexdigest()};path.write_text(json.dumps(manifest))
  with self.assertRaisesRegex(RuntimeError,'source version'):self.prepare()
 def test_repo_revision_and_signing_fingerprint_are_validated(self):
  self.args.revision='a'*40
  with self.assertRaises(RuntimeError):self.prepare()
  self.args.repository='https://github.com/owner/repo';self.prepare();self.args.signing_key='SHORTKEY'
  with self.assertRaisesRegex(RuntimeError,'full primary GPG fingerprint'):self.prepare()

 def test_optional_sources_are_signed_separately_and_reread(self):
  source=self.root/'public-source';source.mkdir();(source/'main.compact').write_text('import CompactStandardLibrary;')
  self.args.source_dir=source;self.args.package_url='https://www.npmjs.com/package/@owner/contract/v/1.0.0';root,meta,raw,manifest,info=self.prepare()
  self.assertEqual(meta['schema'],'forge.publication/v2');self.assertEqual(len(meta['files']),8);self.assertEqual(hashlib.sha256(publications.read_bundle_file(client,root,'sources/source-manifest.json')).hexdigest(),meta['source_package']['manifest_sha256']);self.assertEqual(manifest,(self.root/'compiler/contract-manifest.json').read_bytes())
  (source/'main.compact').write_text('changed')
  with self.assertRaisesRegex(RuntimeError,'changed'):publications.read_bundle_file(client,root,'sources/project/main.compact')
 def test_package_only_adds_no_source_files(self):
  self.args.package_url='https://github.com/owner/repo/pkgs/npm/contract';meta=self.prepare()[1];self.assertEqual(meta['schema'],'forge.publication/v2');self.assertIsNone(meta['source_package']);self.assertEqual(len(meta['files']),6)
 def test_source_credential_is_not_published(self):
  source=self.root/'public-source';source.mkdir();(source/'main.compact').write_text('// fk_0123456789ab_'+'a'*43);self.args.source_dir=source
  with self.assertRaisesRegex(RuntimeError,'credential'):self.prepare()

 def test_shared_submit_existing_publication_does_not_require_new_signature_bytes_to_match_old(self):
  root,meta,raw,manifest,info=self.prepare();identifier=publications.digest(raw);server='http://127.0.0.1:8123'
  base=server+'/102033808/zkir-3.1/my-contract/1.0.0/'
  receipt={'id':identifier,'state':'published','base_url':base,'pinned_base_url':base,'expected_manifest_hash':publications.digest(manifest)}
  class Response(io.BytesIO):
   status=200
   headers={}
  def public(req,timeout):
   self.assertFalse(req.has_header('Authorization'))
   if req.full_url==base+'publication.json':return Response(raw)
   if req.full_url==base+'compiler/contract-manifest.json':return Response(manifest)
   raise AssertionError('Do not compare a newly generated detached signature to the earlier immutable signature')
  with mock.patch.object(client,'request',return_value=receipt) as request,mock.patch.object(client.OPENER,'open',side_effect=public):
   observed=publications.submit(client,server,'synthetic',root,meta,raw,'new detached signature',manifest,info,None,10,self.publisher)
  self.assertEqual(observed,receipt);self.assertEqual(request.call_count,1)

if __name__=='__main__':unittest.main()
