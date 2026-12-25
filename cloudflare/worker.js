// ask-rafii-proxy — hosted-model cascade + professional lesson memory.
// Keys only as Worker secrets: GEMINI_KEY, GROQ_KEY, OPENROUTER_KEY
// (all optional; layers without a secret are skipped).
// env.AI = Workers AI binding, env.LESSONS = KV.
//
// Memory design (Ibrahim, 2026-12-25): many lessons per meaning cluster,
// never overwritten. With quota, similar lessons seed the strong model
// which must EXPAND beyond previous answers (their quotations also join
// the candidate pool, raising the local ceiling). Without quota, the
// answer is built from merged similar lessons — union ranked by
// similarity/frequency, diversified, rotated — plus local fallback.
// Lessons double as retraining material for the local engine.
const CORS = {
  'Access-Control-Allow-Origin': 'https://eghtirab.github.io',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Owner-Token',
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const norm = q => String(q).replace(/[ً-ٰٟ]/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const toks = q => new Set(norm(q).split(' ').filter(w => w.length > 2));
const bigrams = q => { const w = norm(q).split(' ').filter(x => x.length > 2); return new Set(w.slice(1).map((x, i) => w[i] + ' ' + x)); };
const jaccard = (a, b) => { let i = 0; for (const w of a) if (b.has(w)) i++; return i / (a.size + b.size - i || 1); };
// similarity of a new query to a stored lesson: visitor wording weighs
// most, the model's meaning analysis and word order support it.
function similarity(query, entry) {
  const q = toks(query);
  return 0.55 * jaccard(q, new Set(entry.qtoks))
    + 0.30 * jaccard(q, new Set(entry.mtoks || []))
    + 0.15 * jaccard(bigrams(query), new Set(entry.bigrams || []));
}
async function hash(s) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map(v => v.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
function prompt(query, cands, pick, shown = []) {
  const listing = cands.map((c, i) => `${i + 1}. [${c.book} / ${c.chapter}] ${String(c.text).slice(0, 280)}`).join('\n');
  const expand = shown.length
    ? `\nتنبيه توسعة: المقاطع (${shown.join('، ')}) سبق أن قُدّمت لزوّار سألوا بمعنى مشابه. لا تكرر الجواب السابق كما هو؛ وسّع عنه: فضّل مقاطع إضافية مناسبة لم تُعرض من قبل، ولا تُبقِ من السابق إلا ما كان فعلاً الأفضل بلا منازع.`
    : '';
  return `أنت محكّم أدبي. كتب زائر هذا النص: «${query}»\nحلّل معناه ودلالته واتجاهه في سطر واحد، ثم اختر من المقاطع التالية للرافعي أفضل ${pick} تعلّق فعلاً على معنى الزائر ودلالته، لا مجرد تشاركه كلمة. إن لم يوجد مناسب فقل ذلك صراحة.${expand}\nالمقاطع:\n${listing}\nأعد JSON فقط: {"meaning":"...","best":[أرقام],"why":"سبب قصير"}`;
}
function parsePick(text, cands, pick) {
  const m = String(text).match(/\{[\s\S]*\}/); if (!m) return null;
  let d; try { d = JSON.parse(m[0]); } catch { return null; }
  const ids = [...new Set((d.best || []).filter(n => Number.isInteger(n) && n >= 1 && n <= cands.length))].slice(0, pick);
  if (!ids.length) return null;
  return { meaning: String(d.meaning || '').slice(0, 400), why: String(d.why || '').slice(0, 400), ids: ids.map(n => cands[n - 1].id) };
}
async function callJSON(url, opts, timeoutMs = 20000) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw Error(url.split('/')[2] + ' HTTP ' + r.status);
  return r.json();
}
const layers = [
  ['gemini', env => env.GEMINI_KEY && (async (q, c, p, s) => {
    const d = await callJSON('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt(q, c, p, s) }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 700 } }),
    });
    return d.candidates?.[0]?.content?.parts?.[0]?.text;
  })],
  ['groq', env => env.GROQ_KEY && (async (q, c, p, s) => {
    const d = await callJSON('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.GROQ_KEY },
      body: JSON.stringify({ model: 'qwen/qwen3.8-27b', messages: [{ role: 'user', content: prompt(q, c, p, s) }], temperature: 0.2, max_tokens: 600 }),
    });
    return d.choices?.[0]?.message?.content;
  })],
  // Gemma 4 31B via the same GEMINI_KEY: free quota reportedly ~14,400/day
  // (vs flash-lite ~500), and meaning quality matched flash-lite in the
  // 2026-12-25 test — but it was slow (33–148s) and often HTTP 503 under
  // load, so it sits as high-quota overflow, not first. It thinks before
  // answering (~1,700 thought tokens): needs maxOutputTokens 4000 and
  // thought parts filtered out, else no JSON survives.
  ['gemma', env => env.GEMINI_KEY && (async (q, c, p, s) => {
    const d = await callJSON('https://generativelanguage.googleapis.com/v1beta/models/gemma-4-31b-it:generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt(q, c, p, s) }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 4000 } }),
    }, 45000);
    return (d.candidates?.[0]?.content?.parts || []).filter(x => !x.thought).map(x => x.text || '').join('');
  })],
  ['cloudflare', env => env.AI && (async (q, c, p, s) => {
    const d = await Promise.race([
      env.AI.run('@cf/google/gemma-4-26b-a4b-it', {
        messages: [{ role: 'user', content: prompt(q, c, p, s) }], max_tokens: 600, temperature: 0.2,
      }),
      new Promise((_, rej) => setTimeout(() => rej(Error('cloudflare timeout')), 20000)),
    ]);
    return d.response;
  })],
  ['openrouter', env => env.OPENROUTER_KEY && (async (q, c, p, s) => {
    const d = await callJSON('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.OPENROUTER_KEY },
      body: JSON.stringify({ model: 'google/gemma-4-31b-it:free', messages: [{ role: 'user', content: prompt(q, c, p, s) }], temperature: 0.2, max_tokens: 600 }),
    });
    return d.choices?.[0]?.message?.content;
  })],
];
const SEED_SIM = 0.18;   // similar enough to seed expansion
const ANSWER_SIM = 0.30; // similar enough to answer from memory alone
const RATE_ANSWER_SIM = 0.22; // near-duplicate wording still answers from lessons when rate-limited
const RATE_LIMIT = 100;   // hosted-model questions per visitor per day (memory answers never count)
async function loadLessons(env, query, qhash) {
  if (!env.LESSONS) return { index: [], exact: [], similar: [] };
  const index = await env.LESSONS.get('index', 'json') || [];
  const scored = index.map(e => ({ e, sim: e.h === qhash ? 1 : similarity(query, e) }))
    .filter(x => x.sim >= SEED_SIM).sort((a, b) => b.sim - a.sim).slice(0, 6);
  const loaded = [];
  for (const { e, sim } of scored) {
    const lesson = await env.LESSONS.get(e.key, 'json');
    if (lesson) loaded.push({ ...lesson, sim, exact: e.h === qhash });
  }
  return { index, exact: loaded.filter(l => l.exact), similar: loaded.filter(l => !l.exact) };
}
// Quota exhausted: merge similar lessons into one diversified answer.
function memoryAnswer(similar, localIds, rotateSeed, minSim = ANSWER_SIM) {
  const usable = similar.filter(l => l.sim >= minSim && Array.isArray(l.picks) && l.picks.length);
  if (!usable.length) return null;
  const byId = new Map();
  for (const l of usable) for (const p of l.picks) {
    const cur = byId.get(p.id) || { pick: p, score: 0, freq: 0 };
    cur.score += l.sim; cur.freq++; byId.set(p.id, cur);
  }
  const ranked = [...byId.values()].sort((a, b) => (b.score + 0.1 * b.freq) - (a.score + 0.1 * a.freq));
  // rotate a window over the top pool so similar repeats vary, then
  // diversify across books/chapters inside the chosen trio.
  const pool = ranked.slice(0, Math.max(3, Math.min(6, ranked.length)));
  const off = pool.length > 3 ? rotateSeed % (pool.length - 2) : 0;
  const windowed = [...pool.slice(off), ...pool.slice(0, off)];
  const chosen = [], seenChapter = new Set();
  for (const r of windowed) {
    if (chosen.length >= 3) break;
    const ch = r.pick.book + '/' + r.pick.chapter;
    if (seenChapter.has(ch) && windowed.length - chosen.length > 3 - chosen.length) continue;
    chosen.push(r); seenChapter.add(ch);
  }
  for (const r of windowed) { if (chosen.length >= 3) break; if (!chosen.includes(r)) chosen.push(r); }
  // never replay one previous trio verbatim when the union offers more
  const trio = new Set(chosen.map(r => r.pick.id));
  if (ranked.length > 3 && usable.some(l => l.ids.length === 3 && l.ids.every(id => trio.has(id)))) {
    const alt = ranked.find(r => !trio.has(r.pick.id));
    if (alt) chosen[2] = alt;
  }
  const best = usable[0];
  return {
    ok: true, source: 'memory-lessons', meaning: best.meaning, why: best.why,
    ids: chosen.map(r => r.pick.id),
    extra: chosen.map(r => r.pick).filter(p => !localIds.has(p.id)),
    lessonsUsed: usable.length,
  };
}
// Exact-repeat check for the async job wrapper: instant memory answers
// return directly on POST; everything else runs as a polled job so a
// long hosted call never holds one phone connection open (2026-12-25).
async function exactAnswer(env, query, candidates, ip) {
  try {
  if (!env.LESSONS || !query || candidates.length < 3) return null;
  const localIds = new Set(candidates.map(c => c.id));
  const qhash = await hash(norm(query));
  const day = new Date().toISOString().slice(0, 10);
  const rotateSeed = parseInt((await hash(ip + day + qhash)).slice(0, 6), 16);
  const { exact } = await loadLessons(env, query, qhash);
  if (!exact.length) return null;
  const lesson = exact[rotateSeed % exact.length];
  return { ok: true, source: 'memory', meaning: lesson.meaning, why: lesson.why, ids: lesson.ids, extra: (lesson.picks || []).filter(p => !localIds.has(p.id)) };
  } catch { return null; }
}
export async function ask(env, query, candidates, ip = 'anon', owner = false) {
  const cands = candidates.slice(0, 30).map(c => ({ id: c.id, book: String(c.book || '').slice(0, 80), chapter: String(c.chapter || '').slice(0, 120), text: String(c.text || '').slice(0, 4000) }));
  if (!query || cands.length < 3) return { ok: false, reason: 'bad-request' };
  const localIds = new Set(cands.map(c => c.id));
  const qhash = await hash(norm(query));
  const day = new Date().toISOString().slice(0, 10);
  const rotateSeed = parseInt((await hash(ip + day + qhash)).slice(0, 6), 16);
  const { index, exact, similar } = await loadLessons(env, query, qhash);
  // identical repeat: instant, no quota; rotate if several exact lessons
  if (exact.length) {
    const lesson = exact[rotateSeed % exact.length];
    return { ok: true, source: 'memory', meaning: lesson.meaning, why: lesson.why, ids: lesson.ids, extra: (lesson.picks || []).filter(p => !localIds.has(p.id)) };
  }
  // Rate limit guards hosted-model spend only. Exact repeats already
  // returned above; strong-similar lessons answer here without counting.
  // The counter increments later, only when a hosted call is actually made
  // (never for memory answers or bad requests).
  // Owner exemption (Ibrahim, 2026-12-25): a request carrying the
  // x-owner-token secret has no cap and is never counted. Visitors keep
  // RATE_LIMIT/day (100 per visitor, Ibrahim's order 2026-12-25).
  let rateKey = null, rateUsed = 0;
  if (env.LESSONS && !owner) {
    rateKey = `rate:${day}:${ip}`;
    rateUsed = Number(await env.LESSONS.get(rateKey) || 0);
    if (rateUsed >= RATE_LIMIT)
      return memoryAnswer(similar, localIds, rotateSeed, RATE_ANSWER_SIM) || { ok: false, reason: 'rate-limit' };
  }
  // seed pool: previous answers' quotations join even if local top-20
  // missed them — this raises the candidate ceiling itself.
  const seedPicks = [];
  for (const l of similar) for (const p of l.picks || [])
    if (!localIds.has(p.id) && !seedPicks.some(s => s.id === p.id) && seedPicks.length < 8) seedPicks.push(p);
  // No Cloudflare shortlist step: it added up to 6s before the strong
  // model and phone connections dropped during the long wait (diag
  // 2026-12-25: memory answers ~0.2s fine, new questions ~12s failed).
  // Strong layers take the pool directly (prompt truncates each
  // candidate to 280 chars); CF remains a standalone layer when no
  // strong layer exists. Pool capped at 30, lesson seeds protected.
  let pool = [...cands.slice(0, Math.max(0, 30 - seedPicks.length)), ...seedPicks];
  const strong = layers.filter(([n, f]) => n !== 'cloudflare' && f(env));
  const willCallHosted = Boolean(env.AI || strong.length);
  if (!willCallHosted)
    return memoryAnswer(similar, localIds, rotateSeed) || { ok: false, reason: 'all-layers-failed', errors: [] };
  if (rateKey) await env.LESSONS.put(rateKey, String(rateUsed + 1), { expirationTtl: 90000 });
  const shownIds = new Set(similar.flatMap(l => l.ids || []));
  const shown = pool.map((c, i) => shownIds.has(c.id) ? i + 1 : 0).filter(Boolean);
  const errors = [];
  for (const [name, make] of layers) {
    const fn = make(env); if (!fn) continue;
    try {
      const picked = parsePick(await fn(query, pool, 3, shown), pool, 3);
      if (picked) {
        const picks = picked.ids.map(id => pool.find(c => c.id === id)).filter(Boolean)
          .map(c => ({ id: c.id, book: c.book, chapter: c.chapter, text: c.text }));
        const lesson = { query, meaning: picked.meaning, why: picked.why, ids: picked.ids, picks, source: name, at: new Date().toISOString() };
        if (env.LESSONS) {
          const key = `lesson:${qhash}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          await env.LESSONS.put(key, JSON.stringify(lesson));
          index.push({ key, h: qhash, qtoks: [...toks(query)], mtoks: [...toks(picked.meaning)], bigrams: [...bigrams(query)] });
          await env.LESSONS.put('index', JSON.stringify(index.slice(-1000)));
        }
        return { ok: true, source: name, meaning: lesson.meaning, why: lesson.why, ids: lesson.ids, extra: picks.filter(p => !localIds.has(p.id)), expandedFrom: similar.length };
      }
      errors.push(name + ':unparsable');
    } catch (e) { errors.push(name + ':' + e.message); }
  }
  // every layer down / quota gone: memory answers, else local fallback
  return memoryAnswer(similar, localIds, rotateSeed) || { ok: false, reason: 'all-layers-failed', errors };
}
export default {
  async fetch(req, env, ctx) {
    // Never drop the connection: any exception becomes a JSON answer
    // with CORS so the page can show a reason / retry (2026-12-25:
    // intermittent RemoteDisconnected measured even on instant POSTs).
    try {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    // Owner-only visit counter (Ibrahim, 2026-12-25): page POSTs
    // ?visit=1 on every load (repeat opens count); the owner's own
    // opens never count. Totals live in KV; only a request carrying
    // the owner token (x-owner-token header) can read them back.
    if (req.method === 'GET' && url.searchParams.has('stats')) {
      const owner = Boolean(env.OWNER_TOKEN) && req.headers.get('x-owner-token') === env.OWNER_TOKEN;
      if (!owner) return json({ ok: false }, 403);
      const day = new Date().toISOString().slice(0, 10);
      const get = async k => env.LESSONS ? Number(await env.LESSONS.get(k) || 0) : 0;
      return json({ ok: true, total: await get('visits:total'), today: await get('visits:' + day),
        ightirab: { total: await get('visits-ightirab:total'), today: await get('visits-ightirab:' + day) } });
    }
    if (req.method === 'GET' && url.searchParams.has('questions')) {
      const owner = Boolean(env.OWNER_TOKEN) && req.headers.get('x-owner-token') === env.OWNER_TOKEN;
      if (!owner) return json({ ok: false }, 403);
      const logged = env.LESSONS ? await env.LESSONS.get('questions', 'json') || [] : [];
      if (logged.length) return json({ ok: true, questions: logged.slice(-50).reverse() });
      const index = env.LESSONS ? await env.LESSONS.get('index', 'json') || [] : [];
      const questions = [];
      for (const e of index.slice(-50).reverse()) {
        const lesson = await env.LESSONS.get(e.key, 'json');
        if (lesson && lesson.query) questions.push({ query: lesson.query, at: lesson.at || null });
      }
      return json({ ok: true, questions });
    }
    if (req.method === 'GET' && url.searchParams.get('job')) {
      const id = url.searchParams.get('job');
      const stored = env.LESSONS ? await env.LESSONS.get('job:' + id, 'json') : null;
      // KV is eventually consistent: a just-created job may not be
      // visible yet — report pending; the page caps polling at 90s.
      if (!stored || stored.pending) return json({ ok: true, pending: true, job: id });
      return json(stored);
    }
    if (req.method !== 'POST') return json({ ok: false }, 405);
    let body; try { body = await req.json(); } catch { return json({ ok: false }, 400); }
    if (url.searchParams.has('visit')) {
      const owner = Boolean(env.OWNER_TOKEN) && (body.owner === env.OWNER_TOKEN || req.headers.get('x-owner-token') === env.OWNER_TOKEN);
      if (owner || !env.LESSONS) return json({ ok: true, counted: false });
      const day = new Date().toISOString().slice(0, 10);
      const prefix = body.site === 'ightirab' ? 'visits-ightirab:' : 'visits:';
      const total = Number(await env.LESSONS.get(prefix + 'total') || 0) + 1;
      const today = Number(await env.LESSONS.get(prefix + day) || 0) + 1;
      await env.LESSONS.put(prefix + 'total', String(total));
      await env.LESSONS.put(prefix + day, String(today), { expirationTtl: 172800 });
      return json({ ok: true, counted: true });
    }
    const query = String(body.query || '').slice(0, 1200).trim();
    const candidates = Array.isArray(body.candidates) ? body.candidates : [];
    const ip = req.headers.get('cf-connecting-ip') || 'anon';
    // Owner token arrives in the JSON body (page sends a simple
    // text/plain request to avoid CORS preflight); header kept for tests.
    const owner = Boolean(env.OWNER_TOKEN) && (body.owner === env.OWNER_TOKEN || req.headers.get('x-owner-token') === env.OWNER_TOKEN);
    // Log every submitted question (owner test included) so the
    // owner-only «أسئلة الزوار» list is complete even when answered
    // from memory/local or a hosted layer fails.
    if (env.LESSONS && query) { try {
      const qs = await env.LESSONS.get('questions', 'json') || [];
      qs.push({ query, at: Date.now(), owner });
      await env.LESSONS.put('questions', JSON.stringify(qs.slice(-200)));
    } catch {} }
    const instant = await exactAnswer(env, query, candidates, ip);
    if (instant) return json(instant);
    if (!env.LESSONS || !ctx || !ctx.waitUntil)
      return json(await ask(env, query, candidates, ip, owner));
    const id = crypto.randomUUID();
    await env.LESSONS.put('job:' + id, JSON.stringify({ pending: true }), { expirationTtl: 600 });
    ctx.waitUntil((async () => {
      let result;
      try { result = await ask(env, query, candidates, ip, owner); }
      catch { result = { ok: false, reason: 'all-layers-failed', errors: [] }; }
      await env.LESSONS.put('job:' + id, JSON.stringify(result), { expirationTtl: 600 });
    })());
    return json({ ok: true, pending: true, job: id });
    } catch (e) {
      return json({ ok: false, reason: 'all-layers-failed', errors: [String(e && e.message || e)] }, 200);
    }
  },
};
