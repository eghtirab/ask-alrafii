import assert from 'node:assert';
import worker, { ask } from '../cloudflare/worker.js';
const cands = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, book: 'كتاب ' + (i % 4), chapter: 'فصل ' + i, text: 'نص المقطع رقم ' + i }));
const kv = new Map();
const LESSONS = { get: async (k, t) => { const v = kv.get(k); return v && t === 'json' ? JSON.parse(v) : v ?? null; }, put: async (k, v) => kv.set(k, v) };
// no layers, no memory -> honest failure, client falls back locally
assert.equal((await ask({}, 'سؤال عن الصبر واليقين', cands)).ok, false);
// cloudflare layer alone works and stores a lesson
let aiCalls = 0;
const AI = { run: async () => { aiCalls++; return { response: '{"meaning":"الصبر على البلاء واليقين","best":[2,5,1],"why":"قريب"}' }; } };
const r1 = await ask({ AI, LESSONS }, 'سؤال عن الصبر واليقين', cands, '1.2.3.4');
assert.equal(r1.ok, true); assert.equal(r1.source, 'cloudflare'); assert.deepEqual(r1.ids, [101, 104, 100]);
// identical repeat served from memory instantly, no model call
const before = aiCalls;
const r2 = await ask({ AI, LESSONS }, 'سؤال عن الصبر واليقين', cands, '1.2.3.4');
assert.equal(r2.source, 'memory'); assert.equal(aiCalls, before);
// similar question WITH quota: model is told to expand beyond previous
// answers, and the new answer is not a mere replay of the old trio
let expandPrompt = '';
const AI2 = { run: async (m, opts) => { expandPrompt = opts.messages[0].content; return { response: '{"meaning":"الصبر واليقين عند البلاء","best":[3,6,2],"why":"توسعة"}' }; } };
const r3 = await ask({ AI: AI2, LESSONS }, 'سؤال عن الصبر واليقين عند البلاء', cands, '1.2.3.4');
assert.equal(r3.ok, true); assert.equal(r3.source, 'cloudflare');
assert.match(expandPrompt, /توسعة/); assert.match(expandPrompt, /سبق أن قُدّمت/);
assert.notDeepEqual([...r3.ids].sort(), [...r1.ids].sort());
assert.ok(r3.expandedFrom >= 1);
// second similar lesson accumulates (cluster keeps multiple lessons)
const AI3 = { run: async () => ({ response: '{"meaning":"ثبات القلب باليقين","best":[7,8,9],"why":"آخر"}' }) };
const r4 = await ask({ AI: AI3, LESSONS }, 'كيف أصبر بيقين عند البلاء والشدة', cands, '1.2.3.4');
assert.equal(r4.ok, true);
const lessonKeys = [...kv.keys()].filter(k => k.startsWith('lesson:'));
assert.ok(lessonKeys.length >= 3, 'multiple lessons kept, got ' + lessonKeys.length);
// quota exhausted (no layers): similar question answered from merged
// lessons, diversified — not identical to any single previous trio
const r5 = await ask({ LESSONS }, 'سؤال عن الصبر واليقين عند الشدة', cands, '9.9.9.9');
assert.equal(r5.ok, true); assert.equal(r5.source, 'memory-lessons');
assert.equal(r5.ids.length, 3); assert.ok(r5.lessonsUsed >= 2);
for (const prev of [r1.ids, r3.ids, r4.ids]) assert.notDeepEqual([...r5.ids].sort(), [...prev].sort());
const chapters = r5.ids.map(id => cands.find(c => c.id === id).chapter);
assert.equal(new Set(chapters).size, 3, 'diversified across chapters');
// lesson quotations missing from local candidates return verbatim in extra
const r6 = await ask({ LESSONS }, 'سؤال عن الصبر واليقين عند الشدة', cands.slice(0, 4), '9.9.9.9');
assert.equal(r6.ok, true);
for (const id of r6.ids) assert.ok(cands.slice(0, 4).some(c => c.id === id) || r6.extra.some(p => p.id === id && p.text && p.book && p.chapter));
// failing strong layer falls through to next
globalThis.fetch = async () => { throw Error('down'); };
const r7 = await ask({ AI, LESSONS, GEMINI_KEY: 'x' }, 'نص جديد كليا عن الحنين والبعد واللقاء', cands, '5.6.7.8');
assert.equal(r7.ok, true); assert.equal(r7.source, 'cloudflare');
// invalid picks rejected, no memory to rescue an unrelated question
const badAI = { run: async () => ({ response: '{"best":[99]}' }) };
assert.equal((await ask({ AI: badAI, LESSONS }, 'نص آخر مختلف تماما عن البحر والسفر', cands)).ok, false);
// gemma overflow: flash-lite down (503), gemma answers with thought parts
// that must be filtered so only the final JSON is parsed
globalThis.fetch = async url => {
  if (String(url).includes('gemma-4-31b-it')) return { ok: true, json: async () => ({ candidates: [{ content: { parts: [
    { thought: true, text: 'reasoning {"best":[12]} ignore me' },
    { text: '{"meaning":"حنين وبعد ولقاء","best":[4,5,6],"why":"قريب"}' },
  ] } }] }) };
  return { ok: false, status: 503, json: async () => ({}) };
};
const r8 = await ask({ LESSONS, GEMINI_KEY: 'x' }, 'نص عن الشوق والانتظار الطويل', cands, '5.6.7.9');
assert.equal(r8.ok, true); assert.equal(r8.source, 'gemma'); assert.deepEqual(r8.ids, [103, 104, 105]);
// no CF shortlist when a strong layer exists: CF must not be called at
// all (it added up to 6s; phone connections dropped on new questions)
let cfCalls = 0;
const slowAI = { run: () => { cfCalls++; return new Promise(r => setTimeout(() => r({ response: '{"best":[1,2,3]}' }), 9000)); } };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"meaning":"معنى","best":[1,2,3],"why":"قريب"}' }] } }] }) });
const t0 = Date.now();
const r9 = await ask({ AI: slowAI, LESSONS, GEMINI_KEY: 'x' }, 'نص جديد عن الرضا والقناعة والطمأنينة', cands, '5.6.7.10');
assert.equal(r9.ok, true); assert.equal(r9.source, 'gemini');
assert.equal(cfCalls, 0, 'cloudflare shortlist skipped when strong layer exists');
assert.ok(Date.now() - t0 < 2000, 'no shortlist latency');
// rate limit: exact + near-duplicate memory bypass it; counter only
// increments on actual hosted calls; cap is 100/day
const day = new Date().toISOString().slice(0, 10);
kv.set(`rate:${day}:1.2.3.4`, '100');
const rExact = await ask({ AI, LESSONS }, 'سؤال عن الصبر واليقين', cands, '1.2.3.4');
assert.equal(rExact.source, 'memory', 'exact repeat bypasses rate limit');
const kv2 = new Map(); const LESSONS2 = { get: async (k, t) => { const v = kv2.get(k); return v && t === 'json' ? JSON.parse(v) : v ?? null; }, put: async (k, v) => kv2.set(k, v) };
kv2.set('lesson:seed', JSON.stringify({ query: 'seed', meaning: 'إخلاص القلب لله', why: 'قريب', ids: [100, 101, 102], picks: cands.slice(0, 3).map(c => ({ id: c.id, book: c.book, chapter: c.chapter, text: c.text })), source: 'gemini' }));
kv2.set('index', JSON.stringify([{ key: 'lesson:seed', h: 'seedhash', qtoks: ['قلبك', 'شيء', 'اعز', 'الله', 'محبه', 'اخلاص', 'تجريد', 'تعلق'], mtoks: ['توحيد', 'عبوديه'], bigrams: ['قلبك شيء', 'شيء اعز'] }]));
kv2.set(`rate:${day}:7.7.7.7`, '100');
let aiCalls2 = 0; const AIcount = { run: async () => { aiCalls2++; return { response: '{"meaning":"معنى","best":[1,2,3],"why":"قريب"}' }; } };
// similarity ~0.28: below ANSWER_SIM, above RATE_ANSWER_SIM
const rNear = await ask({ AI: AIcount, LESSONS: LESSONS2 }, 'الخلاصة ان لا يكون في قلبك شيء اعز من الله', cands, '7.7.7.7');
assert.equal(rNear.ok, true); assert.equal(rNear.source, 'memory-lessons', 'near-duplicate answers from lessons when rate-limited');
assert.equal(aiCalls2, 0, 'no hosted call when rate-limited memory answers');
assert.equal(kv2.get(`rate:${day}:7.7.7.7`), '100', 'memory answer does not increment counter');
const rDrop = await ask({ AI: AIcount, LESSONS: LESSONS2 }, '', cands, '7.7.7.8');
assert.equal(rDrop.reason, 'bad-request'); assert.equal(kv2.get(`rate:${day}:7.7.7.8`), undefined, 'bad request not counted');
const rNoLayer = await ask({ LESSONS: LESSONS2 }, 'الخلاصة ان لا يكون في قلبك شيء اعز من الله', cands, '7.7.7.9');
assert.equal(kv2.get(`rate:${day}:7.7.7.9`), undefined, 'no-layer memory/fallback not counted');
kv2.set(`rate:${day}:7.7.7.10`, '99');
const r59 = await ask({ AI: AIcount, LESSONS: LESSONS2 }, 'نص فريد عن السفر والغربة والوداع', cands, '7.7.7.10');
assert.equal(r59.ok, true, '99th->100th hosted question allowed (cap 100)');
assert.equal(kv2.get(`rate:${day}:7.7.7.10`), '100', 'actual hosted call increments once');
kv2.set(`rate:${day}:7.7.7.11`, '100');
const rLimit = await ask({ AI: AIcount, LESSONS: LESSONS2 }, 'موضوع بعيد عن النجوم والكواكب والمجرات', cands, '7.7.7.11');
assert.equal(rLimit.ok, false); assert.equal(rLimit.reason, 'rate-limit');
// owner exemption: bypass at full limit, no counting; wrong/no token limited
kv2.set(`rate:${day}:7.7.7.12`, '100');
const callsBefore = aiCalls2;
const rOwner = await ask({ AI: AIcount, LESSONS: LESSONS2 }, 'موضوع بعيد عن النجوم والكواكب والمجرات', cands, '7.7.7.12', true);
assert.equal(rOwner.ok, true, 'owner bypasses full rate limit');
assert.ok(aiCalls2 > callsBefore, 'owner question reaches hosted layer');
assert.equal(kv2.get(`rate:${day}:7.7.7.12`), '100', 'owner question not counted');
const rWrong = await ask({ AI: AIcount, LESSONS: LESSONS2 }, 'حسابات المثلثات والهندسة الفراغية المعقدة', cands, '7.7.7.12', false);
assert.equal(rWrong.ok, false); assert.equal(rWrong.reason, 'rate-limit', 'non-owner still limited at cap');
// owner token via JSON body (simple text/plain request, no preflight):
// bypass at full limit; wrong body owner still limited
kv2.set(`rate:${day}:7.7.7.13`, '100');
const post = body => worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'cf-connecting-ip': '7.7.7.13' }, body: JSON.stringify(body) }), { AI: AIcount, LESSONS: LESSONS2, OWNER_TOKEN: 's3cret-owner' }).then(r => r.json());
const rBodyOwner = await post({ query: 'موضوع بعيد عن النجوم والكواكب والمجرات', candidates: cands, owner: 's3cret-owner' });
assert.equal(rBodyOwner.ok, true, 'owner via body bypasses full rate limit');
assert.equal(kv2.get(`rate:${day}:7.7.7.13`), '100', 'body-owner question not counted');
const rBodyWrong = await post({ query: 'حسابات المثلثات والهندسة الفراغية المعقدة', candidates: cands, owner: 'wrong' });
assert.equal(rBodyWrong.ok, false); assert.equal(rBodyWrong.reason, 'rate-limit', 'wrong body owner still limited at cap');
// page cascade must use XMLHttpRequest (device WebView fetch TypeError)
import { readFileSync } from 'node:fs';
const appSrc = readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
assert.ok(appSrc.includes('new XMLHttpRequest()'), 'cascade uses XMLHttpRequest');
assert.ok(!appSrc.includes('fetch(CASCADE_URL'), 'cascade does not use fetch');
assert.ok(appSrc.includes('?job='), 'page polls async job');
assert.ok(appSrc.includes("showMeaning()&&d.meaning"), 'meaning line gated by owner/debug');
assert.ok(appSrc.includes("localStorage.getItem('rafii-owner')"), 'owner token presence shows meaning');
// async job flow: POST returns pending immediately, result via GET ?job=
const kv3 = new Map(); const LESSONS3 = { get: async (k, t) => { const v = kv3.get(k); return v && t === 'json' ? JSON.parse(v) : v ?? null; }, put: async (k, v) => kv3.set(k, v) };
const jobs = []; const ctx = { waitUntil: p => jobs.push(p) };
const env3 = { AI: AIcount, LESSONS: LESSONS3 };
const postJob = body => worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'cf-connecting-ip': '9.9.9.9' }, body: JSON.stringify(body) }), env3, ctx).then(r => r.json());
const rPending = await postJob({ query: 'سؤال جديد عن الوحدة والغربة والبعد', candidates: cands });
assert.equal(rPending.ok, true); assert.equal(rPending.pending, true, 'new question returns pending job');
assert.ok(rPending.job, 'job id returned');
const rPollPending = await worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/?job=' + rPending.job), env3, ctx).then(r => r.json());
assert.equal(rPollPending.pending, true, 'poll before completion is pending');
await Promise.all(jobs);
const rDone = await worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/?job=' + rPending.job), env3, ctx).then(r => r.json());
assert.equal(rDone.ok, true, 'poll after completion returns result');
assert.ok(Array.isArray(rDone.ids) && rDone.ids.length, 'job result has ids');
// exact repeat still answers instantly on POST, no job created
const jobsBefore = jobs.length;
const rInstant = await postJob({ query: 'سؤال جديد عن الوحدة والغربة والبعد', candidates: cands });
assert.equal(rInstant.source, 'memory', 'exact repeat instant, not a job');
assert.equal(rInstant.pending, undefined);
assert.equal(jobs.length, jobsBefore, 'no job spawned for exact repeat');
// worker never drops: a throwing KV yields JSON + CORS, not an exception
const LESSONSbad = { get: async () => { throw new Error('kv exploded'); }, put: async () => { throw new Error('kv exploded'); } };
const rNeverDrop = await worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'cf-connecting-ip': '8.8.8.8' }, body: JSON.stringify({ query: 'سؤال عن الصبر على البلاء', candidates: cands }) }), { LESSONS: LESSONSbad }, ctx);
assert.equal(rNeverDrop.status, 200, 'exception returns 200 JSON');
assert.equal(rNeverDrop.headers.get('Access-Control-Allow-Origin'), 'https://eghtirab.github.io', 'exception answer carries CORS');
const rNeverDropJson = await rNeverDrop.json();
assert.equal(rNeverDropJson.ok, false); assert.equal(rNeverDropJson.reason, 'all-layers-failed');
assert.ok(rNeverDropJson.errors[0].includes('kv exploded'), 'error message surfaced');
// page retries POST 5x with backoff and re-POSTs after poll timeout
assert.ok(appSrc.includes('attempt<5'), 'page POST retries 5 attempts');
assert.ok(appSrc.includes('1000*Math.pow(2,attempt)'), 'page backoff 1/2/4/8s');
assert.ok(appSrc.includes('pollJob(d.job,90000)') && appSrc.includes('pollJob(d.job,60000)'), 'page re-POSTs and polls 60s more after 90s timeout');
// visible diagnostics + payload guard (v6.15)
assert.ok(appSrc.includes("slice(0,1200)"), 'candidate text capped 1200 for payload');
assert.ok(appSrc.includes('owner.length>200'), 'corrupt owner token ignored');
assert.ok(appSrc.includes('status=') && appSrc.includes('attempts=') && appSrc.includes('bytes=') && appSrc.includes('owner='), 'failure note carries diagnostics');
assert.ok(appSrc.includes('e.status=xhr.status'), 'xhr error carries status');
assert.ok(appSrc.includes('selectPool(candidates,50)'), 'multi-source union pool to 50');
const poolSrc=readFileSync(new URL('../pool.mjs',import.meta.url),'utf8');assert.ok(poolSrc.includes('champions')&&poolSrc.includes('distilled')&&poolSrc.includes('lexical'),'pool unions channel champions');
// owner-only visit counter: visitor loads count (repeats too), owner
// opens never count, stats readable only with the owner token
const kv4 = new Map(); const LESSONS4 = { get: async (k, t) => { const v = kv4.get(k); return v && t === 'json' ? JSON.parse(v) : v ?? null; }, put: async (k, v) => kv4.set(k, v) };
const env4 = { LESSONS: LESSONS4, OWNER_TOKEN: 's3cret-owner' };
const visit = body => worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/?visit=1', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) }), env4).then(r => r.json());
assert.deepEqual(await visit({}), { ok: true, counted: true });
assert.deepEqual(await visit({}), { ok: true, counted: true }, 'repeat open counts again');
assert.deepEqual(await visit({ owner: 's3cret-owner' }), { ok: true, counted: false }, 'owner open not counted');
assert.equal(kv4.get('visits:total'), '2');
assert.equal(kv4.get('visits:' + day), '2');
const stats = tok => worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/?stats=1', { headers: tok ? { 'x-owner-token': tok } : {} }), env4);
const rStats = await stats('s3cret-owner');
assert.equal(rStats.status, 200);
assert.deepEqual(await visit({ site: 'ightirab' }), { ok: true, counted: true }, 'ightirab homepage visit counts separately');
assert.deepEqual(await visit({ site: 'ightirab', owner: 's3cret-owner' }), { ok: true, counted: false }, 'owner ightirab open not counted');
assert.equal(kv4.get('visits-ightirab:total'), '1');
const rStats2 = await stats('s3cret-owner');
assert.deepEqual(await rStats2.json(), { ok: true, total: 2, today: 2, ightirab: { total: 1, today: 1 } }, 'owner reads both counters');
assert.equal((await stats('wrong')).status, 403, 'wrong token cannot read stats');
assert.equal((await stats(null)).status, 403, 'visitor cannot read stats');
assert.ok(appSrc.includes("CASCADE_URL+'?visit=1'") && appSrc.includes("CASCADE_URL+'?stats=1'"), 'page counts visit / owner reads stats');
assert.ok(appSrc.includes("'زيارات: '"), 'owner sees visit counter');
kv4.set('index', JSON.stringify([{key:'lesson:1'},{key:'lesson:2'}]));
kv4.set('lesson:1', JSON.stringify({query:'سؤال أول',at:'2026-12-25T10:00:00Z'}));
kv4.set('lesson:2', JSON.stringify({query:'سؤال ثانٍ',at:'2026-12-25T11:00:00Z'}));
const qs = tok => worker.fetch(new Request('https://ask-rafii-proxy.eghtirab.workers.dev/?questions=1', { headers: tok ? { 'x-owner-token': tok } : {} }), env4);
assert.deepEqual(await (await qs('s3cret-owner')).json(), { ok:true, questions:[{query:'سؤال ثانٍ',at:'2026-12-25T11:00:00Z'},{query:'سؤال أول',at:'2026-12-25T10:00:00Z'}] }, 'owner reads last questions newest first');
assert.equal((await qs('wrong')).status, 403, 'visitor cannot read questions');
assert.ok(appSrc.includes("CASCADE_URL+'?questions=1'"), 'page owner questions button');
console.log('test-cascade PASS');
