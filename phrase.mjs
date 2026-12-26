// Independent short-text postings. Each position is passageId * 5 + variant.
import {studentTokens,fnv1a} from './student.mjs';
export function keys(text){
 const out=new Set();
 for(let w of studentTokens(text)){
  if(w.length<3)continue;
  w=w.replace(/^[وفب](?=....)/,'').replace(/(?:ها|هم|نا|ه|ي|ة|ك|ا|ت)$/u,(s,i)=>i>=3?'':s);
  out.add(fnv1a(w));
 }
 return out;
}
export class PhraseIndex {
 constructor(bytes,N){
  const header=new Uint32Array(bytes,0,3);
  if(header[0]!==0x52414631||header[1]!==N||N*5>65536)throw Error('Bad phrase index');
  this.N=N;
  const k=header[2];
  this.words=new Uint32Array(bytes,12,k);
  this.start=new Uint32Array(bytes,12+4*k,k+1);
  this.post=new Uint16Array(bytes,16+8*k);
  if(this.start[k]!==this.post.length)throw Error('Incomplete postings');
 }
 score(q){
  const matches=new Float32Array(this.N*5),hits=new Uint8Array(matches.length),out=new Float32Array(this.N);
  let mass=0;
  for(const key of keys(q)){
   let l=0,r=this.words.length;
   while(l<r){const mid=(l+r)>>>1;if(this.words[mid]<key)l=mid+1;else r=mid}
   if(this.words[l]!==key)continue;
   const a=this.start[l],b=this.start[l+1],weight=Math.min(6,Math.log(1+this.N*5/(b-a)));
   mass+=weight;
   for(let j=a;j<b;j++){const p=this.post[j];matches[p]+=weight;hits[p]++}
  }
  if(!mass)return out;
  for(let i=0;i<this.N;i++){
   let best=0,sum=0;
   for(let j=i*5;j<i*5+5;j++){
    const v=matches[j]/mass*(hits[j]<2?.35:1);
    best=Math.max(best,v);sum+=v
   }
   out[i]=.78*best+.22*sum/5
  }
  return out
 }
}

// Expand only when two independent clues agree. Keep original scores intact.
export function situation(text){
 const s=text.replace(/[ً-ٰٟـ]/g,'').replace(/[أإآ]/g,'ا');
 if(/فراق|تناء|البعد|بعاد|غياب|غاب|هج[ر]|افترق|ابتعد|المسافات/.test(s)
    && /نلتقي|سنلتق|سيجمع|يجمعنا|اللقاء|يلتقي|لم الشمل|سيعود|تلاقي|نجتمع/.test(s)
    && !/(لن|لا|لم) (?:نلتقي|نجتمع|يعود|يجمعنا)|فراق ابدي|لا لقاء/.test(s))
   return 'بعد فراق طويل وعد اللقاء غدا نلتقي عودة بعد غياب وصال';
 if(/يفقد|فقد|خسر|يرحل|رحيل|رحل|موت|مات|غاب|فات الاوان|خسار/.test(s)
    && /اهمل|ندم|قيم|قدرهم|اوان|جدير|عتاب|تقصير|لم يعرف|ما عرفت|لم اشعر|لا .*الا/.test(s)
    && /حب|اهل|احباب|صديق|قريب|زوج|عزيز|رفيق|اشتاق/.test(s))
   return 'نعرف قيمة المحبوب بعد رحيله شعرت بحبها الم فقدها ندم تقصير';
 return ''
}
