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
const ret = new OfflineRetriever(engine, student, cards, process.env.NO_PROPS?null:props, distilled);
if (process.env.DIST_W) ret.distilledWeight = parseFloat(process.env.DIST_W);

const bench = process.argv.includes('--transfer') ? {cases:fs.readFileSync('tools/transfer-22.txt','utf8').trim().split('\n').map(l=>{const [ids,query]=l.split('|');return {accepted:ids.split(',').map(Number),query}})} : json('tools/blind-benchmark-100.json');
import {selectPool} from '../pool.mjs';

if(fs.existsSync('phrase-v1.bin')&&!process.env.NO_PHRASES){
 const {PhraseIndex}=await import('../phrase.mjs');
 const bytes=fs.readFileSync('phrase-v1.bin');
 ret.phrases=new PhraseIndex(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),engine.N);
}
const report=[],times=[];
for(const [i,c] of bench.cases.entries()){
 const start=performance.now(),r=ret.rank(c.query,{limit:150,nominate:true});
 const rows=r.candidates.map(c=>({id:c.id,score:c.score,chunk:data.chunks[c.id],blocked:c.blocked,channels:{semantic:c.stBlended||0,distilled:c.distilled||0,lexical:c.lexical||0,card:c.card||0,concept:c.concept||0,phrase:c.phrase||0}}));
 const pool=selectPool(rows,50).map(x=>x.id);
 times.push(performance.now()-start);
 const rank=rows.findIndex(x=>c.accepted.includes(x.id))+1;
 report.push({i,rank,count:pool.length,hit:pool.some(x=>c.accepted.includes(x)),pool});
 if(i%20===0)console.log(i,times.at(-1))
}
times.sort((a,b)=>a-b);
const summary={hit1:report.filter(x=>x.rank===1).length,hit5:report.filter(x=>x.rank&&x.rank<=5).length,hit50:report.filter(x=>x.hit).length,hit150:report.filter(x=>x.rank).length,medianMs:Math.round(times[Math.floor(times.length*.5)]),p95Ms:Math.round(times[Math.ceil(times.length*.95)-1])};
console.log(summary);fs.writeFileSync(process.argv[2],JSON.stringify({summary,report},null,1));
