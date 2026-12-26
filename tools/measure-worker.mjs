// Replay the exact module Worker and selectPool contract offline. No service requests.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {selectPool} from '../pool.mjs';
globalThis.self=globalThis;
const requests=new Set();
globalThis.fetch=async path=>{
 assert(/^\.\/[\w./-]+$/.test(path)&&!path.includes('..'));
 requests.add(path);return new Response(fs.readFileSync(path))
};
let result;
globalThis.postMessage=message=>{result=message};
await import('../worker.mjs');
await self.onmessage({data:{kind:'init',id:0}});
assert.equal(result.kind,'ready');assert(result.student&&result.propositions&&result.phrases);
assert(result.bridge);
const version=fs.existsSync('facets-index.mjs')?'635':'634';
const initial=requests.size;
const cases=JSON.parse(fs.readFileSync('tools/blind-benchmark-100.json')).cases;
const extra=file=>fs.readFileSync(file,'utf8').trim().split('\n').map(line=>{const [ids,query]=line.split('|');return {accepted:ids.split(',').map(Number),query}});
const suites=[['sample-'+version,extra('tools/sample-36.txt')]];
if(version==='635')suites.push(['fresh-635',extra('tools/fresh-14.txt')],['v635',cases],['transfer-635',extra('tools/transfer-22.txt')]);
for(const [name,set] of suites){
 const report=[],times=[];
 for(const [i,c] of set.entries()){
  const t=performance.now();
  await self.onmessage({data:{kind:'rank',id:i+1,query:c.query}});
  assert.equal(result.kind,'results');
  const pool=selectPool(result.candidates,50).map(x=>x.id);
  times.push(performance.now()-t);
  const rank=result.candidates.findIndex(x=>c.accepted.includes(x.id))+1;
  assert.equal(new Set(pool).size,pool.length);
  assert(pool.length<=50&&pool.length>0);
  assert(result.candidates.every(x=>!x.chunk.excluded));
  report.push({i,rank,count:pool.length,hit:pool.some(x=>c.accepted.includes(x)),pool});
  if(i%25===0)console.log(name,i)
 }
 times.sort((a,b)=>a-b);
 const summary={hit1:report.filter(x=>x.rank===1).length,hit5:report.filter(x=>x.rank&&x.rank<=5).length,hit50:report.filter(x=>x.hit).length,hit150:report.filter(x=>x.rank).length,medianMs:Math.round(times[Math.floor(times.length*.5)]),p95Ms:Math.round(times[Math.ceil(times.length*.95)-1])};
 assert.equal(requests.size,initial);
 console.log(summary);fs.writeFileSync('tools/'+name+'.json',JSON.stringify({summary,report},null,1))
}
