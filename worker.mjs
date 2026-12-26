import {loadBridge} from './bridge.mjs';
import {Topics} from './topics.mjs';
import {PhraseIndex} from './phrase.mjs';
import {RafiiEngine} from './engine.mjs';
import {RafiiStudent} from './student.mjs';
import {OfflineRetriever} from './retrieval-v3.mjs';
import {loadFullCorpus} from './full-corpus.mjs';
let engine,retriever,last;
async function loadJSON(path){const r=await fetch(path);if(!r.ok)throw Error('Missing '+path);return r.json()}
async function loadText(path){const r=await fetch(path);if(!r.ok)throw Error('Missing '+path);return r.text()}
async function sha256Hex(bytes){const h=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(h),v=>v.toString(16).padStart(2,'0')).join('')}
self.onmessage=async ({data:m})=>{
 const id=m.id;
 try{
  if(m.kind==='init'){
   engine=retriever=last=null;
   postMessage({id,kind:'progress',message:'جارٍ فتح مجلس الرافعي…'});
   const data=await loadFullCorpus(loadText);
   let latent=null,student=null,cards=null,props=null,distilled=null;
   try{latent=await loadJSON('./full-latent.json');if(data.manifestSha&&latent.full_corpus_sha256!==data.manifestSha)latent=null}catch{}
   try{
    const [meta,res]=await Promise.all([loadJSON('./full-student-encoder.json'),fetch('./full-student-docs.bin')]);
    if(!res.ok)throw Error('Student index unavailable');
    const bytes=await res.arrayBuffer();
    if(data.manifestSha&&meta.full_corpus_sha256!==data.manifestSha)throw Error('Model/corpus version mismatch');
    if(meta.docs_sha256&&globalThis.crypto?.subtle){const digest=await sha256Hex(bytes);if(digest!==meta.docs_sha256)throw Error('Model data checksum mismatch');}
    student=new RafiiStudent(meta,bytes);if(student.N!==data.chunks.length)throw Error('Model size mismatch');data.dim=student.D;data.vec=student.docs;
   }catch(e){student=null;postMessage({id,kind:'progress',message:'جارٍ فتح مجلس الرافعي…'});console.warn(e)}
   try{
    const [cmeta,cres]=await Promise.all([loadJSON('./full-meaning-cards.json'),fetch('./full-meaning-cards.bin')]);
    if(!cres.ok)throw Error('Meaning cards unavailable');
    const cbytes=await cres.arrayBuffer();
    if(data.manifestSha&&cmeta.full_corpus_sha256!==data.manifestSha)throw Error('Cards/corpus version mismatch');
    if(cmeta.cards_sha256&&globalThis.crypto?.subtle){const digest=await sha256Hex(cbytes);if(digest!==cmeta.cards_sha256)throw Error('Cards checksum mismatch');}
    cards={meta:cmeta,bytes:cbytes};
   }catch(e){cards=null;console.warn(e)}
   try{
    const [pmeta,pres]=await Promise.all([loadJSON('./full-propositions.json'),fetch('./full-propositions.bin')]);
    if(!pres.ok)throw Error('Propositions index unavailable');
    const pbytes=await pres.arrayBuffer();
    if(data.manifestSha&&pmeta.full_corpus_sha256!==data.manifestSha)throw Error('Propositions/corpus version mismatch');
    if(pmeta.propositions_sha256&&globalThis.crypto?.subtle){const digest=await sha256Hex(pbytes);if(digest!==pmeta.propositions_sha256)throw Error('Propositions checksum mismatch');}
    props={meta:pmeta,bytes:pbytes};
   }catch(e){props=null;console.warn(e)}
   try{
    const [dmeta,dres]=await Promise.all([loadJSON('./full-distilled.json'),fetch('./full-distilled.bin')]);
    if(!dres.ok)throw Error('Distilled index unavailable');
    const dbytes=await dres.arrayBuffer();
    if(data.manifestSha&&dmeta.full_corpus_sha256!==data.manifestSha)throw Error('Distilled/corpus version mismatch');
    if(dmeta.distilled_sha256&&globalThis.crypto?.subtle){const digest=await sha256Hex(dbytes);if(digest!==dmeta.distilled_sha256)throw Error('Distilled checksum mismatch');}
    distilled={meta:dmeta,bytes:dbytes};
   }catch(e){distilled=null;console.warn(e)}
   engine=new RafiiEngine(data,latent);retriever=new OfflineRetriever(engine,student,cards,props,distilled);
   try{
    const bytes=await (await fetch('./phrase-v1.bin')).arrayBuffer();
    if(data.manifestSha && data.manifestSha!=='781f9b4ad5bae9a126d1d427f4bf1755bdb44dd1422da85a10406706ca38991e')throw Error('Corpus mismatch');
    if(globalThis.crypto?.subtle && await sha256Hex(bytes)!=='8ffb612c6666e9a270323a99ddc56ca6202457f0e72ec18bf34ad6e1d6b2becf')throw Error('Phrase checksum mismatch');
    retriever.phrases=new PhraseIndex(bytes,engine.N);
   }catch(e){console.warn(e)}
   try{
    const [bridge,topics]=await Promise.all([loadBridge(fetch,data),fetch('./topics.bin').then(r=>r.arrayBuffer())]);
    if(await sha256Hex(topics)!=='fb6b4886623833658f487365a7b7308068fe01460ea6f32ab679b77e56b36db7')throw Error('Invalid topic index');
    retriever.topics=new Topics(topics,engine.N);
    retriever.bridge=bridge;
   }catch(e){console.warn(e)}
   postMessage({id,bridge:!!retriever.bridge,phrases:!!retriever.phrases,kind:'ready',documents:data.documents,chapters:data.chapters.size,archived:data.archived,student:!!retriever.student,latent:!!engine.latent,cards:!!retriever.cards,propositions:!!retriever.props,distilled:!!retriever.distilled});return;
  }
  if(!retriever)throw Error('Engine not initialized');
  if(m.kind==='rank'||m.kind==='refine'){
   const q=String(m.query||'').slice(0,1200).trim();
   const guide=m.kind==='refine'&&Number.isInteger(m.anchor)&&engine.data.chunks[m.anchor]&&!engine.data.chunks[m.anchor].excluded?m.anchor:null;
   const exclude=guide!==null?(m.exclude||[]).filter(x=>Number.isInteger(x)&&x>=0&&x<engine.N).slice(0,50):[];
   postMessage({id,kind:'progress',message:guide===null?'الرافعي يقلّب أوراقه…':'جارٍ استكشاف مقاطع قريبة من الاقتباس المختار…'});
   const ranked=retriever.rank(q,{limit:150,nominate:true,guideId:guide,exclude,debug:!!m.debug});
   const chosen=retriever.select(ranked);
   const rows=ranked.candidates.map(c=>({id:c.id,score:c.score,chunk:engine.data.chunks[c.id],breakdown:c.breakdown||null,alternative:c.alternative,agree:c.agree,blocked:c.blocked,rescue:c.rescue,channels:{bridge:c.bridge||0,phrase:c.phrase||0,semantic:c.stBlended||0,distilled:c.distilled||0,lexical:c.lexical||0,card:c.card||0,concept:c.concept||0}}));
   last={id,query:q,ranked};
   postMessage({id,kind:'results',mode:ranked.mode,analysis:ranked.analysis,candidates:rows,selected:chosen.map(c=>c.id),refined:guide!==null});return;
  }
  if(m.kind==='chapter'){
   if(last?.id!==id)return;const c=engine.data.chunks[m.quoteId];if(!c||c.excluded)throw Error('Unknown quote');
   const chapter=engine.data.chapters.get(c.chapterKey);if(!chapter)throw Error('Missing chapter');
   postMessage({id,kind:'chapter',quoteId:m.quoteId,chapter,start:c.source.start,end:c.source.end});return;
  }
  if(m.kind==='context'){
   if(last?.id!==id)return;
   const i=m.quoteId,c=engine.data.chunks[i];if(!c||c.excluded)throw Error('Unknown quote');
   const context=[i-2,i-1,i,i+1,i+2].filter(j=>{const p=engine.data.chunks[j];return p&&p.chapterKey===c.chapterKey}).map(j=>({id:j,text:engine.data.chunks[j].text}));
   postMessage({id,kind:'context',quoteId:i,context});return;
  }
 }catch(e){postMessage({id,kind:'error',message:e.message||String(e)})}
}
