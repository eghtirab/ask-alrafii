import fs from 'node:fs';
import {vector} from '../topics.mjs';
import {applyFullCorpus} from '../full-corpus.mjs';
const json=p=>JSON.parse(fs.readFileSync(p,'utf8')),m=json('full-corpus/index.json');
const data=applyFullCorpus(m,m.files.map(f=>json('full-corpus/'+f.path)));
const k=vector('').length,df=new Float32Array(k),N=data.chunks.length,values=new Float32Array(k*N);
for(const row of fs.readFileSync('tools/llm-distilled-propositions.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s))){
 const i=row.id,c=data.chunks[i];if(c.excluded)throw Error('excluded');
 const a=vector(c.text),b=vector([row.proposition,...row.paraphrases].join(' '));
 for(let j=0;j<k;j++){
  values[i*k+j]=Math.log1p(a[j]+b[j]+Math.min(a[j],b[j]));
  if(values[i*k+j])df[j]++
 }
}
const out=new Uint8Array(k*N);
for(let i=0;i<N;i++){
 const v=values.subarray(i*k,i*k+k);let len=1;
 for(let j=0;j<k;j++){v[j]*=Math.log(N/(df[j]+1));len+=v[j]**2}
 for(let j=0;j<k;j++)out[i*k+j]=Math.round(255*v[j]/Math.sqrt(len))
}
fs.writeFileSync('topics.bin',out)
