import fs from 'node:fs';
import {applyFullCorpus} from '../full-corpus.mjs';
import {RafiiEngine} from '../engine.mjs';
import {RafiiStudent} from '../student.mjs';
import {OfflineRetriever} from '../retrieval-v3.mjs';
const root=new URL('../',import.meta.url),read=p=>fs.readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
const m=json('full-corpus/index.json'),d=applyFullCorpus(m,m.files.map(f=>json('full-corpus/'+f.path))),bin=read('full-student-docs.bin'),s=new RafiiStudent(json('full-student-encoder.json'),bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength));d.dim=s.D;d.vec=s.docs;
const engine=new OfflineRetriever(new RafiiEngine(d,json('full-latent.json')),s);
const oldIds=new Set(Object.values(json('tools/full-id-map.json')).flat().map(x=>x[0]));
const groups=new Map();for(const c of d.chunks){if(c.excluded||oldIds.has(c.id)||c.text.length<120)continue;const key=c.book.startsWith('وحي القلم')?'وحي القلم':c.book;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(c)}
const records=[];for(const [book,arr] of groups){
 for(const k of [Math.floor(arr.length*.2),Math.floor(arr.length*.5),Math.floor(arr.length*.8)]){
  const c=arr[k];const words=c.text.split(/\s+/);const query=words.slice(Math.floor(words.length*.3),Math.floor(words.length*.3)+8).join(' ');
  const res=engine.rank(query,{limit:100});const ri=res.candidates.findIndex(x=>x.id===c.id);records.push({book,id:c.id,chapter:c.chapter,query,rank:ri<0?101:ri+1});
 }
}
const report={method:'Deterministic exact-word excerpts of novel source ranges without mapped prior-ID passage; not a test of paraphrases or general semantic comprehension.',queries:records.length,hit1:records.filter(x=>x.rank===1).length,hit5:records.filter(x=>x.rank<=5).length,records};
console.log(JSON.stringify({queries:report.queries,hit1:report.hit1,hit5:report.hit5}));fs.writeFileSync(new URL('tools/full-new-text-report.json',root),JSON.stringify(report,null,2));
