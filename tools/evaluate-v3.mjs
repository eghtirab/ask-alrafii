import fs from 'node:fs';
import assert from 'node:assert/strict';
import {RafiiEngine} from '../engine.mjs';
import {RafiiEngine as BaselineV2} from './baseline-v2.mjs';
import {RafiiStudent} from '../student.mjs';
import {OfflineRetriever} from '../retrieval-v3.mjs';
import {applyCorrections} from '../corpus.mjs';
const root=new URL('../',import.meta.url),read=p=>fs.readFileSync(new URL(p,root));
const source=read('library-source.html').toString(),d=JSON.parse(source.split('<script>const DATA=')[1].split(';</script>')[0]);
const baseline=new BaselineV2(structuredClone(d),JSON.parse(read('tools/baseline-latent.json')));
const manifest=JSON.parse(read('corrections/index.json'));applyCorrections(d,manifest,manifest.files.map(f=>JSON.parse(read('corrections/'+f.path))));
const engine=new RafiiEngine(d,JSON.parse(read('latent.json'))),bin=read('student-docs.bin');
const model=new RafiiStudent(JSON.parse(read('student-encoder.json')),bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength));

const v3=new OfflineRetriever(engine,model),caseFile=process.argv[2]||'tools/literary-cases.json',cases=JSON.parse(read(caseFile));
assert.equal(model.N,14399);assert.equal(model.D,64);
const rows=[];for(const t of cases){
 const base=baseline.rank(t.query,{limit:1000}),res=v3.rank(t.query,{limit:1000});
 const ranks=arr=>Math.min(...t.ids.map(i=>{let n=arr.findIndex(x=>x.id===i);return n===-1?1001:n+1}));
 const b=ranks(base.candidates),n=ranks(res.candidates),r=v3.select(res);
 assert.ok(r.every(c=>d.chunks[c.id]));assert.equal(new Set(r.map(x=>x.id)).size,r.length);
 console.log(`${b} → ${n} | ${t.query}\n ${r.slice(0,2).map(c=>'['+c.id+'] '+d.chunks[c.id].text.slice(0,170)).join('\n ')}`);
 rows.push({query:t.query,ids:t.ids,v2:b,v3:n,first:res.candidates[0]?.id??null,selected:r.map(x=>x.id),diagnostics:res.diagnostics})
}
const stat=key=>Object.fromEntries([1,5,10,20].map(k=>['hit@'+k,rows.filter(r=>r[key]<=k).length]).concat([['mrr@10',rows.reduce((s,r)=>s+(r[key]<=10?1/r[key]:0),0)/rows.length]]));
const report={cases:rows.length,method:'Exploratory hand-curated reference passages; relevant alternatives may exist; not an independent test or general literary accuracy estimate.',v2:stat('v2'),v3:stat('v3'),rows};
console.log(JSON.stringify({v2:report.v2,v3:report.v3},null,2));
fs.writeFileSync(new URL(caseFile.includes('validation')?'tools/validation-report.json':caseFile.includes('challenge')?'tools/challenge-report.json':'tools/literary-report.json',root),JSON.stringify(report,null,2));
assert.equal(v3.select(v3.rank('%%%')).length,0);
