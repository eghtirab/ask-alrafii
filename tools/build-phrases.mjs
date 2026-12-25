import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {keys} from '../phrase.mjs';
import {applyFullCorpus} from '../full-corpus.mjs';
const read=p=>fs.readFileSync(p,'utf8'),json=p=>JSON.parse(read(p));
const m=json('full-corpus/index.json'),data=applyFullCorpus(m,m.files.map(f=>json('full-corpus/'+f.path)));
const seen=new Set(),map=new Map();
for(const row of read('tools/llm-distilled-propositions.jsonl').trim().split('\n').map(s=>JSON.parse(s))){
 const {id,proposition,paraphrases}=row;
 if(seen.has(id)||data.chunks[id].excluded||paraphrases.length!==4)throw Error('Invalid variant row '+id);
 seen.add(id);
 [proposition,...paraphrases].forEach((s,j)=>{
  for(const k of keys(s)){if(!map.has(k))map.set(k,[]);map.get(k).push(id*5+j)}
 })
}
if(seen.size!==data.documents)throw Error('Incomplete index');
const words=[...map.keys()].sort((a,b)=>a-b),offset=[0],post=[];
for(const k of words){post.push(...map.get(k));offset.push(post.length)}
const bytes=Buffer.concat([Buffer.from(Uint32Array.from([0x52414631,data.chunks.length,words.length,...words,...offset]).buffer),Buffer.from(Uint16Array.from(post).buffer)]);
fs.writeFileSync('phrase-v1.bin',bytes);
console.log(bytes.length,createHash('sha256').update(bytes).digest('hex'))
