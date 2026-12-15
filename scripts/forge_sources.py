"""Optional public source selection. Best-effort lexical imports, never a build proof."""
from __future__ import annotations
import hashlib,json,os,pathlib,re,stat,urllib.parse
MAX_FILE=2*1024*1024
MAX_TOTAL=16*1024*1024
MAX_FILES=128
MANIFEST='sources/source-manifest.json'
SKIP_DIRS={'node_modules','target','dist','build','managed','coverage','__pycache__'}
SECRET=re.compile(r'(?i)(?:^|[_.-])(?:secret|secrets|credentials|private[-_]?key|id_rsa|id_ed25519)(?:$|[_.-])|\.(?:pem|p12|pfx|key|keystore)$')
def sha(raw):return hashlib.sha256(raw).hexdigest()
def version(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def safe(path):return len(path)<=180 and len(path.split('/'))<=6 and all(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,79}',p) and p not in ('.','..') for p in path.split('/'))
def public_path(path):return all(not p.startswith('.') and not SECRET.search(p) for p in path.split('/'))
def package_url(value):
 if value is None:return None
 if not isinstance(value,str) or len(value)>512 or any(ord(c)<33 or ord(c)>126 for c in value) or '\\' in value or '?' in value or '#' in value:raise RuntimeError('invalid --package-url')
 u=urllib.parse.urlsplit(value)
 try:port=u.port
 except ValueError:raise RuntimeError('invalid --package-url') from None
 if u.scheme!='https' or u.username or u.password or port or u.query or u.fragment or u.netloc!=u.hostname:raise RuntimeError('--package-url must be a public HTTPS registry link without credentials, query or port')
 npm=u.hostname in ('www.npmjs.com','npmjs.com') and re.fullmatch(r'/package/(?:@[A-Za-z0-9_.-]+/)?[A-Za-z0-9_.-]+(?:/v/[A-Za-z0-9_.+-]+)?/?',u.path)
 github=u.hostname=='github.com' and re.fullmatch(r'/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pkgs/npm/[A-Za-z0-9_.%+-]+/?',u.path) and not re.search(r'%(?![0-9a-fA-F]{2})',u.path)
 if not(npm or github):raise RuntimeError('--package-url must link to npmjs.com/package/... or github.com/OWNER/REPO/pkgs/npm/...')
 return value
class Root:
 def __init__(self,path,label):
  path=path.absolute()
  if path.is_symlink() or not path.is_dir():raise RuntimeError('source root must be a nonsymlink directory')
  self.input=path;self.path=path.resolve();self.label=label;self.identity=os.stat(self.path)
 def open(self):
  fd=os.open(self.path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
  s=os.fstat(fd)
  if (s.st_dev,s.st_ino)!=(self.identity.st_dev,self.identity.st_ino):os.close(fd);raise RuntimeError('source root changed')
  return fd
 def read(self,relative):
  if not safe(self.label+'/'+relative) or not public_path(relative):raise RuntimeError('unsafe or private source path')
  fds=[self.open()]
  try:
   parts=relative.split('/')
   for part in parts[:-1]:fds.append(os.open(part,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fds[-1]))
   fd=os.open(parts[-1],os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=fds[-1]);fds.append(fd);before=os.fstat(fd)
   if not stat.S_ISREG(before.st_mode) or before.st_size>MAX_FILE:raise RuntimeError('source must be a bounded regular file (2 MiB maximum)')
   chunks=[];size=0
   while True:
    raw=os.read(fd,min(65536,MAX_FILE+1-size))
    if not raw:break
    size+=len(raw)
    if size>MAX_FILE:raise RuntimeError('source exceeds 2 MiB')
    chunks.append(raw)
   after=os.fstat(fd);named=os.stat(parts[-1],dir_fd=fds[-2],follow_symlinks=False)
   if version(before)!=version(after) or version(after)!=version(named) or size!=after.st_size:raise RuntimeError('source file changed during read')
   return b''.join(chunks)
  except OSError as e:raise RuntimeError('source path unavailable or contains a symlink: '+relative) from e
  finally:
   for fd in reversed(fds):os.close(fd)
 def walk(self):
  paths=[];omitted=[];visited=0;rootfd=self.open()
  def visit(fd,prefix):
   nonlocal visited
   bounded=[]
   with os.scandir(fd) as entries:
    for item in entries:
     visited+=1
     if visited>4096:raise RuntimeError('source directory scan exceeds 4096 entries; prepare a smaller public directory')
     bounded.append(item)
   for item in sorted(bounded,key=lambda i:i.name):
    rel=prefix+item.name
    if not public_path(rel) or item.name in SKIP_DIRS:omitted.append(rel);continue
    if item.is_symlink():raise RuntimeError('source directory contains symlink: '+rel)
    if not safe(self.label+'/'+rel):raise RuntimeError('source path exceeds canonical package limits: '+rel)
    if item.is_dir(follow_symlinks=False):
     child=os.open(item.name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
     try:visit(child,rel+'/')
     finally:os.close(child)
    elif item.is_file(follow_symlinks=False):
     paths.append(rel)
     if len(paths)>MAX_FILES:raise RuntimeError('source package exceeds 128 files')
    else:raise RuntimeError('source directory contains a nonregular entry')
  try:visit(rootfd,'')
  finally:os.close(rootfd)
  return paths,omitted
# Strings are decoded without evaluation. Unknown lexical syntax becomes an unresolved edge.
def tokens(raw):
 try:text=raw.decode('utf-8')
 except UnicodeError:raise RuntimeError('Compact source must be UTF-8') from None
 result=[];i=0
 while i<len(text):
  c=text[i]
  if c.isspace():i+=1;continue
  if text.startswith('//',i):j=text.find('\n',i+2);i=len(text) if j<0 else j+1;continue
  if text.startswith('/*',i):
   j=text.find('*/',i+2)
   if j<0:raise RuntimeError('unterminated Compact comment')
   i=j+2;continue
  if c in '\'"':
   quote=c;i+=1;out=''
   while i<len(text) and text[i]!=quote:
    if text[i]=='\\':
     i+=1
     if i>=len(text):raise RuntimeError('unterminated Compact string')
     if text[i] in ('\\','\'', '"'):out+=text[i];i+=1
     else:out+='\\'+text[i];i+=1
    else:out+=text[i];i+=1
   if i==len(text):raise RuntimeError('unterminated Compact string')
   i+=1;result.append(('string',out))
  elif c.isalpha() or c in '_$':
   j=i+1
   while j<len(text) and (text[j].isalnum() or text[j] in '_$'):j+=1
   result.append(('identifier',text[i:j]));i=j
  else:result.append(('punct',c));i+=1
  if len(result)>250000:raise RuntimeError('Compact token scan exceeds limits')
 return result

def imports(raw):
 ts=tokens(raw);visible=set();edges=[];i=0
 while i<len(ts):
  kind,value=ts[i]
  if kind=='identifier' and value=='module' and i+1<len(ts) and ts[i+1][0]=='identifier':visible.add(ts[i+1][1])
  if kind!='identifier' or value not in ('import','include'):i+=1;continue
  op=value;j=i+1
  if j<len(ts) and ts[j]==('punct','{'):
   while j<len(ts) and ts[j]!=('punct','}'):j+=1
   j+=1
   if j>=len(ts) or ts[j]!=('identifier','from'):edges.append((op,'<unsupported-selective-import>','unresolved'));i=j;continue
   j+=1
  if j>=len(ts) or ts[j][0] not in ('string','identifier'):edges.append((op,'<unsupported-import>','unresolved'));i=j;continue
  token,spec=ts[j]
  status='builtin' if token=='identifier' and spec=='CompactStandardLibrary' and op=='import' else 'unresolved' if token=='identifier' and spec in visible else 'resolve'
  # Local modules and include-spliced scope cannot be certified without the compiler.
  edges.append((op,spec,status));i=j+1
 return edges

def normalize(parts):
 out=[]
 for part in parts:
  if part in ('','.'):continue
  if part=='..':
   if not out:return None
   out.pop()
  else:out.append(part)
 return '/'.join(out)
class SourcePackage:
 def __init__(self,args,compiler):
  directory=getattr(args,'source_dir',None);entries=getattr(args,'source_file',None) or []
  if directory and entries:raise RuntimeError('choose --source-dir or repeated --source-file')
  if not directory and not entries:
   if getattr(args,'source_root',None) or getattr(args,'import_dir',None):raise RuntimeError('source roots require --source-dir or --source-file')
   self.manifest=None;return
  explicit=getattr(args,'source_root',None)
  if directory:base=explicit or directory
  else:
   parents={str(p.absolute().parent) for p in entries}
   if not explicit and len(parents)!=1:raise RuntimeError('provide explicit --source-root for entrypoints in different directories')
   base=explicit or pathlib.Path(next(iter(parents)))
  self.roots=[Root(pathlib.Path(base),'sources/project')]+[Root(pathlib.Path(p),'sources/imports/'+str(i)) for i,p in enumerate(getattr(args,'import_dir',None) or [])]
  if len(self.roots)>9:raise RuntimeError('at most eight explicit --import-dir roots')
  self.mapping={};self.data={};self.edges=[];omitted=[]
  def rel(path):
   try:return path.absolute().relative_to(self.roots[0].input).as_posix()
   except ValueError:raise RuntimeError('source input must stay inside --source-root') from None
  if directory:
   directory=pathlib.Path(directory);sub=rel(directory)
   # Explicit root may contain siblings, but only selected directory is enumerated.
   selected=Root(directory,'sources/project'+('' if sub=='.' else '/'+sub));names,omitted=selected.walk()
   chosen=[(0,(sub+'/' if sub!='.' else '')+name) for name in names]
   entrypoints=[p for p in chosen if p[1].endswith('.compact')]
  else:chosen=[(0,rel(pathlib.Path(p))) for p in entries];entrypoints=chosen[:]
  if not entrypoints or any(not p.endswith('.compact') for _,p in entrypoints):raise RuntimeError('provide at least one .compact source entrypoint')
  def add(index,name):
   root=self.roots[index];path=root.label+'/'+name
   if path in self.mapping:return path
   raw=root.read(name)
   if len(self.mapping)>=MAX_FILES or sum(map(len,self.data.values()))+len(raw)>MAX_TOTAL:raise RuntimeError('source package exceeds 128 files or 16 MiB')
   self.mapping[path]=(index,name);self.data[path]=raw
   if name.endswith('.compact'):
    for kind,spec,state in imports(raw):
     if len(spec)>512:raise RuntimeError('import specifier exceeds 512 characters')
     edge={'from':path,'kind':kind,'specifier':spec,'status':state,'target':None}
     if state=='resolve' and (spec.startswith('/') or spec.startswith('\\') or re.match(r'^[A-Za-z]:',spec)):edge['status']='unresolved'
     elif state=='resolve':
      candidates=[(index,normalize(name.split('/')[:-1]+spec.split('/')))]+[(n,normalize(spec.split('/'))) for n in range(len(self.roots))]
      edge['status']='unresolved'
      for n,candidate in candidates:
       if not candidate:continue
       if not candidate.endswith('.compact'):candidate+='.compact'
       if not safe(self.roots[n].label+'/'+candidate) or not public_path(candidate):continue
       try:self.roots[n].read(candidate)
       except RuntimeError:continue
       edge['target']=add(n,candidate);edge['status']='resolved';break
     if len(self.edges)>=1024:raise RuntimeError('source import scan exceeds 1024 edges')
     self.edges.append(edge)
   return path
  for pair in chosen:add(*pair)
  self.entries=sorted({self.roots[n].label+'/'+p for n,p in entrypoints})
  self.files=[{'path':p,'sha256':sha(b),'bytes':len(b)} for p,b in sorted(self.data.items())]
  self.manifest={'schema':'forge.sources/v1','roots':[r.label for r in self.roots],'entrypoints':self.entries,'files':self.files,'imports':sorted(self.edges,key=lambda e:(e['from'],e['kind'],e['specifier'],e['status'])),'resolution':{'algorithm':'compact-lexical-scan/v1','complete':not any(e['status']=='unresolved' for e in self.edges)},'compiler_version':compiler,'omitted':sorted(omitted)}
  self.raw=json.dumps(self.manifest,ensure_ascii=True,sort_keys=True,separators=(',',':')).encode()
  if len(self.raw)>128*1024:raise RuntimeError('source manifest exceeds 128 KiB')
 def read(self,path):
  if path==MANIFEST:return self.raw
  index,name=self.mapping[path];raw=self.roots[index].read(name)
  if raw!=self.data[path]:raise RuntimeError('source changed after inventory: '+path)
  return raw
