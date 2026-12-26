import fs from 'node:fs';
import {motifs,width} from '../facets.mjs';
import {applyFullCorpus} from '../full-corpus.mjs';
const json=p=>JSON.parse(fs.readFileSync(p,'utf8')),m=json('full-corpus/index.json');
const data=applyFullCorpus(m,m.files.map(f=>json("full-corpus/"+f.path)));
let rows=Object.fromEntries(fs.readFileSync('tools/llm-distilled-propositions.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s)).map(x=>[x.id,x]));
const index=Array.from({length:width},()=>[]);
for(const {id,proposition,paraphrases} of Object.values(rows)){
 const chunk=data.chunks[id];if(chunk.excluded)throw Error('excluded');
 const counts=new Map();
 for(const [s,w] of [[chunk.text,2],[proposition,3],...paraphrases.map(p=>[p,1])])
  for(const k of motifs(s))counts.set(k,(counts.get(k)||0)+w);
 for(const [k,w] of counts)index[k].push(id,w)
}
fs.writeFileSync('facets-index.mjs','export default '+JSON.stringify(index)+';\n');
