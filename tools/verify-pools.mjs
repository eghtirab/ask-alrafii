import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyFullCorpus} from '../full-corpus.mjs';
const json=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const m=json('full-corpus/index.json'),{chunks}=applyFullCorpus(m,m.files.map(f=>json('full-corpus/'+f.path)));
const cases=json('tools/blind-benchmark-100.json').cases;
for(const [old,nu] of [['fresh-633','fresh-634'],['v633','v634'],['transfer-after','transfer-634'],['v632','v633'],['actual-v632','v633'],['transfer-before','transfer-after']]){
 const a=json('tools/'+old+'.json'),b=json('tools/'+nu+'.json');
 assert.equal(a.report.length,b.report.length);
 const won=[],lost=[];
 for(const [i,r] of b.report.entries()){
  assert.equal(r.i,i);assert.equal(r.count,r.pool.length);
  assert(r.count<=50 && r.count>0);assert.equal(new Set(r.pool).size,r.count);
  assert(r.pool.every(id=>!chunks[id].excluded));
  if(nu==='v633'||nu==='v634')assert.equal(r.hit,r.pool.some(id=>cases[i].accepted.includes(id)));
  if(r.hit&&!a.report[i].hit)won.push(i);
  if(!r.hit&&a.report[i].hit)lost.push(i)
 }
 assert(b.summary.hit50>a.summary.hit50 && b.summary.hit5>=a.summary.hit5 && b.summary.hit1>=a.summary.hit1);
 console.log(old,nu,{won,lost});
}
