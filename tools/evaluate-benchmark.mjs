import fs from 'node:fs';
import {RafiiEngine} from '../engine.mjs';
import {RafiiStudent} from '../student.mjs';
import {OfflineRetriever} from '../retrieval-v3.mjs';
import {applyFullCorpus} from '../full-corpus.mjs';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const json = p => JSON.parse(read(p));

const m = json('full-corpus/index.json');
const data = applyFullCorpus(m, m.files.map(f => json('full-corpus/' + f.path)));
const bin = read('full-student-docs.bin');
const student = new RafiiStudent(json('full-student-encoder.json'), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
data.dim = student.D;
data.vec = student.docs;

let cards = null;
const cardsPath = new URL('full-meaning-cards.bin', root);
const cardsMetaPath = new URL('full-meaning-cards.json', root);
if (fs.existsSync(cardsPath) && fs.existsSync(cardsMetaPath)) {
  const cbin = read('full-meaning-cards.bin');
  cards = { meta: json('full-meaning-cards.json'), bytes: cbin.buffer.slice(cbin.byteOffset, cbin.byteOffset + cbin.byteLength) };
}

const eng = new RafiiEngine(data, json('full-latent.json'));
let distilled = null;
if (fs.existsSync(new URL('full-distilled.bin', root))) {
  const dbin = read('full-distilled.bin');
  distilled = { meta: json('full-distilled.json'), bytes: dbin.buffer.slice(dbin.byteOffset, dbin.byteOffset + dbin.byteLength) };
}
const ret = new OfflineRetriever(eng, student, cards, null, distilled);
if (process.env.DIST_W) ret.distilledWeight = parseFloat(process.env.DIST_W);
const oldMap = json('tools/full-id-map.json');

function evalSet(cases, mapOld = false) {
  const rows = [];
  for (const item of cases) {
    const ids = mapOld
      ? [...new Set(item.ids.flatMap(x => (oldMap[x] || []).filter(a => a[1] >= 0.38).map(a => a[0])))].filter(i => !data.chunks[i].excluded)
      : item.ids.filter(i => !data.chunks[i]?.excluded);
    if (!ids.length) continue;
    const r = ret.rank(item.query, { limit: 1000 });
    const bestRank = Math.min(...ids.map(id => {
      const idx = r.candidates.findIndex(x => x.id === id);
      return idx < 0 ? 1001 : idx + 1;
    }));
    const top1 = r.candidates[0]?.id ?? null;
    rows.push({
      id: item.id || null,
      category: item.category || 'legacy',
      query: item.query,
      targetIds: ids,
      rank: bestRank,
      rr: bestRank <= 1000 ? 1 / bestRank : 0,
      top1,
      top1Preview: top1 !== null ? data.chunks[top1].text.slice(0, 120) : ''
    });
  }
  const n = rows.length || 1;
  const stats = {
    cases: rows.length,
    hit1: rows.filter(x => x.rank <= 1).length,
    hit5: rows.filter(x => x.rank <= 5).length,
    hit10: rows.filter(x => x.rank <= 10).length,
    mrr: +(rows.reduce((s, x) => s + x.rr, 0) / n).toFixed(4)
  };
  return { stats, rows };
}

const lit = evalSet(json('tools/literary-cases.json'), true);
const val = evalSet(json('tools/literary-validation.json'), true);
const chal = evalSet(json('tools/literary-challenge.json'), true);
const legacy34Rows = [...lit.rows, ...val.rows, ...chal.rows];
const legacy34 = {
  cases: legacy34Rows.length,
  hit1: legacy34Rows.filter(x => x.rank <= 1).length,
  hit5: legacy34Rows.filter(x => x.rank <= 5).length,
  hit10: legacy34Rows.filter(x => x.rank <= 10).length,
  mrr: +(legacy34Rows.reduce((s, x) => s + x.rr, 0) / legacy34Rows.length).toFixed(4)
};

const hard = evalSet(json('tools/independent-hard-benchmark.json'), false);
const byCat = {};
for (const row of hard.rows) {
  if (!byCat[row.category]) byCat[row.category] = { cases: 0, hit1: 0, hit5: 0, hit10: 0, rrSum: 0 };
  const c = byCat[row.category];
  c.cases++;
  if (row.rank <= 1) c.hit1++;
  if (row.rank <= 5) c.hit5++;
  if (row.rank <= 10) c.hit10++;
  c.rrSum += row.rr;
}
for (const k of Object.keys(byCat)) {
  byCat[k].mrr = +(byCat[k].rrSum / byCat[k].cases).toFixed(4);
  delete byCat[k].rrSum;
}

const out = {
  label: process.argv[2] || 'eval',
  legacy34,
  legacyBreakdown: { literary16: lit.stats, validation8: val.stats, challenge10: chal.stats },
  independentHard36: hard.stats,
  independentByCategory: byCat,
  hardRows: hard.rows,
  legacyRows: legacy34Rows
};

console.log(JSON.stringify({
  label: out.label,
  legacy34: out.legacy34,
  legacyBreakdown: out.legacyBreakdown,
  independentHard36: out.independentHard36,
  independentByCategory: out.independentByCategory
}, null, 2));

if (process.argv[3]) {
  fs.writeFileSync(new URL(process.argv[3], root), JSON.stringify(out, null, 2));
}
