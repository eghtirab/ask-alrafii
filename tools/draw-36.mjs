import fs from 'node:fs';
import {applyFullCorpus} from '../full-corpus.mjs';
const json=p=>JSON.parse(fs.readFileSync(p,'utf8')),m=json('full-corpus/index.json');
const data=applyFullCorpus(m,m.files.map(f=>json("full-corpus/"+f.path)));
let rows=Object.fromEntries(fs.readFileSync('tools/llm-distilled-propositions.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s)).map(x=>[x.id,x]));
let seed=635;const random=()=>((seed=seed*16807%2147483647)/2147483647);
const used=new Set(json('tools/blind-benchmark-100.json').cases.flatMap(c=>c.accepted));
for(const f of ['fresh-14','transfer-22'])for(const l of fs.readFileSync('tools/'+f+'.txt','utf8').trim().split('\n'))for(const i of l.split('|')[0].split(','))used.add(+i)
const books=new Map;
for(const [id,c] of data.chunks.entries()){
 if(!rows[id]||used.has(id)||c.excluded||c.text.length<110||c.text.length>200)continue;
 if(!books.has(c.book))books.set(c.book,[]);books.get(c.book).push(id)
}
for(const [book,ids] of books)for(let i=0;i<4&&ids.length;i++){
 const id=ids.splice(Math.floor(random()*ids.length),1)[0];console.log(id,data.chunks[id].text.replace(/\s+/g,' '));
}
