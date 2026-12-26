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

// Validate both versions against the original labels, including the new stratified draw.
for(const [prefix,file] of [['v',null],['transfer-','transfer-22'],['fresh-','fresh-14'],['sample-','sample-36']]){
 const labels=file?fs.readFileSync('tools/'+file+'.txt','utf8').trim().split('\n').map(line=>line.split('|')[0].split(',').map(Number)):cases.map(c=>c.accepted);
 const [before,after]=[634,635].map(v=>{
  const {report,summary}=json('tools/'+prefix+v+'.json');
  assert.equal(report.length,labels.length);
  for(const [i,r] of report.entries()){
   assert.equal(r.i,i);assert(r.count>0&&r.count<=50);assert.equal(r.pool.length,r.count);
   assert.equal(new Set(r.pool).size,r.count);
   assert(r.pool.every(id=>chunks[id]&&!chunks[id].excluded));
   assert.equal(r.hit,r.pool.some(id=>labels[i].includes(id)));
  }
  assert.equal(summary.hit50,report.filter(x=>x.hit).length);
  for(const n of [1,5,150])assert.equal(summary['hit'+n],report.filter(x=>x.rank>0&&x.rank<=n).length);
  return report;
 });
 const changed=after.filter((r,i)=>r.hit!==before[i].hit);
 console.log(prefix,'gained',changed.filter(r=>r.hit).map(r=>r.i),'lost',changed.filter(r=>!r.hit).map(r=>r.i));
 assert(after.filter(r=>r.hit).length>=before.filter(r=>r.hit).length);
}
