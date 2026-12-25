// Offline builder for full-propositions.bin + full-propositions.json (24 bytes/passage)
// plus gitignored human-readable tools/propositions-full.jsonl.
import fs from 'fs';
import crypto from 'crypto';
import { applyFullCorpus } from '../full-corpus.mjs';
import { analyze } from '../engine.mjs';
import { analyzeProposition, SPEECH_ACTS, PROP_FRAMES, RESPONSE_TYPES } from '../proposition-engine.mjs';

const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const m = json('full-corpus/index.json');
const data = applyFullCorpus(m, m.files.map(f => json('full-corpus/' + f.path)));
const N = data.chunks.length;
const REC = 24;
const buf = Buffer.alloc(N * REC);
const jsonl = [];

const actCounts = new Array(SPEECH_ACTS.length).fill(0);
let polemicCount = 0, framedCount = 0, negScopedCount = 0, causalCount = 0;

for (let i = 0; i < N; i++) {
  const c = data.chunks[i];
  const a = analyze(c.text);
  const p = analyzeProposition(c.text, { book: c.book, chapter: c.chapter, kind: c.kind, concepts: a.concepts });

  const o = i * REC;
  buf.writeUInt8(p.frameId, o + 0);
  buf.writeUInt8(p.subjectConcept, o + 1);
  buf.writeUInt8(p.objectConcept, o + 2);
  buf.writeUInt8(p.speechAct, o + 3);
  buf.writeUInt8(p.speechActMask, o + 4);
  buf.writeUInt8(p.stance, o + 5);
  buf.writeUInt8(p.negConcept, o + 6);
  buf.writeUInt8(p.relMask, o + 7);
  buf.writeUInt8(p.causeConcept, o + 8);
  buf.writeUInt8(p.effectConcept, o + 9);
  buf.writeUInt16LE(p.roles, o + 10);
  buf.writeUInt16LE(p.metaphorMask, o + 12);
  buf.writeUInt8(p.metaphorTarget, o + 14);
  buf.writeUInt8(p.offers, o + 15);
  buf.writeUInt8(p.completeness, o + 16);

  if (!c.excluded) {
    actCounts[p.speechAct]++;
    if (p.roles & (1 << 14)) polemicCount++;
    if (p.frameId !== 255) framedCount++;
    if (p.negConcept !== 255) negScopedCount++;
    if (p.causeConcept !== 255 && p.effectConcept !== 255) causalCount++;
  }

  jsonl.push(JSON.stringify({
    id: i,
    book: c.book,
    chapter: c.chapter,
    excluded: !!c.excluded,
    frame: p.frameId !== 255 ? PROP_FRAMES[p.frameId]?.name : null,
    speechAct: SPEECH_ACTS[p.speechAct],
    offers: RESPONSE_TYPES.filter((_, k) => p.offers & (1 << k)),
    completeness: +(p.completeness / 255).toFixed(3),
    polemic: !!(p.roles & (1 << 14))
  }));
}

const sha = crypto.createHash('sha256').update(buf).digest('hex');
const meta = {
  version: 1,
  documents: N,
  record_bytes: REC,
  full_corpus_sha256: crypto.createHash('sha256').update(fs.readFileSync('full-corpus/index.json')).digest('hex'),
  propositions_sha256: sha,
  speech_acts: SPEECH_ACTS,
  response_types: RESPONSE_TYPES
};

fs.writeFileSync('full-propositions.bin', buf);
fs.writeFileSync('full-propositions.json', JSON.stringify(meta, null, 2));
fs.writeFileSync('tools/propositions-full.jsonl', jsonl.join('\n') + '\n');

console.log(JSON.stringify({
  documents: N,
  bytes: buf.length,
  propositions_sha256: sha.slice(0, 16) + '...',
  framedActive: framedCount,
  polemicActive: polemicCount,
  negScopedActive: negScopedCount,
  directedCausalActive: causalCount,
  speechActs: Object.fromEntries(SPEECH_ACTS.map((name, idx) => [name, actCounts[idx]]))
}, null, 2));
