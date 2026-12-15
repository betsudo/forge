#!/usr/bin/env python3
"""Capture dedicated deployment secrets locally; never send them through chat."""
import argparse
import getpass
import json
import os
from pathlib import Path
import secrets
import stat

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--output', type=Path, default=Path.home()/'.config'/'forge-cloudflare'/'registry-secrets.json')
a=p.parse_args(); target=a.output.absolute(); parent=target.parent
parent.mkdir(mode=0o700,parents=True,exist_ok=True)
info=parent.lstat()
if not stat.S_ISDIR(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode & 0o077:
    raise SystemExit('Secret directory must be an owner-only nonsymlink directory (0700).')
if target.exists() or target.is_symlink(): raise SystemExit('Secret file exists; preserving it.')
client_id=input('GitHub OAuth client ID: ').strip()
client_secret=getpass.getpass('GitHub OAuth client secret (hidden): ').strip()
if not client_id or not client_secret: raise SystemExit('Both values are required.')
data=json.dumps({'GITHUB_CLIENT_ID':client_id,'GITHUB_CLIENT_SECRET':client_secret,'SERVER_SECRET':secrets.token_urlsafe(32)}).encode()
fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
with os.fdopen(fd,'wb') as f:
    f.write(data); f.flush(); os.fsync(f.fileno())
print('Saved protected deployment secrets to '+str(target))
