"""Complete compiler publication transport. No generation or compiler-manifest rewriting."""
from __future__ import annotations
import base64
import hashlib
import json
import os
import pathlib
import re
import subprocess
import tempfile
import urllib.parse
import urllib.request
import forge_sources

MAX_FILE=32*1024*1024
MAX_TOTAL=256*1024*1024
MAX_META=128*1024
SLUG=re.compile(r"[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?")
SEMVER=re.compile(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?")
FP=re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})")
def child_environment(credential_env=None):
 omitted={'FORGE_API_KEY',credential_env}
 return {name:value for name,value in os.environ.items() if name not in omitted}

def digest(raw):return hashlib.sha256(raw).hexdigest()
def exact(value,keys):return isinstance(value,dict) and set(value)==set(keys) and len(value)==len(keys)
def parse(raw):
 def pairs(items):
  value={}
  for k,v in items:
   if k in value:raise RuntimeError('duplicate JSON field')
   value[k]=v
  return value
 try:return json.loads(raw,object_pairs_hook=pairs)
 except (ValueError,UnicodeDecodeError) as error:raise RuntimeError('invalid compiler JSON') from error

def safe_path(value):return isinstance(value,str) and len(value)<=180 and len(value.split('/'))<=6 and all(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,79}',p) and p not in ('.','..') for p in value.split('/'))
def compiler_files(manifest):
 files={}
 def walk(node,prefix='',depth=0):
  if depth>6:raise RuntimeError('compiler manifest is too deep')
  for name,item in node.items():
   if name=='type':continue
   path=prefix+'/'+name if prefix else name
   if isinstance(item,dict) and item.get('type')=='directory':
    if not safe_path(path):raise RuntimeError('unsafe compiler path')
    walk(item,path,depth+1)
   elif isinstance(item,dict) and item.get('type')=='file':
    if set(item)!= {'type','hash','size'} or not safe_path(path) or not re.fullmatch('[0-9a-f]{64}',str(item['hash'])) or type(item['size']) is not int or not 0<=item['size']<=MAX_FILE:raise RuntimeError('invalid compiler file entry')
    files[path]={'path':path,'sha256':item['hash'],'bytes':item['size']}
   elif prefix or name not in {'manifest-version','compiler-version','compiler-commit','language-version','runtime-version'} or not isinstance(item,str):raise RuntimeError('unsupported compiler manifest')
 walk(manifest)
 return files

class PublicationFiles:
 def __init__(self,compiler,sources):self.compiler=compiler;self.sources=sources

def read_bundle_file(client,root,path):
 if isinstance(root,PublicationFiles):
  if path.startswith('sources/'):return root.sources.read(path)
  root=root.compiler
 if not safe_path(path):raise RuntimeError('unsafe compiler path')
 for parent in [root,*[root/p for p in pathlib.PurePosixPath(path).parents if str(p)!='.']]:
  if parent.is_symlink() or not parent.is_dir():raise RuntimeError('compiler directory must not contain symlink parents')
 return client._read_file(root/path,MAX_FILE,'compiler artifact')

def prepare(client,args,publisher):
 root=args.from_compiler.absolute()
 if root.is_symlink() or not root.is_dir():raise RuntimeError('--from-compiler must be a nonsymlink compiler-output directory')
 if not args.contract_name or not SLUG.fullmatch(args.contract_name):raise RuntimeError('provide a lowercase --contract-name slug')
 if not args.contract_version or not (args.contract_version=='snapshot' or SEMVER.fullmatch(args.contract_version)):raise RuntimeError('--contract-version must be SemVer or snapshot')
 if args.zkir_version not in ('3.0','3.1'):raise RuntimeError('provide --zkir-version 3.0 or 3.1')
 if not args.description or not args.description.strip() or len(args.description)>2000:raise RuntimeError('provide a human-readable --description (maximum 2000 characters)')
 if args.repository and not re.fullmatch(r'https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',args.repository):raise RuntimeError('--repository must be a GitHub repository HTTPS URL')
 if args.revision and (not args.repository or not re.fullmatch(r'(?:[0-9a-f]{40}|[0-9a-f]{64})',args.revision)):raise RuntimeError('--revision needs --repository and a full lowercase commit hash')
 manifest_raw=read_bundle_file(client,root,'compiler/contract-manifest.json');info_raw=read_bundle_file(client,root,'compiler/contract-info.json')
 if len(manifest_raw)>MAX_META or len(info_raw)>MAX_META:raise RuntimeError('compiler metadata too large')
 manifest=parse(manifest_raw);info=parse(info_raw)
 if manifest.get('manifest-version')!='1':raise RuntimeError('unsupported compiler manifest version')
 files=compiler_files(manifest)
 if 'compiler/contract-manifest.json' in files:raise RuntimeError('compiler manifest must not hash itself')
 files['compiler/contract-manifest.json']={'path':'compiler/contract-manifest.json','sha256':digest(manifest_raw),'bytes':len(manifest_raw)}
 if not 1<=len(files)<=256 or sum(f['bytes'] for f in files.values())>MAX_TOTAL:raise RuntimeError('compiler bundle exceeds hosting limits')
 for name,item in files.items():
  b=read_bundle_file(client,root,name)
  if digest(b)!=item['sha256'] or len(b)!=item['bytes']:raise RuntimeError('compiler output differs from original manifest: '+name)
  if name.endswith('.zkir'):
   version=parse(b).get('version')
   if not isinstance(version,dict) or set(version)!={'major','minor'} or type(version['major']) is not int or type(version['minor']) is not int or version!={'major':3,'minor':int(args.zkir_version[-1])}:raise RuntimeError('ZKIR source version differs from --zkir-version')
 if info.get('compiler-version')!=manifest.get('compiler-version') or info.get('runtime-version')!=manifest.get('runtime-version'):raise RuntimeError('compiler metadata versions disagree')
 fingerprint=args.signing_key
 if not fingerprint:
  found=subprocess.run(['git','config','user.signingkey'],capture_output=True,text=True,timeout=10,env=child_environment(getattr(args,'credential_env',None)))
  fingerprint=found.stdout.strip().lower() if found.returncode==0 else ''
 else:fingerprint=fingerprint.lower()
 if not FP.fullmatch(fingerprint):raise RuntimeError('provide the full primary GPG fingerprint with --signing-key, or configure git user.signingkey')
 value={'schema':'forge.publication/v1','publisher':publisher,'contract':{'name':args.contract_name,'version':args.contract_version},'zkir_version':args.zkir_version,'description':args.description,'source':{'repository':args.repository,'revision':args.revision} if args.repository else None,'compiler':{'version':manifest.get('compiler-version'),'runtime_version':manifest.get('runtime-version')},'integrity':{'manifest_path':'compiler/contract-manifest.json','manifest_sha256':digest(manifest_raw)},'files':[files[n] for n in sorted(files)],'signing_fingerprint':fingerprint}
 sources=forge_sources.SourcePackage(args,value['compiler']['version']);package=forge_sources.package_url(getattr(args,'package_url',None))
 if sources.manifest is not None or package is not None:
  value['schema']='forge.publication/v2';value['package_url']=package;value['source_package']=None
  if sources.manifest is not None:
   if client.TOKEN_RE.search(sources.raw.decode()) or any(client.TOKEN_RE.search(b.decode('utf-8',errors='ignore')) for b in sources.data.values()):raise RuntimeError('source package contains a Forge credential')
   value['source_package']={'manifest_path':forge_sources.MANIFEST,'manifest_sha256':digest(sources.raw)}
   value['files']+=sources.files+[{'path':forge_sources.MANIFEST,'sha256':digest(sources.raw),'bytes':len(sources.raw)}]
   value['files'].sort(key=lambda f:f['path']);root=PublicationFiles(root,sources)
  if len(value['files'])>256 or sum(f['bytes'] for f in value['files'])>MAX_TOTAL:raise RuntimeError('combined publication exceeds hosting limits')
 raw=json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(',',':')).encode()
 if len(raw)>MAX_META or client.TOKEN_RE.search(raw.decode()):raise RuntimeError('publication metadata exceeds limits or contains a credential')
 return root,value,raw,manifest_raw,info_raw

def validate_publisher(identity):
 if not exact(identity,{'github_id','github_login'}) or not re.fullmatch('[1-9][0-9]{0,19}',str(identity.get('github_id'))) or not re.fullmatch('[A-Za-z0-9][A-Za-z0-9-]{0,38}',str(identity.get('github_login'))):raise RuntimeError('server returned invalid publisher identity')
 return identity

def sign_metadata(client,raw,fingerprint,timeout,credential_env=None):
 if not isinstance(fingerprint,str) or not FP.fullmatch(fingerprint.lower()):raise RuntimeError('provide the full primary GPG fingerprint with --signing-key')
 with tempfile.TemporaryDirectory(prefix='forge-publication-sign-') as temporary:
  signature=pathlib.Path(temporary)/'publication.json.asc'
  signed=subprocess.run(['gpg','--batch','--yes','--armor','--detach-sign','--local-user',fingerprint.lower(),'--output',str(signature)],input=raw,capture_output=True,timeout=min(timeout,120),env=child_environment(credential_env))
  if signed.returncode!=0:raise RuntimeError('GPG signing failed; unlock the selected signing key locally and retry')
  return client._read_file(signature,16384,'publication signature').decode('ascii')

def submit(client,server,key,root,metadata,raw,signature,manifest_raw,info_raw,source_manifest_raw,timeout,identity,require_signature_match=False):
 publication_id=digest(raw)
 wire={'publication_b64':base64.b64encode(raw).decode(),'signature':signature,'compiler_manifest_b64':base64.b64encode(manifest_raw).decode(),'compiler_info_b64':base64.b64encode(info_raw).decode()}
 if source_manifest_raw is not None:wire['source_manifest_b64']=base64.b64encode(source_manifest_raw).decode()
 payload=json.dumps(wire,separators=(',',':')).encode()
 value=client.request(server,key,'/v1/contracts','POST',payload,{'Content-Type':'application/json','Content-Length':str(len(payload))},timeout)
 if value.get('id')!=publication_id or value.get('state') not in ('draft','published'):raise RuntimeError('server returned a different publication identity')
 existing_published=value['state']=='published'
 if not existing_published:
  for item in metadata['files']:
   data=read_bundle_file(client,root,item['path'])
   if len(data)!=item['bytes'] or digest(data)!=item['sha256']:raise RuntimeError('publication inventory changed before upload: '+item['path'])
   result=client.request(server,key,'/v1/contracts/'+publication_id+'/files/'+urllib.parse.quote(item['path'],safe='/'),'PUT',data,{'Content-Type':'application/octet-stream','Content-Length':str(len(data))},timeout)
   if result!={k:item[k] for k in ('path','sha256','bytes')}:raise RuntimeError('server acknowledged different artifact bytes')
  value=client.request(server,key,'/v1/contracts/'+publication_id+'/commit','POST',b'',{'Content-Type':'application/json','Content-Length':'0'},timeout)
 if existing_published and metadata['contract']['version']=='snapshot':
  value=client.request(server,key,'/v1/contracts/'+publication_id+'/commit','POST',b'',{'Content-Type':'application/json','Content-Length':'0'},timeout)
 base=f"/{identity['github_id']}/zkir-{metadata['zkir_version']}/{metadata['contract']['name']}/{metadata['contract']['version']}/"
 pinned_base=base+publication_id+'/' if metadata['contract']['version']=='snapshot' else base
 if value.get('id')!=publication_id or value.get('state')!='published' or value.get('base_url')!=server+base or value.get('pinned_base_url')!=server+pinned_base or value.get('expected_manifest_hash')!=metadata['integrity']['manifest_sha256']:raise RuntimeError('server returned inconsistent publication receipt')
 # Anonymous GETs deliberately send no credential and redirects remain disabled.
 checks=[('publication.json',raw,MAX_META),('compiler/contract-manifest.json',manifest_raw,MAX_META)]
 # An externally supplied signed packet requires exact signature preservation.
 # Ordinary CLI/signing replay can create another valid signature over the same raw metadata.
 if require_signature_match:checks.append(('publication.json.asc',signature.encode('ascii'),16384))
 for path,expected,cap in checks:
  req=urllib.request.Request(server+pinned_base+path,headers={'User-Agent':'zkforge-action/1'})
  with client.OPENER.open(req,timeout=min(timeout,30)) as response:
   client._check_headers(response);received=client._read_response(response,cap)
   if response.status!=200 or received!=expected:raise RuntimeError('public publication readback differs')
 return value

def publish(client,args,server,key):
 identity=validate_publisher(client.request(server,key,'/v1/account',timeout=args.timeout).get('publisher'))
 root,metadata,raw,manifest_raw,info_raw=prepare(client,args,identity)
 armor=sign_metadata(client,raw,metadata['signing_fingerprint'],args.timeout,getattr(args,'credential_env',None))
 source_raw=root.sources.raw if metadata.get('source_package') else None
 return submit(client,server,key,root,metadata,raw,armor,manifest_raw,info_raw,source_raw,args.timeout,identity)
