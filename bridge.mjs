// Compact, independent evidence from source text and five distilled views.
import {studentTokens,fnv1a} from './student.mjs';
import {normalize,ARABIC_THESAURUS} from './rafii-network.mjs';
const groups=new Map();
ARABIC_THESAURUS.forEach((g,i)=>g.forEach(w=>groups.set(normalize(w),i)));
const stop=new Set('غير لما كلما اذا ليس ليست هذا كيف كان بين لماذا حتى ين من قد ان مع هو شي شيء'.split(' '));
export function features(s){
 const sets=Array.from({length:4},()=>new Set());
 for(let w of studentTokens(s)){
  if(stop.has(w)||w.length<2)continue;
  sets[0].add(fnv1a(w));
  const v=w.replace(/^[فوب](?=....)/,'').replace(/(?:ها|هم|نا|كم|ون|ات|ين|ة|ه|ي|ا|ك|ت)$/,(x,i)=>i>=3?'':x);
  const stem=v.replace(/^[يتنام](?=...)/,'').replace(/[اوي]/g,'');
  sets[1].add(fnv1a(stem.length>=3?stem:v));
  for(let j=0;j<=w.length-3;j++)sets[2].add(fnv1a(w.slice(j,j+3)));
  for(const a of [w,v,stem])if(groups.has(a))sets[3].add(groups.get(a))
 }
 return sets
}
export class Bridge{
 constructor(buf,N){
  const [magic,n,k]=new Uint32Array(buf,0,3);
  if(magic!==0x42523131||n!==N)throw Error('Bad bridge header');
  this.N=N;this.keys=new Uint32Array(buf,12,k);
  this.offset=new Uint32Array(buf,12+4*k,k+1);
  this.posts=new Uint16Array(buf,16+8*k);
  if(this.offset[k]!==this.posts.length)throw Error('Incomplete bridge')
 }
 matrix(q){
  const x=new Float32Array(this.N*8);
  features(q).forEach((set,f)=>{
   let denom=0;
   for(const h of set){
    const key=(h&0x1fffffff)+f*0x20000000;
    let l=0,r=this.keys.length;
    while(l<r){const m=(l+r)>>>1;if(this.keys[m]<key)l=m+1;else r=m}
    if(this.keys[l]!==key)continue;
    const a=this.offset[l],b=this.offset[l+1],w=Math.min(6,Math.log(1+2*this.N/(b-a)));
    denom+=w;
    for(let j=a;j<b;j++){const p=this.posts[j];x[(p>>1)*8+2*f+(p&1)]+=w}
   }
   if(denom)for(let i=f*2;i<x.length;i+=8){x[i]/=denom;x[i+1]/=denom}
  });
  return x
 }
 score(q,chunks){
  const x=this.matrix(q),topic=new Float32Array(this.N),interpretation=new Float32Array(this.N),out=new Float32Array(this.N),w=this.model.weights;
  for(let i=0;i<this.N;i++){
   let total=0;const o=i*8;
   for(let j=0;j<8;j++)total+=w[j]*x[o+j];
   for(let j=0;j<4;j++)total+=w[8+j]*Math.min(x[o+2*j],x[o+2*j+1]);
   const trained=total+w[12]*Math.min(x[o+2],x[o+4])+w[13]*Math.min(x[o+3],x[o+5]);
   const roots=(x[o+2]+x[o+3])*.5;
   const grams=(x[o+4]+x[o+5])*.5;
   const joint=(x[o]+x[o+1]+x[o+6]+x[o+7])*.25;
   const len=Math.pow(Math.max(1,chunks[i].text.length/260),.42);
   topic[i]=(x[o+6]+x[o+7])*Math.sqrt(roots+grams)/len;
   interpretation[i]=(x[o+1]+x[o+3]+x[o+5])/len;
   out[i]=(.26*trained+.35*roots+.27*grams+.12*joint)/len;
  }
  return {out,topic,interpretation}
 }
}
export function unpack(bytes,N){
 let cursor=0;
 function read(){
  let n=0;
  for(let shift=0;shift<32&&cursor<bytes.length;shift+=7){
   const v=bytes[cursor++];n|=(v&127)<<shift;
   if(!(v&128))return n>>>0
  }
  throw Error('Invalid packed bridge')
 }
 const k=read(),count=read();
 if(k>200000||count>5000000)throw Error('Bridge overflow');
 const buf=new ArrayBuffer(16+8*k+2*count),meta=new Uint32Array(buf,0,4+2*k);
 meta.set([0x42523131,N,k]);
 const posts=new Uint16Array(buf,16+8*k);let p=0,key=0;
 for(let i=0;i<k;i++){
  meta[3+i]=key+=read();
  const len=read();if(p+len>count)throw Error('Invalid bridge list');
  let prev=0;for(let j=0;j<len;j++){prev+=read();if(prev>=N*2)throw Error('Invalid passage');posts[p++]=prev}
  meta[4+k+i]=p
 }
 if(cursor!==bytes.length||p!==count)throw Error('Invalid bridge length');
 return buf
}

export async function loadBridge(fetchLocal,data){
 const read=async path=>{
  const r=await fetchLocal('./'+path);
  if(!r.ok)throw Error('Missing bridge asset');
  return r.arrayBuffer()
 };
 const model=JSON.parse(new TextDecoder().decode(await read('bridge-v1.json')));
 if((data.manifestSha && data.manifestSha!==model.corpus)||model.weights.length!==14||!model.weights.every(Number.isFinite)||model.shards.length!==4)throw Error('Bridge version mismatch');
 const verify=async (buf,sha)=>{
  if(!globalThis.crypto?.subtle)throw Error('Bridge needs checksum support');
  const hash=await crypto.subtle.digest('SHA-256',buf);
  if(Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')!==sha)throw Error('Incorrect bridge checksum')
 };
 const parts=await Promise.all(model.shards.map(async({path,sha},i)=>{
  if(path!=='bridge-part-'+i+'.bin')throw Error('Incorrect shard name');
  const buf=await read(path);await verify(buf,sha);return new Uint8Array(buf)
 }));
 const bytes=new Uint8Array(parts.reduce((s,p)=>s+p.length,0));
 let pos=0;for(const p of parts){bytes.set(p,pos);pos+=p.length}
 const raw=unpack(bytes,data.chunks.length);
 await verify(raw,model.index);
 const index=new Bridge(raw,data.chunks.length);index.model=model;
 return index
}
