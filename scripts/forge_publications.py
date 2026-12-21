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
import contextlib
import io
import shlex
import stat
import sys
import urllib.parse
import urllib.request
import forge_sources

MAX_FILE=512*1024*1024
MAX_TOTAL=32*1024*1024*1024
MAX_FILES=1024
MAX_COMPILER_JSON=2*1024*1024
PART_SIZE=8*1024*1024
DIRECT_LIMIT=16*1024*1024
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
    if type(item.get('size')) is int and item['size']>MAX_FILE:raise RuntimeError(f"compiler artifact {path} declares {item['size']:,} bytes; per-file limit is {MAX_FILE:,} bytes")
    if set(item)!= {'type','hash','size'} or not safe_path(path) or not re.fullmatch('[0-9a-f]{64}',str(item['hash'])) or type(item['size']) is not int or not 0<=item['size']<=MAX_FILE:raise RuntimeError('invalid compiler file entry')
    files[path]={'path':path,'sha256':item['hash'],'bytes':item['size']}
   elif prefix or name not in {'manifest-version','compiler-version','compiler-commit','language-version','runtime-version'} or not isinstance(item,str):raise RuntimeError('unsupported compiler manifest')
 walk(manifest)
 return files

class PublicationFiles:
 def __init__(self,compiler,sources):self.compiler=compiler;self.sources=sources

def compiler_root(path):
 root=pathlib.Path(path).absolute()
 if root.is_symlink():raise RuntimeError('--from-compiler must not be a symlink: '+str(root))
 if not root.exists():raise RuntimeError('--from-compiler directory does not exist: '+str(root))
 if not root.is_dir():raise RuntimeError('--from-compiler must be a directory: '+str(root))
 if not (root/'compiler').is_dir():
  candidates=[];truncated=False
  with os.scandir(root) as entries:
   for index,entry in enumerate(entries):
    if index>=64:truncated=True;break
    if not entry.is_dir(follow_symlinks=False):continue
    child=root/entry.name;directory=child/'compiler'
    if not directory.is_symlink() and directory.is_dir() and all((directory/name).is_file() and not (directory/name).is_symlink() for name in ['contract-manifest.json','contract-info.json']):candidates.append(child)
  hint=' '.join('--from-compiler '+shlex.quote(str(p)) for p in sorted(candidates)[:5])
  raise RuntimeError('compiler/ directory is missing under '+str(root)+('. Choose the contract output directory: '+hint if hint else '; expected compiler/contract-manifest.json and compiler/contract-info.json')+(' (child scan limited to64 entries)' if truncated else ''))
 return root

def bundle_path(root,path):
 if not safe_path(path):raise RuntimeError('unsafe compiler path')
 for parent in [root,*[root/p for p in pathlib.PurePosixPath(path).parents if str(p)!='.']]:
  if parent.is_symlink():raise RuntimeError('compiler directory must not contain symlink parents: '+str(parent))
  if not parent.exists():raise RuntimeError('compiler directory is missing: '+str(parent))
  if not parent.is_dir():raise RuntimeError('compiler path is not a directory: '+str(parent))
 result=root/path
 if result.is_symlink():raise RuntimeError('compiler artifact must not be a symlink: '+path)
 if not result.exists():raise RuntimeError('compiler artifact is missing: '+path)
 if not result.is_file():raise RuntimeError('compiler artifact must be a regular file: '+path)
 return result

@contextlib.contextmanager
def open_bundle_file(client,root,path):
 if isinstance(root,PublicationFiles):
  if path.startswith('sources/'):
   with io.BytesIO(root.sources.read(path)) as stream:yield stream
   return
  root=root.compiler
 file=bundle_path(root,path);before=file.lstat()
 if not stat.S_ISREG(before.st_mode) or before.st_size>MAX_FILE:raise RuntimeError('compiler artifact must be a regular file no larger than512MiB: '+path)
 fd=os.open(file,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
 try:
  opened=os.fstat(fd)
  if client._file_version(before)!=client._file_version(opened):raise RuntimeError('compiler artifact changed while opening: '+path)
  with os.fdopen(fd,'rb',closefd=False) as stream:
   yield stream
   if client._file_version(os.fstat(fd))!=client._file_version(opened) or client._file_version(file.lstat())!=client._file_version(opened):raise RuntimeError('compiler artifact changed while reading: '+path)
 finally:os.close(fd)

def read_bundle_file(client,root,path,limit=None):
 if isinstance(root,PublicationFiles):
  if path.startswith('sources/'):return root.sources.read(path)
  root=root.compiler
 file=bundle_path(root,path);cap=limit if limit is not None else MAX_COMPILER_JSON if path.startswith('compiler/') or path.endswith('.zkir') else DIRECT_LIMIT
 size=file.lstat().st_size
 if size>cap:raise RuntimeError(f'{path} is {size:,} bytes; limit is {cap:,} bytes')
 return client._read_file(file,cap,'compiler artifact '+path)

def verify_bundle_file(client,root,path,expected):
 observed=hashlib.sha256();size=0
 with open_bundle_file(client,root,path) as stream:
  while True:
   block=stream.read(PART_SIZE)
   if not block:break
   size+=len(block)
   if size>expected['bytes']:raise RuntimeError('compiler output differs from original manifest: '+path)
   observed.update(block)
 if size!=expected['bytes'] or observed.hexdigest()!=expected['sha256']:
  hint='';footer=b'//# sourceMappingURL=index.js.map\n';restored=observed.copy();restored.update(footer)
  if path=='contract/index.js' and size+len(footer)==expected['bytes'] and restored.hexdigest()==expected['sha256']:hint='; the exact 34-byte source-map footer is missing; restore or rebuild the generated output (Forge does not rewrite it)'
  raise RuntimeError(f"compiler output differs from original manifest: {path}; expected {expected['bytes']:,} bytes SHA256 {expected['sha256']}, found {size:,} bytes SHA256 {observed.hexdigest()}"+hint)
 return read_bundle_file(client,root,path) if path.endswith('.zkir') or path.startswith('sources/') else None

def prepare(client,args,publisher):
 root=compiler_root(args.from_compiler)
 if not args.contract_name or not SLUG.fullmatch(args.contract_name):raise RuntimeError('provide a lowercase --contract-name slug')
 if not args.contract_version or not (args.contract_version=='snapshot' or SEMVER.fullmatch(args.contract_version)):raise RuntimeError('--contract-version must be SemVer or snapshot')
 if args.zkir_version not in ('3.0','3.1'):raise RuntimeError('provide --zkir-version 3.0 or 3.1')
 if not args.description or not args.description.strip() or len(args.description)>2000:raise RuntimeError('provide a human-readable --description (maximum 2000 characters)')
 if args.repository and not re.fullmatch(r'https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',args.repository):raise RuntimeError('--repository must be a GitHub repository HTTPS URL')
 if args.revision and (not args.repository or not re.fullmatch(r'(?:[0-9a-f]{40}|[0-9a-f]{64})',args.revision)):raise RuntimeError('--revision needs --repository and a full lowercase commit hash')
 manifest_raw=read_bundle_file(client,root,'compiler/contract-manifest.json');info_raw=read_bundle_file(client,root,'compiler/contract-info.json')
 manifest=parse(manifest_raw);info=parse(info_raw)
 if manifest.get('manifest-version')!='1':raise RuntimeError('unsupported compiler manifest version')
 files=compiler_files(manifest)
 if 'compiler/contract-manifest.json' in files:raise RuntimeError('compiler manifest must not hash itself')
 files['compiler/contract-manifest.json']={'path':'compiler/contract-manifest.json','sha256':digest(manifest_raw),'bytes':len(manifest_raw)}
 if not 1<=len(files)<=MAX_FILES or sum(f['bytes'] for f in files.values())>MAX_TOTAL:raise RuntimeError('compiler bundle exceeds1024files or32GiB hosting limits')
 for name,item in files.items():
  b=verify_bundle_file(client,root,name,item)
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
  if len(value['files'])>MAX_FILES or sum(f['bytes'] for f in value['files'])>MAX_TOTAL:raise RuntimeError('combined publication exceeds hosting limits')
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

def upload_multipart(client,server,key,root,item,publication_id,timeout):
 base='/v1/contracts/'+publication_id+'/uploads'
 state=client.request(server,key,base,'POST',json.dumps({'path':item['path']}).encode(),{'Content-Type':'application/json'},timeout)
 if not exact(state,{'schema','id','path','sha256','bytes','part_size','state','parts'}) or type(state.get('schema')) is not int or state['schema']!=1 or not re.fullmatch('[0-9a-f]{32}',str(state.get('id',''))) or type(state.get('bytes')) is not int or any(state.get(k)!=item[k] for k in ('path','sha256','bytes')) or type(state.get('part_size')) is not int or state['part_size']!=PART_SIZE:raise RuntimeError('invalid multipart upload identity')
 if state['state'] not in ('open','completing','ready'):
  client.emit({'status':'upload_needs_reconciliation','publication_id':publication_id,'upload_id':state['id'],'state':state['state']},stream=sys.stderr)
  raise RuntimeError('upload is not ready; inspect the owned upload or use abort-upload with these IDs before explicitly restarting')
 if state['state']=='ready':return {k:item[k] for k in ('path','sha256','bytes')}
 identifier=state['id'];parts=state.get('parts')
 if not isinstance(parts,list) or len(parts)>64:raise RuntimeError('invalid multipart part inventory')
 known={}
 for part in parts:
  if not exact(part,{'number','sha256','bytes','etag'}) or type(part['number']) is not int or not 1<=part['number']<=(item['bytes']+PART_SIZE-1)//PART_SIZE or part['number'] in known or not re.fullmatch('[0-9a-f]{64}',str(part['sha256'])) or type(part['bytes']) is not int or part['bytes']!=min(PART_SIZE,item['bytes']-(part['number']-1)*PART_SIZE) or not isinstance(part['etag'],str) or not re.fullmatch('[\x21-\x7e]{1,512}',part['etag']):raise RuntimeError('invalid multipart part receipt')
  known[part['number']]=part
 client.emit({'status':'uploading','path':item['path'],'bytes':item['bytes'],'publication_id':publication_id,'upload_id':identifier},stream=sys.stderr)
 if state['state']=='open':
  full=hashlib.sha256();size=0;number=0
  with open_bundle_file(client,root,item['path']) as stream:
   while size<item['bytes']:
    block=stream.read(min(PART_SIZE,item['bytes']-size))
    if not block:raise RuntimeError('compiler artifact truncated during upload: '+item['path'])
    size+=len(block);number+=1;full.update(block);sha=digest(block)
    previous=known.get(number)
    if previous:
     if previous['sha256']!=sha or previous['bytes']!=len(block):raise RuntimeError('file differs from the staged multipart upload; abort that owned upload explicitly before retrying')
     continue
    response=client.request(server,key,base+'/'+identifier+'/parts/'+str(number),'PUT',block,{'Content-Type':'application/octet-stream','Content-Length':str(len(block)),'X-Forge-SHA256':sha},timeout)
    if not exact(response,{'number','sha256','bytes','etag'}) or type(response['number']) is not int or response['number']!=number or response['sha256']!=sha or type(response['bytes']) is not int or response['bytes']!=len(block) or not isinstance(response['etag'],str) or not re.fullmatch('[\x21-\x7e]{1,512}',response['etag']):raise RuntimeError('server acknowledged different multipart bytes')
   if stream.read(1) or full.hexdigest()!=item['sha256']:raise RuntimeError('compiler artifact changed during upload: '+item['path'])
 return client.request(server,key,base+'/'+identifier+'/complete','POST',b'',{'Content-Length':'0'},timeout)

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
   if item['bytes']>DIRECT_LIMIT:
    result=upload_multipart(client,server,key,root,item,publication_id,timeout)
   else:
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
 checks=[('publication.json',raw,MAX_META),('compiler/contract-manifest.json',manifest_raw,MAX_COMPILER_JSON)]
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
