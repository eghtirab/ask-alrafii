// Atomic offline cache for same-origin static project files only.
const CACHE='rafii-offline-v6.1';
const ASSETS=["./","./index.html","./app.mjs","./worker.mjs","./engine.mjs","./rafii-network.mjs","./proposition-engine.mjs","./student.mjs","./retrieval-v3.mjs","./corpus.mjs","./full-corpus.mjs","./full-latent.json","./full-student-encoder.json","./full-student-docs.bin","./full-meaning-cards.json","./full-meaning-cards.bin","./full-propositions.json","./full-propositions.bin","./full-distilled.json","./full-distilled.bin","./full-corpus/index.json","./full-corpus/chapters-01.json","./full-corpus/chapters-02.json","./full-corpus/chapters-03.json","./full-corpus/chapters-04.json","./full-corpus/chapters-05.json","./full-corpus/chapters-06.json","./full-corpus/chapters-07.json","./full-corpus/chapters-08.json","./full-corpus/chapters-09.json","./full-corpus/chapters-10.json","./full-corpus/chapters-11.json","./full-corpus/chapters-12.json","./full-corpus/chapters-13.json","./full-corpus/chapters-14.json","./full-corpus/chapters-15.json","./full-corpus/chapters-16.json"];
const allowed=new Set(ASSETS.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(ASSETS);await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('rafii-offline-')&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!allowed.has(e.request.url))return;
 e.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(e.request);if(hit)return hit;const res=await fetch(e.request);if(res.ok)await cache.put(e.request,res.clone());return res})());
});
