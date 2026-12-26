import fs from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),scope='https://example.test/ask-alrafii/';
const events={},stores=new Map();let claimed=false,external=0,offline=false;
function key(p){return new URL(typeof p==='string'?p:p.url,scope).href}
const caches={
 async open(n){if(!stores.has(n))stores.set(n,new Map());const m=stores.get(n);return {
  async addAll(paths){for(const p of paths){const local=p==='./'?'index.html':p.slice(2);m.set(key(p),new Response(await fs.readFile(new URL(local,root))))}},
  async match(p){return m.get(key(p))?.clone()},async put(p,r){m.set(key(p),r)}
 }},
 async keys(){return [...stores.keys()]},async delete(n){return stores.delete(n)}
};
await caches.open('rafii-offline-v4.0');await caches.open('other-app');
const ctx=vm.createContext({self:{registration:{scope},addEventListener:(name,fn)=>events[name]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{claimed=true}}},URL,Set,caches,fetch:async(req)=>{external++;if(offline)throw Error('offline');return new Response('FRESH:'+req.url)}});
vm.runInContext(await fs.readFile(new URL('service-worker.js',root),'utf8'),ctx);
let pending;events.install({waitUntil:p=>pending=p});await pending;
events.activate({waitUntil:p=>pending=p});await pending;assert.ok(claimed);assert.ok(stores.has('other-app'));assert.ok(!stores.has('rafii-offline-v4.0'));
offline=true;for(const file of ["./","./index.html","./app.mjs","./worker.mjs","./pool.mjs","./bridge.mjs", "./topics.mjs","./facets.mjs","./facets-index.mjs", "./bridge-v1.json", "./topics.bin", "./bridge-part-0.bin", "./bridge-part-1.bin", "./bridge-part-2.bin", "./bridge-part-3.bin", "./phrase.mjs","./phrase-v1.bin","./engine.mjs","./rafii-network.mjs","./proposition-engine.mjs","./student.mjs","./retrieval-v3.mjs","./corpus.mjs","./full-corpus.mjs","./full-latent.json","./full-student-encoder.json","./full-student-docs.bin","./full-meaning-cards.json","./full-meaning-cards.bin","./full-propositions.json","./full-propositions.bin","./full-distilled.json","./full-distilled.bin","./full-corpus/index.json","./full-corpus/chapters-01.json","./full-corpus/chapters-02.json","./full-corpus/chapters-03.json","./full-corpus/chapters-04.json","./full-corpus/chapters-05.json","./full-corpus/chapters-06.json","./full-corpus/chapters-07.json","./full-corpus/chapters-08.json","./full-corpus/chapters-09.json","./full-corpus/chapters-10.json","./full-corpus/chapters-11.json","./full-corpus/chapters-12.json","./full-corpus/chapters-13.json","./full-corpus/chapters-14.json","./full-corpus/chapters-15.json","./full-corpus/chapters-16.json"]){
 let r;events.fetch({request:{method:'GET',url:key(file)},respondWith:p=>r=p});const got=await r;assert.equal(got.status,200);assert.ok((await got.arrayBuffer()).byteLength>0);
}
assert.ok(external>0); // network-first shell files attempted network, fell back to cache offline
const indexHtml=await fs.readFile(new URL('index.html',root),'utf8');assert.ok(indexHtml.includes('src="./app.mjs?v=635"'));assert.ok(indexHtml.includes("connect-src 'self' https://ask-rafii-proxy.eghtirab.workers.dev")); // CSP must allow cascade XHR to Worker (root cause of NetworkError status=0, 2026-12-25)
assert.ok(!indexHtml.includes('class="chip"')&&!indexHtml.includes('الهجر والفراق'));assert.ok(indexHtml.includes('ornament-divider')); // suggestion chips removed, ornament divider instead (Ibrahim 2026-12-25)
offline=false;let freshRes;events.fetch({request:{method:'GET',url:key('./app.mjs?v=635')},respondWith:p=>freshRes=p});
assert.ok((await (await freshRes).text()).startsWith('FRESH:')); // versioned shell stays network-first and beats stale cache
offline=true;let versionedOffline;events.fetch({request:{method:'GET',url:key('./app.mjs?v=635')},respondWith:p=>versionedOffline=p});
assert.ok((await (await versionedOffline).text()).startsWith('FRESH:')); // query ignored for canonical cache fallback
offline=false;
let dataRes;const beforeData=external;events.fetch({request:{method:'GET',url:key('./full-distilled.bin')},respondWith:p=>dataRes=p});
await dataRes;assert.equal(external,beforeData); // large data stays cache-first
let captured=false;events.fetch({request:{method:'POST',url:key('./')},respondWith:()=>captured=true});assert.equal(captured,false);events.fetch({request:{method:'GET',url:'https://foreign.test/'},respondWith:()=>captured=true});assert.equal(captured,false);
console.log('PASS: atomic offline asset cache (v6.35), cache-busted app.mjs?v=635, pathname-allowed network-first shell with canonical offline fallback, cache-first data, offline reads for all application/model/meaning-cards files, scoped cleanup, no intercepted POST or external origin.');
