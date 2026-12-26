import fs from 'node:fs';
import {applyFullCorpus} from '../full-corpus.mjs';
import {features,Bridge} from '../bridge.mjs';
const read=p=>fs.readFileSync(p,'utf8'),json=p=>JSON.parse(read(p)),m=json('full-corpus/index.json');
const d=applyFullCorpus(m,m.files.map(f=>json('full-corpus/'+f.path)));
const records=read('tools/llm-distilled-propositions.jsonl').trim().split('\n').map(s=>JSON.parse(s));
const train=process.argv.includes('--train'),banned=new Set([
 ...json('tools/blind-benchmark-100.json').cases.flatMap(c=>c.accepted),
 ...read('tools/transfer-22.txt').trim().split('\n').flatMap(l=>l.split('|')[0].split(',').map(Number))
]);
const map=new Map,examples=[];
function add(s,pos){
 features(s).forEach((set,f)=>{for(const h of set){
  const k=(h&0x1fffffff)+f*0x20000000;
  if(!map.has(k))map.set(k,[]);map.get(k).push(pos)
 }})
}
for(const {id,proposition,paraphrases} of records){
 if(d.chunks[id].excluded)throw Error('Excluded document');
 if(train&&banned.has(id))continue;
 const views=[...paraphrases];
 if(train)examples.push([id,views.splice(id%4,1)[0]]);
 add(d.chunks[id].text,id*2);add([proposition,...views].join(' '),id*2+1)
}
const keys=[...map.keys()].filter(k=>map.get(k).length>=2&&map.get(k).length<3600).sort((a,b)=>a-b);
const post=[],offset=[0];
for(const k of keys){post.push(...map.get(k));offset.push(post.length)}
const buf=Buffer.concat([Buffer.from(Uint32Array.from([0x42523131,d.chunks.length,keys.length,...keys,...offset]).buffer),Buffer.from(Uint16Array.from(post).buffer)]);
console.log('bytes',buf.length);
if(!train){fs.writeFileSync('bridge-v1.bin',buf);process.exit()}
const engine=new Bridge(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length),d.chunks.length);
const file=fs.openSync(process.argv[3],'w');
let state=4321;
const sample=()=>examples[(state=(Math.imul(state,1664525)+1013904223)>>>0)%examples.length][0];
for(const [id,q] of examples){
 const x=engine.matrix(q),top=[],best=new Float32Array(8),ids=new Int32Array(8);
 for(const [j] of examples){
  if(j===id)continue;
  let v=0;
  for(let k=0;k<8;k++){
   const z=x[j*8+k];v+=z;
   if(z>best[k]){best[k]=z;ids[k]=j}
  }
  if(top.length===6&&top[5][0]>=v)continue;
  top.push([v,j]);top.sort((a,b)=>b[0]-a[0]);if(top.length>6)top.pop()
 }
 const negatives=new Set([...top.map(t=>t[1]),...ids]);
 for(const count of [1,4,12,32,64,128,256,512,1024]){
  let best=-1,index=-1;
  for(let r=0;r<count;r++){
   const j=sample();if(j===id)continue;
   let v=0;for(let k=0;k<8;k++)v+=x[j*8+k];
   if(v>best){best=v;index=j}
  }
  if(index>=0)negatives.add(index)
 }
 for(const j of [id,...negatives]){
  if(banned.has(j)||d.chunks[j].excluded)continue;
  fs.writeSync(file,Float32Array.from([id,Number(j===id),...x.subarray(j*8,j*8+8)]))
 }
}
fs.closeSync(file);console.log('queries',examples.length);
