// Build compact hashed TF-IDF index over LLM-distilled propositions+paraphrases.
// Output: full-distilled.bin (idf header + fixed top-K sparse doc vectors)
//         full-distilled.json (meta + checksums)
// Runtime: DistilledIndex in retrieval-v3.mjs. Zero external APIs.
import fs from 'fs';
import crypto from 'crypto';
import { studentTokens, fnv1a } from '../student.mjs';

const H = 16384, TOPK = 48, N = 8594;
const rows = fs.readFileSync('tools/llm-distilled-propositions.jsonl', 'utf8')
  .trim().split('\n').map(l => JSON.parse(l));

function features(text, weight, map) {
  const toks = studentTokens(text);
  let prev = null;
  for (const w of toks) {
    const i = fnv1a('w:' + w) & (H - 1);
    map.set(i, (map.get(i) || 0) + weight);
    if (prev) {
      const j = fnv1a('b:' + prev + ' ' + w) & (H - 1);
      map.set(j, (map.get(j) || 0) + weight * 0.6);
    }
    prev = w;
  }
  return map;
}

const docs = new Array(N).fill(null);
const df = new Float64Array(H);
for (const r of rows) {
  const map = new Map();
  features(r.proposition, 2.0, map);
  for (const p of r.paraphrases) features(p, 1.0, map);
  docs[r.id] = map;
  for (const i of map.keys()) df[i]++;
}
const D = rows.length;
const idf = new Float64Array(H);
let maxIdf = 0;
for (let i = 0; i < H; i++) {
  idf[i] = Math.log(1 + (D - df[i] + 0.5) / (df[i] + 0.5)) + 0.1;
  if (idf[i] > maxIdf) maxIdf = idf[i];
}

const bin = Buffer.alloc(H + N * TOPK * 3, 0);
for (let i = 0; i < H; i++) bin[i] = Math.round(255 * idf[i] / maxIdf);
for (let d = 0; d < N; d++) {
  const off = H + d * TOPK * 3;
  for (let k = 0; k < TOPK; k++) bin.writeUInt16LE(0xffff, off + k * 3);
  const map = docs[d];
  if (!map) continue;
  const weighted = [...map.entries()].map(([i, tf]) => [i, (1 + Math.log(tf)) * idf[i]]);
  weighted.sort((a, b) => b[1] - a[1]);
  const top = weighted.slice(0, TOPK);
  const norm = Math.sqrt(top.reduce((s, [, w]) => s + w * w, 0)) || 1;
  top.forEach(([i, w], k) => {
    bin.writeUInt16LE(i, off + k * 3);
    bin[off + k * 3 + 2] = Math.max(1, Math.round(255 * w / norm));
  });
}
fs.writeFileSync('full-distilled.bin', bin);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const meta = {
  version: 1,
  documents: N,
  features: H,
  topk: TOPK,
  rows: D,
  distilled_sha256: sha(bin),
  full_corpus_sha256: sha(fs.readFileSync('full-corpus/index.json')),
  method: 'Hashed TF-IDF over offline LLM-distilled proposition + 4 paraphrases per span; cosine at runtime, zero API.'
};
fs.writeFileSync('full-distilled.json', JSON.stringify(meta, null, 2) + '\n');
console.log('distilled index:', D, 'rows,', bin.length, 'bytes');
