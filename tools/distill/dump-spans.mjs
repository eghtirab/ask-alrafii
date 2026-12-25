import fs from 'fs'; import {applyFullCorpus} from '../../full-corpus.mjs';
const m=JSON.parse(fs.readFileSync('full-corpus/index.json','utf8'));
const d=applyFullCorpus(m,m.files.map(f=>JSON.parse(fs.readFileSync('full-corpus/'+f.path,'utf8'))));
console.log(JSON.stringify(d.chunks[0]).slice(0,700));
const out=d.chunks.map((c,i)=>JSON.stringify({id:c.id??i,book:c.book,chapter:c.chapter,searchable:!c.excluded,text:c.text})).join('\n');
fs.writeFileSync('tools/distill/spans.jsonl',out+'\n');
