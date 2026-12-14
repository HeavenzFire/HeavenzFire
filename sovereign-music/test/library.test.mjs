import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanLibrary, readManifest } from '../src/library.mjs';
test('indexes supported audio only and persists a readable manifest',async()=>{const root=await mkdtemp(join(tmpdir(),'hf-music-'));try{await mkdir(join(root,'album'));await writeFile(join(root,'album','track.wav'),'RIFFfake');await writeFile(join(root,'notes.txt'),'ignore');const manifestPath=join(root,'index','library.json');const m=await scanLibrary(root,{manifestPath});assert.equal(m.trackCount,1);assert.equal((await readManifest(manifestPath)).tracks[0].filename,'track.wav');}finally{await rm(root,{recursive:true,force:true});}});
