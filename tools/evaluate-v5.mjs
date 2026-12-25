// Unified Blind Benchmark Evaluator for v5 (120 blind cases + keyword trap rate + zero-keyword subset + 5 diagnostics + error analysis).
import fs from 'fs';
import { applyFullCorpus } from '../full-corpus.mjs';
import { RafiiEngine } from '../engine.mjs';
import { RafiiStudent } from '../student.mjs';
import { OfflineRetriever } from '../retrieval-v3.mjs';

const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const m = json('full-corpus/index.json');
const data = applyFullCorpus(m, m.files.map(f => json('full-corpus/' + f.path)));
const bin = fs.readFileSync('full-student-docs.bin');
const student = new RafiiStudent(json('full-student-encoder.json'), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
data.dim = student.D;
data.vec = student.docs;

let cards = null;
if (fs.existsSync('full-meaning-cards.json') && fs.existsSync('full-meaning-cards.bin')) {
  const cbin = fs.readFileSync('full-meaning-cards.bin');
  cards = { meta: json('full-meaning-cards.json'), bytes: cbin.buffer.slice(cbin.byteOffset, cbin.byteOffset + cbin.byteLength) };
}

let props = null;
if (fs.existsSync('full-propositions.json') && fs.existsSync('full-propositions.bin')) {
  const pbin = fs.readFileSync('full-propositions.bin');
  props = { meta: json('full-propositions.json'), bytes: pbin.buffer.slice(pbin.byteOffset, pbin.byteOffset + pbin.byteLength) };
}

const engine = new RafiiEngine(data, json('full-latent.json'));
let distilled = null;
if (fs.existsSync('full-distilled.json') && fs.existsSync('full-distilled.bin')) {
  const dbin = fs.readFileSync('full-distilled.bin');
  distilled = { meta: json('full-distilled.json'), bytes: dbin.buffer.slice(dbin.byteOffset, dbin.byteOffset + dbin.byteLength) };
}
const ret = new OfflineRetriever(engine, student, cards, props, distilled);
if (process.env.DIST_W) ret.distilledWeight = parseFloat(process.env.DIST_W);

const bench = json('tools/blind-benchmark-100.json');
const label = process.argv[2] || 'eval';
const outFile = process.argv[3] || null;

let hit1 = 0, hit5 = 0, hit10 = 0, mrrSum = 0;
let zkTotal = 0, zkHit1 = 0, zkHit5 = 0, zkMrr = 0;
let trapTotal = 0, trapInTop5 = 0, trapAboveGold = 0;
const byCat = {};
const details = [];
const latencies = [];

for (const c of bench.cases) {
  const t0 = performance.now();
  const r = ret.rank(c.query, { limit: 60, debug: true });
  latencies.push(performance.now() - t0);

  const ids = r.candidates.map(x => x.id);
  let bestRank = Infinity;
  for (const acc of c.accepted) {
    const idx = ids.indexOf(acc);
    if (idx >= 0 && idx + 1 < bestRank) bestRank = idx + 1;
  }
  const rr = bestRank < Infinity ? 1 / bestRank : 0;
  if (bestRank === 1) hit1++;
  if (bestRank <= 5) hit5++;
  if (bestRank <= 10) hit10++;
  mrrSum += rr;

  if (!byCat[c.category]) byCat[c.category] = { cases: 0, hit1: 0, hit5: 0, hit10: 0, mrrSum: 0 };
  byCat[c.category].cases++;
  if (bestRank === 1) byCat[c.category].hit1++;
  if (bestRank <= 5) byCat[c.category].hit5++;
  if (bestRank <= 10) byCat[c.category].hit10++;
  byCat[c.category].mrrSum += rr;

  if (c.zeroKeywordOverlap || c.category === 'zero_keyword_paraphrase') {
    zkTotal++;
    if (bestRank === 1) zkHit1++;
    if (bestRank <= 5) zkHit5++;
    zkMrr += rr;
  }

  let bestTrapRank = Infinity;
  if (c.traps && c.traps.length) {
    trapTotal++;
    for (const tid of c.traps) {
      const idx = ids.indexOf(tid);
      if (idx >= 0 && idx + 1 < bestTrapRank) bestTrapRank = idx + 1;
    }
    if (bestTrapRank <= 5) trapInTop5++;
    if (bestTrapRank < bestRank) trapAboveGold++;
  }

  const top1 = r.candidates[0];
  details.push({
    id: c.id,
    category: c.category,
    query: c.query,
    accepted: c.accepted,
    traps: c.traps || [],
    bestRank: bestRank < Infinity ? bestRank : null,
    bestTrapRank: bestTrapRank < Infinity ? bestTrapRank : null,
    rr: +rr.toFixed(4),
    top1Id: top1?.id ?? null,
    top1Score: top1 ? +top1.score.toFixed(4) : 0,
    top1Book: top1 ? data.chunks[top1.id].book : null,
    top1Text: top1 ? data.chunks[top1.id].text.slice(0, 120) : null,
    top1Breakdown: top1?.breakdown || null
  });
}

const catSummary = {};
for (const [k, v] of Object.entries(byCat)) {
  catSummary[k] = {
    cases: v.cases,
    hit1: v.hit1,
    hit5: v.hit5,
    hit10: v.hit10,
    mrr: +(v.mrrSum / v.cases).toFixed(4)
  };
}

// Inspect the 5 diagnostic queries (STRICTLY inspection only!)
const diagResults = [];
for (const d of bench.diagnostic5) {
  const r = ret.rank(d.query, { limit: 10, debug: true });
  diagResults.push({
    id: d.id,
    query: d.query,
    note: d.note,
    queryProposition: r.analysis?.proposition || null,
    top3: r.candidates.slice(0, 3).map(x => ({
      id: x.id,
      score: +x.score.toFixed(4),
      book: data.chunks[x.id].book,
      chapter: data.chunks[x.id].chapter,
      text: data.chunks[x.id].text.slice(0, 160),
      breakdown: x.breakdown || null
    }))
  });
}

// 10 weakest cases (lowest RR, prioritizing keyword traps / rank null)
const weakest10 = [...details]
  .sort((a, b) => a.rr - b.rr || (b.bestTrapRank ? 1 : 0) - (a.bestTrapRank ? 1 : 0) || a.id.localeCompare(b.id))
  .slice(0, 10);

const avgMs = +(latencies.reduce((s, x) => s + x, 0) / latencies.length).toFixed(1);
const report = {
  label,
  blind120: {
    cases: bench.cases.length,
    hit1,
    hit5,
    hit10,
    mrr: +(mrrSum / bench.cases.length).toFixed(4),
    avgLatencyMs: avgMs
  },
  zeroKeywordSubset: {
    cases: zkTotal,
    hit1: zkHit1,
    hit5: zkHit5,
    mrr: +(zkMrr / Math.max(1, zkTotal)).toFixed(4)
  },
  keywordTraps: {
    cases: trapTotal,
    trapInTop5,
    trapAboveGold,
    trapFailureRateTop5: +(trapInTop5 / Math.max(1, trapTotal)).toFixed(4),
    trapBeatsGoldRate: +(trapAboveGold / Math.max(1, trapTotal)).toFixed(4)
  },
  byCategory: catSummary,
  diagnostic5: diagResults,
  weakest10,
  details
};

if (outFile) fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

console.log(JSON.stringify({
  label: report.label,
  blind120: report.blind120,
  zeroKeywordSubset: report.zeroKeywordSubset,
  keywordTraps: report.keywordTraps,
  byCategory: report.byCategory
}, null, 2));
