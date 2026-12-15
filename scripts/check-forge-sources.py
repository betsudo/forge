#!/usr/bin/env python3
import argparse,json,os,pathlib,tempfile,unittest
from unittest import mock
import forge_sources as sources
class SourceTests(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name).resolve();self.write('contract/src/did.compact','import "../../jubjub/schnorr" prefix Schnorr_;\nimport CompactStandardLibrary;\n') ;self.write('jubjub/schnorr.compact','import "./cycle";');self.write('jubjub/cycle.compact','include "schnorr";')
 def tearDown(self):self.tmp.cleanup()
 def write(self,path,raw):p=self.root/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(raw);return p
 def args(self,**changes):return argparse.Namespace(source_dir=None,source_file=[self.root/'contract/src/did.compact'],source_root=self.root,import_dir=[],**changes)
 def build(self,args=None):return sources.SourcePackage(args or self.args(),'0.36.0')
 def test_sibling_parent_import_cycle_and_builtin(self):
  p=self.build();self.assertEqual(len(p.files),3);self.assertTrue(p.manifest['resolution']['complete']);self.assertEqual(len(p.edges),4);self.assertEqual(sum(e['status']=='builtin' for e in p.edges),1);self.assertNotIn(str(self.root),p.raw.decode());self.assertNotIn(sources.MANIFEST,[f['path'] for f in p.files]);self.assertEqual(p.raw,self.build().raw)
 def test_escaped_import_unresolved_no_outside_read(self):
  self.write('contract/src/did.compact','import "../../../outside";');p=self.build();self.assertFalse(p.manifest['resolution']['complete']);self.assertEqual(len(p.files),1)
 def test_comment_strings_selective_generics_and_local_module(self):
  self.write('contract/src/did.compact','// import "false";\nconst x = "import \'not-import\';";\n/* include "false" */ import { schnorr as s } from "../../jubjub/schnorr";\nmodule Local {}\nimport Local<Field> prefix L_;')
  p=self.build();self.assertEqual(len(p.edges),4);self.assertFalse(p.manifest['resolution']['complete']);self.assertEqual([e['specifier'] for e in p.edges if e['status']=='unresolved'],['Local'])
 def test_search_roots_and_unresolved_file(self):
  self.write('contract/src/did.compact','import "schnorr";import "not-there";');args=self.args();args.import_dir=[self.root/'jubjub'];p=self.build(args);self.assertEqual(len(p.files),3);self.assertFalse(p.manifest['resolution']['complete']);self.assertTrue(any(f['path'].startswith('sources/imports/0/') for f in p.files))
 def test_directory_selection_and_secret_omission(self):
  self.write('contract/src/.env','secret');self.write('contract/src/credentials.json','secret');self.write('contract/src/README.md','Build with pinned compiler.');self.write('contract/src/node_modules/private/file','secret');args=self.args();args.source_file=[];args.source_dir=self.root/'contract/src';p=self.build(args);self.assertTrue(any(f['path'].endswith('README.md') for f in p.files));self.assertNotIn('secret',b''.join(p.data.values()).decode());self.assertEqual(len(p.manifest['omitted']),3)
 def test_symlink_entry_and_parent_rejected(self):
  link=self.root/'leak.compact';link.symlink_to(self.root/'contract/src/did.compact');a=self.args();a.source_file=[link]
  with self.assertRaises(RuntimeError):self.build(a)
  root=sources.Root(self.root,'sources/project');(self.root/'alias').symlink_to(self.root/'jubjub',target_is_directory=True)
  with self.assertRaises(RuntimeError):root.read('alias/schnorr.compact')
 def test_mutation_after_inventory_rejected(self):
  p=self.build();self.write('jubjub/cycle.compact','changed')
  with self.assertRaisesRegex(RuntimeError,'changed'):p.read('sources/project/jubjub/cycle.compact')
 def test_same_size_read_mutation_rejected(self):
  path=self.write('big.compact','a'*100000);root=sources.Root(self.root,'sources/project');original=os.read;once=False
  def changed(fd,n):
   nonlocal once
   b=original(fd,n)
   if not once:once=True;path.write_text('b'*100000)
   return b
  with mock.patch.object(os,'read',side_effect=changed):
   with self.assertRaisesRegex(RuntimeError,'changed'):root.read('big.compact')
 def test_caps_and_private_explicit_file(self):
  self.write('big.compact','a'*(sources.MAX_FILE+1));a=self.args();a.source_file=[self.root/'big.compact']
  with self.assertRaisesRegex(RuntimeError,'bounded'):self.build(a)
  a.source_file=[self.write('private-key.compact','anything')]
  with self.assertRaisesRegex(RuntimeError,'private'):self.build(a)
 def test_optional_and_invalid_roots(self):
  a=self.args();a.source_file=[];a.source_root=None;self.assertIsNone(self.build(a).manifest);a.source_root=self.root
  with self.assertRaises(RuntimeError):self.build(a)
 def test_package_links_are_only_public_registry_references(self):
  for url in ['https://www.npmjs.com/package/@midnight-ntwrk/did/v/1.0.0','https://github.com/midnightntwrk/midnight-did/pkgs/npm/did'] :self.assertEqual(sources.package_url(url),url)
  for url in ['https://npmjs.com.evil/package/a','https://u:password@npmjs.com/package/a','https://npmjs.com:443/package/a','https://npmjs.com/package/a?token=secret','javascript:alert(1)','https://github.com/owner/repo','https://npmjs.com/package/../admin']:
   with self.subTest(url=url):
    with self.assertRaises(RuntimeError):sources.package_url(url)
 def test_absolute_imports_never_resolve_to_same_shaped_relative_files(self):
  self.write('contract/src/lib/X.compact','module X {}');self.write('contract/src/did.compact','import "/lib/X"; include "/lib/X"; import "C:/lib/X";')
  p=self.build();self.assertEqual(len(p.files),1);self.assertEqual(len(p.edges),3);self.assertTrue(all(e['status']=='unresolved' and e['target'] is None for e in p.edges));self.assertFalse(p.manifest['resolution']['complete'])
 def test_scan_is_bounded_before_sorting(self):
  from types import SimpleNamespace
  class Scan:
   count=0;closed=False
   def __enter__(self):return self
   def __exit__(self,*args):self.closed=True
   def __iter__(self):
    for n in range(10000):self.count+=1;yield SimpleNamespace(name='item'+str(n),is_symlink=lambda:False,is_dir=lambda **kwargs:False,is_file=lambda **kwargs:True)
  scan=Scan()
  with mock.patch.object(os,'scandir',return_value=scan):
   with self.assertRaisesRegex(RuntimeError,'4096'):sources.Root(self.root,'sources/project').walk()
  self.assertEqual(scan.count,4097);self.assertTrue(scan.closed)

if __name__=='__main__':unittest.main()
