"""Offline encrypted identity/memory/ledger portability; no network access."""
import argparse, hashlib, json, os, secrets, shutil, tempfile, zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAGIC=b"HFQ12\x01"; SALT=16; NONCE=12; LIMIT=512*1024*1024
CATEGORIES=("identity","memory","ledger")

def derive(password, salt):
    if not isinstance(password,str) or len(password)<12: raise ValueError("Passphrase must contain at least 12 characters")
    return Scrypt(salt=salt,length=32,n=1<<14,r=8,p=1).derive(password.encode())

def digest(data): return hashlib.sha256(data).hexdigest()

def safe_path(name):
    p=PurePosixPath(name)
    if p.is_absolute() or not p.parts or any(x in ("",".","..") for x in p.parts) or "\\" in name or "\x00" in name or p.parts[0] not in CATEGORIES:
        raise ValueError("Unsafe or out-of-scope archive path")
    return p

def collect(source):
    source=Path(source); entries=[]; payload=[]
    if not source.is_dir(): raise ValueError("Source directory required")
    for category in CATEGORIES:
        root=source/category
        if not root.is_dir() or root.is_symlink(): raise ValueError("Missing or unsafe category: "+category)
        for f in sorted(root.rglob("*")):
            if f.is_symlink(): raise ValueError("Symlinks are not permitted")
            if f.is_file():
                name=f.relative_to(source).as_posix(); safe_path(name); data=f.read_bytes()
                entries.append({"path":name,"size":len(data),"sha256":digest(data)}); payload.append((name,data))
    manifest={"format":"heavenzfire.identity-portability","version":1,"created_utc":datetime.now(timezone.utc).isoformat(),"categories":list(CATEGORIES),"entries":entries}
    import io
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json",json.dumps(manifest,sort_keys=True,separators=(",",":")))
        for name,data in payload: z.writestr(name,data)
    return out.getvalue(),manifest

def export_pack(source, output, password):
    raw,manifest=collect(source); salt=secrets.token_bytes(SALT); nonce=secrets.token_bytes(NONCE)
    encrypted=AESGCM(derive(password,salt)).encrypt(nonce,raw,MAGIC+salt)
    data=MAGIC+salt+nonce+encrypted; output=Path(output); output.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(dir=output.parent,prefix=output.name+".",suffix=".tmp")
    try:
        with os.fdopen(fd,"wb") as f: f.write(data); f.flush(); os.fsync(f.fileno())
        os.replace(tmp,output)
    except Exception:
        try: os.unlink(tmp)
        except FileNotFoundError: pass
        raise
    return {"files":len(manifest["entries"]),"encrypted_bytes":len(data),"sha256":digest(data)}

def decrypt(pack,password):
    data=Path(pack).read_bytes(); minimum=len(MAGIC)+SALT+NONCE+16
    if len(data)<minimum or not data.startswith(MAGIC): raise ValueError("Invalid Q12 pack")
    off=len(MAGIC); salt=data[off:off+SALT]; nonce=data[off+SALT:off+SALT+NONCE]
    return AESGCM(derive(password,salt)).decrypt(nonce,data[off+SALT+NONCE:],MAGIC+salt)

def inspect_archive(raw):
    import io
    if len(raw)>LIMIT: raise ValueError("Archive size limit exceeded")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        if len(names)!=len(set(names)) or "manifest.json" not in names: raise ValueError("Missing manifest or duplicate paths")
        m=json.loads(z.read("manifest.json"))
        if m.get("format")!="heavenzfire.identity-portability" or m.get("version")!=1 or m.get("categories")!=list(CATEGORIES): raise ValueError("Unsupported manifest")
        entries=m.get("entries",[])
        if len({e["path"] for e in entries})!=len(entries): raise ValueError("Duplicate manifest entries")
        expected={e["path"]:e for e in entries}
        if set(names)!=(set(expected)|{"manifest.json"}): raise ValueError("Archive/manifest mismatch")
        for name,e in expected.items():
            safe_path(name); data=z.read(name)
            if len(data)!=e.get("size") or digest(data)!=e.get("sha256"): raise ValueError("Integrity failure: "+name)
        return expected

def verify_pack(pack,password):
    raw=decrypt(pack,password); entries=inspect_archive(raw)
    return {"valid":True,"files":len(entries),"encrypted_bytes":Path(pack).stat().st_size}

def import_pack(pack,destination,password):
    import io
    dest=Path(destination)
    if dest.exists(): raise FileExistsError("Destination must not exist; import never overwrites")
    raw=decrypt(pack,password); entries=inspect_archive(raw); dest.parent.mkdir(parents=True,exist_ok=True)
    stage=Path(tempfile.mkdtemp(prefix=".q12-stage-",dir=dest.parent))
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            for name in entries:
                target=stage.joinpath(*safe_path(name).parts); target.parent.mkdir(parents=True,exist_ok=True); target.write_bytes(z.read(name))
        for category in CATEGORIES: (stage/category).mkdir(exist_ok=True)
        os.replace(stage,dest)
    except Exception: shutil.rmtree(stage,ignore_errors=True); raise
    return {"imported":True,"files":len(entries),"destination":str(dest)}

def verify_ledger(records):
    previous="0"*64
    for i,r in enumerate(records,1):
        body={k:r[k] for k in ("sequence","previous_hash","event")}
        expected=digest(json.dumps(body,sort_keys=True,separators=(",",":")).encode())
        if r.get("sequence")!=i or r.get("previous_hash")!=previous or r.get("hash")!=expected: raise ValueError("Ledger chain invalid at record "+str(i))
        previous=expected
    return True

def append_ledger(path,event):
    path=Path(path); records=[json.loads(x) for x in path.read_text().splitlines() if x.strip()] if path.exists() else []
    verify_ledger(records); body={"sequence":len(records)+1,"previous_hash":records[-1]["hash"] if records else "0"*64,"event":event}
    record={**body,"hash":digest(json.dumps(body,sort_keys=True,separators=(",",":")).encode())}
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open("a",encoding="utf-8") as f: f.write(json.dumps(record,sort_keys=True,separators=(",",":"))+"\n")
    return record

def main():
    p=argparse.ArgumentParser(); sub=p.add_subparsers(dest="cmd",required=True)
    for cmd in ("export","verify","import"):
        q=sub.add_parser(cmd); q.add_argument("--pack",required=True); q.add_argument("--passphrase-file",required=True)
        if cmd=="export": q.add_argument("--source",required=True)
        if cmd=="import": q.add_argument("--destination",required=True)
    a=p.parse_args(); password=Path(a.passphrase_file).read_text(encoding="utf-8").rstrip("\r\n")
    if a.cmd=="export": result=export_pack(a.source,a.pack,password)
    elif a.cmd=="verify": result=verify_pack(a.pack,password)
    else: result=import_pack(a.pack,a.destination,password)
    print(json.dumps(result,sort_keys=True))
if __name__=="__main__": main()
