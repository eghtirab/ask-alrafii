import fs from 'node:fs';
import assert from 'node:assert/strict';
import {RafiiEngine} from '../engine.mjs';
import {RafiiStudent} from '../student.mjs';
import {OfflineRetriever} from '../retrieval-v3.mjs';
import {applyFullCorpus} from '../full-corpus.mjs';
import {applyCorrections} from '../corpus.mjs';
const root=new URL('../',import.meta.url),read=p=>fs.readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
function student(metaPath,docPath){const bin=read(docPath);return new RafiiStudent(json(metaPath),bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength))}
const m=json('full-corpus/index.json'),data=applyFullCorpus(m,m.files.map(f=>json('full-corpus/'+f.path))),oldMap=json('tools/full-id-map.json');
const s=student('full-student-encoder.json','full-student-docs.bin'),f=student('full-student-encoder-frozen.json','full-student-docs-frozen.bin');
const anchoredStudent=student('full-student-encoder.json','full-student-docs.bin'),anchorBin=read('full-anchors.bin');anchoredStudent.attachAnchors(json('full-anchors.json'),anchorBin.buffer.slice(anchorBin.byteOffset,anchorBin.byteOffset+anchorBin.byteLength));
data.vec=s.docs;const eng=new RafiiEngine(data,json('full-latent.json')),adapt=new OfflineRetriever(eng,s),frozen=new OfflineRetriever(eng,f),anchored=new OfflineRetriever(eng,anchoredStudent);
const cf=process.argv[2]||'tools/literary-cases.json',cases=json(cf);
const oldSrc=read('library-source.html').toString(),old=JSON.parse(oldSrc.split('<script>const DATA=')[1].split(';</script>')[0]),oldManifest=json('corrections/index.json');applyCorrections(old,oldManifest,oldManifest.files.map(f=>json('corrections/'+f.path)));
const oldStud=student('student-encoder.json','student-docs.bin'),oldR=new OfflineRetriever(new RafiiEngine(old,json('latent.json')),oldStud);
const results=[];for(const item of cases){
 const ids=[...new Set(item.ids.flatMap(x=>(oldMap[x]||[]).filter(a=>a[1]>=.38).map(a=>a[0])))].filter(i=>!data.chunks[i].excluded);
 if(!ids.length){console.log('UNMAPPED',item.ids);continue}
 const a=adapt.rank(item.query,{limit:1000}),b=frozen.rank(item.query,{limit:1000}),o=oldR.rank(item.query,{limit:1000}),h=anchored.rank(item.query,{limit:1000});
 const rank=(r,ids)=>Math.min(...ids.map(id=>{const i=r.candidates.findIndex(x=>x.id===id);return i<0?1001:i+1}));
 const ar=rank(a,ids),fr=rank(b,ids),or=rank(o,item.ids),hr=rank(h,ids);console.log(or,'=>',fr,'/',ar,'/ anchors',hr,item.query);
 results.push({query:item.query,oldIds:item.ids,newIds:ids,old:or,frozen:fr,adapted:ar,anchored:hr,first:a.candidates[0]?.id,selected:adapt.select(a).map(x=>x.id)});
}
const stats=k=>({hit1:results.filter(x=>x[k]<=1).length,hit5:results.filter(x=>x[k]<=5).length,hit10:results.filter(x=>x[k]<=10).length});
const report={cases:results.length,method:'Exploratory prior reference queries. New targets are source-overlap mapped ranges, not identical passage IDs; not independent literary relevance judgment.',old:stats('old'),frozen:stats('frozen'),adapted:stats('adapted'),anchored:stats('anchored'),results};
console.log(JSON.stringify({cases:report.cases,old:report.old,frozen:report.frozen,adapted:report.adapted,anchored:report.anchored}));
fs.writeFileSync(new URL('tools/full-'+(cf.includes('challenge')?'challenge':cf.includes('validation')?'validation':'literary')+'-report.json',root),JSON.stringify(report,null,2));
assert.equal(adapt.select(adapt.rank('%%%')).length,0);
