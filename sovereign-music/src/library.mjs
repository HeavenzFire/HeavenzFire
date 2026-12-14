import { readdir, stat, readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { extname, resolve, relative, join, sep } from 'node:path';
import { createRightsRecord } from './rights.mjs';

const AUDIO = new Set(['.mp3','.wav','.flac','.ogg','.oga','.m4a','.aac','.opus','.aiff','.aif','.wma']);
const inside = (root, path) => { const rel=relative(root,path); return rel === '' || (!rel.startsWith('..'+sep) && rel !== '..' && !rel.startsWith(sep)); };
async function digest(path) {
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
export async function scanLibrary(directory, { recursive=true, manifestPath } = {}) {
  const root=resolve(directory); const rootStat=await stat(root);
  if (!rootStat.isDirectory()) throw new TypeError('Library root must be a directory');
  const tracks=[];
  async function walk(dir) {
    for (const entry of await readdir(dir,{withFileTypes:true})) {
      const path=resolve(dir,entry.name);
      if (!inside(root,path)) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory() && recursive) await walk(path);
      else if (entry.isFile() && AUDIO.has(extname(entry.name).toLowerCase())) {
        const info=await stat(path);
        tracks.push({ id:await digest(path), path, filename:entry.name, bytes:info.size, modifiedAt:info.mtime.toISOString(), rights:createRightsRecord() });
      }
    }
  }
  await walk(root);
  tracks.sort((a,b)=>a.path.localeCompare(b.path));
  const manifest={ schema:'heavenzfire.music-library.v1', root, scannedAt:new Date().toISOString(), trackCount:tracks.length, tracks };
  if (manifestPath) {
    const target=resolve(manifestPath);
    await mkdir(resolve(target,'..'),{recursive:true});
    const temp=target+'.tmp';
    await writeFile(temp,JSON.stringify(manifest,null,2),{flag:'w',mode:0o600});
    await rename(temp,target);
  }
  return manifest;
}
export async function readManifest(path) {
  const data=JSON.parse(await readFile(path,'utf8'));
  if (data.schema !== 'heavenzfire.music-library.v1' || !Array.isArray(data.tracks)) throw new Error('Unsupported library manifest');
  return data;
}
