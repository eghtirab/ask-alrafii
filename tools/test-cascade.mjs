import assert from 'node:assert';
import { ask } from '../cloudflare/worker.js';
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
// slow CF shortlist is timeboxed: strong layer still answers from top-10
const slowAI = { run: () => new Promise(r => setTimeout(() => r({ response: '{"best":[1,2,3]}' }), 9000)) };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"meaning":"معنى","best":[1,2,3],"why":"قريب"}' }] } }] }) });
const t0 = Date.now();
const r9 = await ask({ AI: slowAI, LESSONS, GEMINI_KEY: 'x' }, 'نص جديد عن الرضا والقناعة والطمأنينة', cands, '5.6.7.10');
assert.equal(r9.ok, true); assert.equal(r9.source, 'gemini');
assert.ok(Date.now() - t0 < 8500, 'shortlist timeboxed, not 9s+');
console.log('test-cascade PASS');
