r"""Serialized sender for the existing HeavenzFire Blender bridge.
Usage: python blender_job_client.py path\to\job.py [--timeout 30]
All cooperating Muse/GPT clients must use this sender and shared mutex.
"""
from __future__ import annotations
import argparse, socket, sys
from pathlib import Path
from blender_scene_lock import scene_lock

p=argparse.ArgumentParser(); p.add_argument('script',type=Path); p.add_argument('--host',default='127.0.0.1'); p.add_argument('--port',type=int,default=9876); p.add_argument('--timeout',type=float,default=30.0)
a=p.parse_args(); code=a.script.read_text(encoding='utf-8')
with scene_lock():
    with socket.create_connection((a.host,a.port),timeout=a.timeout) as s:
        s.settimeout(a.timeout); s.sendall(code.encode('utf-8')); s.shutdown(socket.SHUT_WR)
        chunks=[]
        while True:
            part=s.recv(65536)
            if not part: break
            chunks.append(part)
    result=b''.join(chunks).decode('utf-8',errors='replace')
    print(result,end='' if result.endswith('\n') or not result else '\n')