import {selectPool} from '../pool.mjs';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
globalThis.self=globalThis;
const root=new URL('../',import.meta.url),read=async p=>JSON.parse(await fs.readFile(new URL(p,root),'utf8')),manifest=await read('full-corpus/index.json'),mapping=await read('tools/full-id-map.json');
const responses=[],requests=[];globalThis.postMessage=m=>responses.push(m);
let badIndex=false,failStudent=false,failCorpus=false;
const paths=new Set(["./bridge-v1.json", "./topics.bin", "./bridge-part-0.bin", "./bridge-part-1.bin", "./bridge-part-2.bin", "./bridge-part-3.bin",'./phrase-v1.bin','./full-corpus/index.json',...manifest.files.map(f=>'./full-corpus/'+f.path),'./full-latent.json','./full-student-encoder.json','./full-student-docs.bin','./full-meaning-cards.json','./full-meaning-cards.bin','./full-propositions.json','./full-propositions.bin','./full-distilled.json','./full-distilled.bin']);
globalThis.fetch=async u=>{
 requests.push(u);assert.ok(paths.has(u),'No external request allowed: '+u);
 if(badIndex&&(u.endsWith("phrase-v1.bin")||u.endsWith("bridge-part-2.bin")))return new Response(new Uint8Array(20));
 if(failCorpus&&u.endsWith(manifest.files.at(-1).path))return new Response('',{status:404});
 if(failStudent&&u.startsWith('./full-student-'))return new Response('',{status:503});
 return new Response(await fs.readFile(new URL(u,root)),{status:200});
};
await import('../worker.mjs');
const send=async m=>{await self.onmessage({data:m});return responses.at(-1)};
let r=await send({kind:'init',id:0});assert.equal(r.kind,'ready');assert.equal(r.documents,8492);assert.equal(r.chapters,322);assert.equal(r.archived,102);assert.equal(r.student,true);assert.equal(r.cards,true);assert.equal(r.bridge,true);assert.equal(r.phrases,true);assert.equal(r.propositions,true);assert.equal(r.distilled,true);
const expected=id=>mapping[id].filter(x=>x[1]>=.38).map(x=>x[0]);
r=await send({kind:'rank',id:1,query:'لماذا أشعر بالوحدة رغم وجود الكثير من الناس حولي؟'});
assert.equal(r.kind,'results');assert.ok(r.selected.some(i=>expected(2175).includes(i)));assert.equal(r.mode,'student-hybrid');const original=[...r.selected],first=r.selected[0],chunk=r.candidates.find(c=>c.id===first).chunk;
r=await send({kind:'context',id:1,quoteId:first});assert.equal(r.kind,'context');assert.ok(r.context.find(x=>x.id===first));
r=await send({kind:'chapter',id:1,quoteId:first});assert.equal(r.kind,'chapter');assert.equal(r.chapter.text.slice(r.start,r.end),chunk.text);
r=await send({kind:'refine',id:2,query:'لماذا أشعر بالوحدة رغم وجود الكثير من الناس حولي؟',anchor:first,exclude:original});assert.equal(r.kind,'results');assert.ok(r.refined);assert.ok(r.selected.every(id=>!original.includes(id)));
r=await send({kind:'rank',id:3,query:'أخشى الأقدار حين أخافها مع أن الرجاء يجعلها بعيدة عني'});assert.ok(r.selected.some(i=>expected(9331).includes(i)));assert.equal(r.mode,'student-hybrid');
r=await send({kind:'rank',id:4,query:'%%%'});assert.equal(r.selected.length,0);
for(const [query,targets] of [
 ['ومهما تناءينا فحتماً سنلتقي كيعقوب وافاه من البعد يوسفه',[227,2319,678]],
 ['إن كنت لا تبحث عن أحبابك إلا حين يرحلون فأنت غير جدير بهم',[3115]]
]){
 const answer=await send({kind:'rank',query,id:8});
 const pool=selectPool(answer.candidates,50);
 assert.equal(pool.length,50);
 assert.equal(new Set(pool.map(c=>c.id)).size,50);
 assert(pool.every(c=>!c.chunk.excluded));
 assert(pool.some(c=>targets.includes(c.id)));
 console.log('Diagnostic pool positions:',targets.map(i=>pool.findIndex(c=>c.id===i)+1))
}
assert.equal(requests.length,paths.size,'No per-query, refine, or chapter network calls');
badIndex=true;r=await send({kind:'init',id:9});assert.equal(r.kind,'ready');assert.equal(r.phrases,false);assert.equal(r.bridge,false);
badIndex=false;
failStudent=true;r=await send({kind:'init',id:5});assert.equal(r.student,false);
r=await send({kind:'rank',id:6,query:'أخشى الأقدار حين أخافها مع أن الرجاء يجعلها بعيدة عني'});assert.equal(r.mode,'latent-hybrid');assert.ok(r.selected.length>0);
failCorpus=true;r=await send({kind:'init',id:7});assert.equal(r.kind,'error');
console.log('PASS: full-corpus worker, contrastive student + meaning cards checksums, complete original chapter exact-span, recovery queries, refinement, offline fallback, no extra per-query traffic, missing shard fails closed.');
