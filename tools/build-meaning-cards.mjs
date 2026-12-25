// Builds compact binary Meaning Cards (full-meaning-cards.bin + full-meaning-cards.json)
// and rich Arabic Meaning Cards archive (tools/meaning-cards-full.jsonl) for all 8,594 passages.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { applyFullCorpus } from '../full-corpus.mjs';
import {
  normalize, safeTokens, safeVariants,
  RAFII_CONCEPTS, ANTONYM_PAIRS, CAUSAL_EDGES, GRADATION_CHAINS,
  METAPHOR_MOTIFS, SITUATIONS,
  detectMetaphors, detectRelations, detectAntonymMask, detectCausalMask,
  detectGradationMask, detectSituations
} from '../rafii-network.mjs';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root), 'utf8');
const json = p => JSON.parse(read(p));

const manifest = json('full-corpus/index.json');
const data = applyFullCorpus(manifest, manifest.files.map(f => json('full-corpus/' + f.path)));
const N = data.chunks.length;

// Build concept lookup map
const conceptByTerm = new Map();
for (const c of RAFII_CONCEPTS) {
  for (const t of c.terms) {
    if (!conceptByTerm.has(t)) conceptByTerm.set(t, []);
    conceptByTerm.get(t).push(c.i);
  }
}

const GENERAL_CONCEPTS = new Set([
  'الناس والمجتمع', 'الزمن والدهر', 'الكلام والبلاغة', 'المعنى والغاية', 'الشدة والمرض', 'الحياة والبقاء'
]);

// Pass 1: document frequency of each concept
const df = new Int32Array(RAFII_CONCEPTS.length);
const chunkTermConcepts = new Array(N);
for (let i = 0; i < N; i++) {
  const ch = data.chunks[i];
  const ws = safeTokens(ch.text);
  const chapWs = safeTokens(ch.chapter || '');
  const counts = new Float32Array(RAFII_CONCEPTS.length);
  for (const w of ws) {
    const seen = new Set();
    for (const v of safeVariants(w)) {
      for (const ci of conceptByTerm.get(v) || []) {
        if (!seen.has(ci)) {
          counts[ci] += (v === w ? 1.0 : 0.72);
          seen.add(ci);
        }
      }
    }
  }
  // Light contextual framing from chapter title (never overwhelms passage itself)
  for (const w of chapWs) {
    const seen = new Set();
    for (const v of safeVariants(w)) {
      for (const ci of conceptByTerm.get(v) || []) {
        if (!seen.has(ci)) {
          counts[ci] += 0.45;
          seen.add(ci);
        }
      }
    }
  }
  chunkTermConcepts[i] = counts;
  for (let ci = 0; ci < RAFII_CONCEPTS.length; ci++) {
    if (counts[ci] >= 0.7) df[ci]++;
  }
}

const idf = Float32Array.from(df, d => Math.log(1 + (N - d + 0.5) / (d + 0.5)));

// Pass 2: build 24-byte binary meaning card + rich Arabic JSONL record
const RECORD_BYTES = 24;
const buf = Buffer.alloc(N * RECORD_BYTES);
const jsonlLines = [];

const RELATION_NAMES = ['تدرج', 'تضاد ومفارقة', 'سببية', 'شرط أو ندم', 'نفي واستثناء', 'استعارة وتشبيه'];

let activeCount = 0;
let withMetaphor = 0;
let withAntonym = 0;
let withCausal = 0;
let withSituation = 0;

for (let i = 0; i < N; i++) {
  const ch = data.chunks[i];
  const off = i * RECORD_BYTES;
  if (ch.excluded) {
    buf.fill(255, off, off + 4);
    continue;
  }
  activeCount++;
  const normText = normalize(ch.text);
  const normChap = normalize(ch.chapter || '');
  const counts = chunkTermConcepts[i];

  // Weighted concept scores
  const scored = [];
  let conceptMask = 0n;
  for (let ci = 0; ci < RAFII_CONCEPTS.length; ci++) {
    if (counts[ci] <= 0) continue;
    const genW = GENERAL_CONCEPTS.has(RAFII_CONCEPTS[ci].name) ? 0.62 : 1.0;
    const score = Math.log1p(counts[ci]) * idf[ci] * genW;
    scored.push([ci, score]);
    if (counts[ci] >= 0.7) conceptMask |= (1n << BigInt(ci));
  }
  scored.sort((a, b) => b[1] - a[1] || a[0] - b[0]);

  const top4 = scored.slice(0, 4);
  const maxS = top4[0]?.[1] || 1;
  for (let k = 0; k < 4; k++) {
    if (top4[k]) {
      buf.writeUInt8(top4[k][0], off + k);
      buf.writeUInt8(Math.max(1, Math.min(255, Math.round((top4[k][1] / maxS) * 255))), off + 4 + k);
    } else {
      buf.writeUInt8(255, off + k);
      buf.writeUInt8(0, off + 4 + k);
    }
  }

  const metaphorMask = detectMetaphors(normText) | (detectMetaphors(normChap) & 0xffff);
  const situationMask = detectSituations(conceptMask, normText, ch.book);
  const relationMask = detectRelations(normText);
  const antonymMask = detectAntonymMask(conceptMask);
  const causalMask = detectCausalMask(conceptMask);
  const gradationMask = detectGradationMask(conceptMask);

  if (metaphorMask) withMetaphor++;
  if (antonymMask) withAntonym++;
  if (causalMask) withCausal++;
  if (situationMask) withSituation++;

  // Literary / aphoristic quality prior (0..255)
  let q = 0.72;
  const len = ch.text.length;
  if (len >= 110 && len <= 750) q += 0.12;
  else if (len < 60) q -= 0.28;
  else if (len > 1400) q -= 0.06;
  if (top4.length >= 2) q += 0.06;
  if (metaphorMask) q += 0.05;
  if (antonymMask || causalMask) q += 0.05;
  // Penalize bare dialogue stubs or OCR-damaged passages
  if (/^(?:قال|قالت|قلت)\s*:\s*(?:نعم|لا|بلي)\s*[.؟!]?$/.test(normText.trim())) q = 0.15;
  const controls = (ch.text.match(/[\u202a-\u202e\u2066-\u2069]/g) || []).length;
  if (controls >= 4) q -= 0.12;
  const qualityByte = Math.max(10, Math.min(255, Math.round(Math.max(0.05, Math.min(1, q)) * 255)));

  buf.writeUInt16LE(metaphorMask, off + 8);
  buf.writeUInt16LE(situationMask, off + 10);
  buf.writeUInt8(relationMask, off + 12);
  buf.writeUInt8(qualityByte, off + 13);
  buf.writeUInt16LE(gradationMask, off + 14);
  buf.writeUInt32LE(antonymMask >>> 0, off + 16);
  buf.writeUInt32LE(causalMask >>> 0, off + 20);

  // Build rich Arabic Meaning Card for offline training & audit
  const coreIdeas = top4.map(([ci]) => RAFII_CONCEPTS[ci].name);
  const metaphors = METAPHOR_MOTIFS.filter((_, k) => metaphorMask & (1 << k)).map(x => x[0]);
  const situations = SITUATIONS.filter((_, k) => situationMask & (1 << k));
  const relations = RELATION_NAMES.filter((_, k) => relationMask & (1 << k));
  const antonyms = ANTONYM_PAIRS.filter((_, k) => antonymMask & (1 << k))
    .map(([a, b]) => `${RAFII_CONCEPTS[a].name} ↔ ${RAFII_CONCEPTS[b].name}`);
  const causals = CAUSAL_EDGES.filter((_, k) => causalMask & (1 << k))
    .map(([a, b]) => `${RAFII_CONCEPTS[a].name} → ${RAFII_CONCEPTS[b].name}`);
  const gradations = GRADATION_CHAINS.filter((_, k) => gradationMask & (1 << k))
    .map(chain => chain.map(ci => RAFII_CONCEPTS[ci].name).join(' ↗ '));

  const responseFit = situations.length
    ? `يصلح رداً في سياق: ${situations.slice(0, 2).join('، ')}${coreIdeas.length ? ` حول ${coreIdeas.slice(0, 3).join(' و')}` : ''}.`
    : (coreIdeas.length ? `يصلح رداً وتأملاً حول ${coreIdeas.slice(0, 3).join(' و')}.` : 'مقطع أدبي عام من نصوص الرافعي.');

  jsonlLines.push(JSON.stringify({
    id: ch.id,
    book: ch.book,
    chapter: ch.chapter,
    core_ideas: coreIdeas,
    metaphors,
    situations,
    relations,
    antonyms,
    causals,
    gradations,
    response_fit: responseFit,
    quality: +(qualityByte / 255).toFixed(3)
  }));
}

const cardsSha = crypto.createHash('sha256').update(buf).digest('hex');
const meta = {
  version: 1,
  name: 'Rafii Meaning Cards Binary Index',
  documents: N,
  active_documents: activeCount,
  record_bytes: RECORD_BYTES,
  concepts: RAFII_CONCEPTS.length,
  metaphors: METAPHOR_MOTIFS.length,
  situations: SITUATIONS.length,
  antonym_pairs: ANTONYM_PAIRS.length,
  causal_edges: CAUSAL_EDGES.length,
  gradation_chains: GRADATION_CHAINS.length,
  full_corpus_sha256: data.manifestSha,
  cards_sha256: cardsSha
};

fs.writeFileSync(new URL('full-meaning-cards.bin', root), buf);
fs.writeFileSync(new URL('full-meaning-cards.json', root), JSON.stringify(meta, null, 2));
fs.writeFileSync(new URL('tools/meaning-cards-full.jsonl', root), jsonlLines.join('\n') + '\n');

console.log(JSON.stringify({
  documents: N,
  activeCount,
  binaryBytes: buf.length,
  withMetaphor,
  withAntonym,
  withCausal,
  withSituation,
  cardsSha
}, null, 2));
