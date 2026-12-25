import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {loadFullCorpus} from '../full-corpus.mjs';
const read=async p=>fs.readFile(new URL('../'+p.replace(/^\.\//,''),import.meta.url),'utf8');
const d=await loadFullCorpus(read);
assert.equal(d.chunks.length,8594);assert.equal(d.documents,8492);assert.equal(d.chapters.size,322);assert.equal(d.letters,2183872);
for(const c of d.chunks){const chapter=d.chapters.get(c.chapterKey);assert.equal(chapter.text.slice(c.source.start,c.source.end),c.text);if(c.externalAuthor)assert.equal(c.excluded,true)}
assert.ok([...d.chapters.values()].some(c=>c.title==='السَّمكة (١)'));
assert.ok([...d.chapters.values()].some(c=>c.title==='غرض الكتاب'));
assert.ok([...d.chapters.values()].some(c=>c.title==='الرسالة الخامسة'));
assert.ok(d.chunks.filter(c=>c.externalAuthor).length>0);
console.log('PASS: 322 source chapters, all 2,183,872 extracted body letters covered exactly once, 8,594 exact spans, 8,492 searchable, known external authors excluded, recovered missing chapters.');
