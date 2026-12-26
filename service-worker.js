// Atomic offline cache for same-origin static project files only.
const CACHE='rafii-offline-v6.35';
const ASSETS=["./","./index.html","./app.mjs","./worker.mjs","./pool.mjs","./bridge.mjs", "./topics.mjs","./facets.mjs","./facets-index.mjs", "./bridge-v1.json", "./topics.bin", "./bridge-part-0.bin", "./bridge-part-1.bin", "./bridge-part-2.bin", "./bridge-part-3.bin", "./phrase.mjs","./phrase-v1.bin","./engine.mjs","./rafii-network.mjs","./proposition-engine.mjs","./student.mjs","./retrieval-v3.mjs","./corpus.mjs","./full-corpus.mjs","./full-latent.json","./full-student-encoder.json","./full-student-docs.bin","./full-meaning-cards.json","./full-meaning-cards.bin","./full-propositions.json","./full-propositions.bin","./full-distilled.json","./full-distilled.bin","./full-corpus/index.json","./full-corpus/chapters-01.json","./full-corpus/chapters-02.json","./full-corpus/chapters-03.json","./full-corpus/chapters-04.json","./full-corpus/chapters-05.json","./full-corpus/chapters-06.json","./full-corpus/chapters-07.json","./full-corpus/chapters-08.json","./full-corpus/chapters-09.json","./full-corpus/chapters-10.json","./full-corpus/chapters-11.json","./full-corpus/chapters-12.json","./full-corpus/chapters-13.json","./full-corpus/chapters-14.json","./full-corpus/chapters-15.json","./full-corpus/chapters-16.json"];
const allowed=new Set(ASSETS.map(p=>new URL(p,self.registration.scope).pathname));
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(ASSETS);await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('rafii-offline-')&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const url=new URL(e.request.url),path=url.pathname;
 if(url.origin!==new URL(self.registration.scope).origin||!allowed.has(path))return;
 const canonical=new URL(url);canonical.search='';
 const fresh=e.request.mode==='navigate'||path.endsWith('/')||path.endsWith('.html')||path.endsWith('.mjs');
 e.respondWith((async()=>{const cache=await caches.open(CACHE);
  if(fresh){try{const res=await fetch(e.request);if(res.ok)await cache.put(canonical.href,res.clone());return res}catch{const hit=await cache.match(canonical.href);if(hit)return hit;throw Error('offline')}}
  const hit=await cache.match(canonical.href);if(hit)return hit;const res=await fetch(e.request);if(res.ok)await cache.put(canonical.href,res.clone());return res})());
});
