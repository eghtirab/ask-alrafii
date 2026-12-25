// Pool recall@50 on blind benchmark: old (blended top-50 of top-70)
// vs multi-source union selectPool. Gold in pool = hosted model can pick it.
import fs from 'fs';
import { applyFullCorpus } from '../full-corpus.mjs';
import { RafiiEngine } from '../engine.mjs';
import { RafiiStudent } from '../student.mjs';
import { OfflineRetriever } from '../retrieval-v3.mjs';
import { selectPool } from '../pool.mjs';
const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const m = json('full-corpus/index.json');
const data = applyFullCorpus(m, m.files.map(f => json('full-corpus/' + f.path)));
const bin = fs.readFileSync('full-student-docs.bin');
const student = new RafiiStudent(json('full-student-encoder.json'), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
data.dim = student.D; data.vec = student.docs;
const load = (j, b) => fs.existsSync(j) && fs.existsSync(b) ? { meta: json(j), bytes: (() => { const x = fs.readFileSync(b); return x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength); })() } : null;
const ret = new OfflineRetriever(new RafiiEngine(data, json('full-latent.json')), student,
  load('full-meaning-cards.json', 'full-meaning-cards.bin'),
  load('full-propositions.json', 'full-propositions.bin'),
  load('full-distilled.json', 'full-distilled.bin'));
const bench = json('tools/blind-benchmark-100.json');
let oldHit = 0, newHit = 0, oldSize = 0, newSize = 0;
for (const c of bench.cases) {
  const r = ret.rank(c.query, { limit: 150 });
  const cands = r.candidates.map(x => ({ id: x.id, score: x.score, chunk: data.chunks[x.id],
    channels: { semantic: x.stBlended || 0, distilled: x.distilled || 0, lexical: x.lexical || 0, card: x.card || 0, concept: x.concept || 0 } }));
  // actual old app logic: top5 + MMR from top70 with score>=45% top
  const oldPool = (() => { const top=cands[0]?.score||1, picked=[], idx=new Set();
    const wordsOf=t=>new Set(String(t||'').replace(/[ً-ْ]/g,'').split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>2));
    const cw=cands.map(x=>wordsOf(x.chunk.text));
    const ov=(a,b)=>{let n=0;for(const w of a)if(b.has(w))n++;return n/Math.max(1,Math.min(a.size,b.size))};
    for(let i=0;i<Math.min(5,cands.length);i++){picked.push(cands[i]);idx.add(i)}
    while(picked.length<Math.min(50,cands.length)){let best=-1,bv=-Infinity;
      for(let i=0;i<Math.min(70,cands.length);i++){if(idx.has(i)||(cands[i].score||0)<0.45*top)continue;let pen=0;
        for(const j of idx){const o=cands[j],c=cands[i];
          if(o.chunk.chapter===c.chunk.chapter&&o.chunk.book===c.chunk.book)pen+=0.08;
          else if(o.chunk.book===c.chunk.book)pen+=0.025;
          pen+=0.18*ov(cw[i],cw[j]);}
        const v=(cands[i].score/top)-pen/Math.max(1,picked.length);
        if(v>bv){bv=v;best=i}}
      if(best<0)break;picked.push(cands[best]);idx.add(best)}
    return picked; })();
  const newPool = selectPool(cands, 50);
  oldSize += oldPool.length; newSize += newPool.length;
  if (c.accepted.some(id => oldPool.some(p => p.id === id))) oldHit++;
  if (c.accepted.some(id => newPool.some(p => p.id === id))) newHit++;
}
console.log(JSON.stringify({ cases: bench.cases.length, oldRecall50: oldHit, newRecall50: newHit, avgOldSize: +(oldSize / bench.cases.length).toFixed(1), avgNewSize: +(newSize / bench.cases.length).toFixed(1) }));
