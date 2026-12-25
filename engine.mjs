// Pure ranking core: usable in a Worker, browser or Node; no remote requests.
import {
  normalize, STOP, rawWords, safeTokens, safeVariants,
  RAFII_CONCEPTS, CONCEPT_INDEX, ALLUSION_RULES, RELATION_PATTERNS,
  detectMetaphors, detectRelations, detectAntonymMask, detectCausalMask,
  detectGradationMask, detectSituations
} from './rafii-network.mjs';

export { normalize };

const stem = w => {
  w = w.replace(/^(?:وال|فال|بال|كال|لل|ال)(?=.{3,}$)/, '');
  if (w.length >= 5) w = w.replace(/(?:هما|كم|كن|هم|هن|نا|ها|يه|ات)$/, '');
  if (w.length >= 4) w = w.replace(/ة$/, '');
  return w;
};

// Match the offline full-latent.json training tokenizer exactly.
const TRAIN_STOP = new Set([...STOP].filter(x => !['لماذا', 'كيف', 'هل', 'ماذا', 'عندما', 'لان', 'لكن', 'رغم'].includes(x)));
export function trainTokens(s) {
  return rawWords(s).filter(w => w.length >= 2 && !TRAIN_STOP.has(w)).map(stem).filter(w => w.length >= 2 && !TRAIN_STOP.has(w));
}

export function tokens(s) { return safeTokens(s); }
export function conceptVariants(w) { return safeVariants(w); }

const uniq = a => [...new Set(a)];
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const normVec = a => { let n = 0; for (const x of a) n += x * x; n = Math.sqrt(n) || 1; for (let i = 0; i < a.length; i++) a[i] /= n; return a; };
const dot = (a, b, off = 0) => { let v = 0; for (let j = 0; j < a.length; j++) v += a[j] * b[off + j]; return v; };

const RELATIONS_LABELS = [
  'ازدياد وتدرج بمرور الزمن',
  'مفارقة وتضاد',
  'سبب ونتيجة',
  'ندم أو تمني أو شرط',
  'نفي أو استثناء',
  'تشبيه واستعارة'
];

function clauses(q) {
  const c = q.split(/[؟?!؛;،,\.\n]+|\s+(?=(?:ولكن|لكن|بل|رغم|مع أن|مع انه|لأن|كلما|مع مرور|مهما|بينما)\s)/)
    .map(s => s.trim())
    .filter(s => safeTokens(s).length >= 2);
  return c.length >= 2 ? c.slice(0, 3) : [];
}

export function analyze(q) {
  const qs = normalize(q);
  const t = uniq(safeTokens(q));
  const ts = new Set(t.flatMap(safeVariants));

  // Direct concept matches
  const conceptMap = new Map();
  for (const c of RAFII_CONCEPTS) {
    const matched = [...c.terms].filter(x => ts.has(x));
    if (matched.length) conceptMap.set(c.i, { i: c.i, name: c.name, matched, weight: matched.length });
  }

  // General literary/Quranic allusion & idiom concepts
  const allusionTerms = [];
  for (const [rx, names, extraWords] of ALLUSION_RULES) {
    if (rx.test(qs)) {
      for (const name of names) {
        const ci = CONCEPT_INDEX.get(name);
        if (ci === undefined) continue;
        const prev = conceptMap.get(ci);
        if (prev) prev.weight += 1.2;
        else conceptMap.set(ci, { i: ci, name, matched: ['تلميح أدبي'], weight: 1.2 });
      }
      if (extraWords) allusionTerms.push(...extraWords.split(' '));
    }
  }

  const concepts = [...conceptMap.values()]
    .sort((a, b) => b.weight - a.weight || b.matched.length - a.matched.length)
    .slice(0, 7);

  let conceptMask = 0n;
  for (const c of concepts) conceptMask |= (1n << BigInt(c.i));

  const relationMask = detectRelations(qs);
  const metaphorMask = detectMetaphors(qs);
  const antonymMask = detectAntonymMask(conceptMask);
  const causalMask = detectCausalMask(conceptMask);
  const gradationMask = detectGradationMask(conceptMask);
  const situationMask = detectSituations(conceptMask, qs, '');

  return {
    query: q,
    terms: t,
    allusionTerms: uniq(allusionTerms).slice(0, 8),
    clauses: clauses(q),
    concepts,
    conceptMask,
    relationMask,
    metaphorMask,
    antonymMask,
    causalMask,
    gradationMask,
    situationMask,
    relations: RELATIONS_LABELS.filter((_, k) => relationMask & (1 << k))
  };
}

function decode(s) { return new Int8Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer); }
function relative(scores) {
  const ordered = Array.from(scores).sort((a, b) => a - b);
  const base = ordered[Math.floor(ordered.length * 0.55)] || 0;
  const max = ordered.at(-1) || 0;
  const denom = max - base;
  if (denom < 1e-7) return new Float32Array(scores.length);
  return Float32Array.from(scores, s => clamp((s - base) / denom));
}
function lowerClause(vals) {
  if (!vals.length) return 0;
  return Math.min(...vals) * 0.65 + vals.reduce((a, b) => a + b, 0) / vals.length * 0.35;
}

// Repair only search tokens in OCR-damaged passages, never the displayed source.
export function buildSearchTexts(chunks) {
  const freq = new Map();
  for (const c of chunks) {
    if ((c.text.match(/[\u202a-\u202e]/g) || []).length >= 4) continue;
    for (const w of rawWords(c.text)) freq.set(w, (freq.get(w) || 0) + 1);
  }
  const common = w => (freq.get(w) || 0) >= 8;
  return chunks.map(c => {
    if ((c.text.match(/[\u202a-\u202e]/g) || []).length < 4) return c.text;
    const parts = normalize(c.text).split(/(\s+|[^ء-ي\s]+)/);
    const out = [];
    for (let i = 0; i < parts.length;) {
      const a = parts[i], gap = parts[i + 1], b = parts[i + 2], gap2 = parts[i + 3], d = parts[i + 4];
      if (a && b && /^\s+$/.test(gap || '') && /^[ء-ي]+$/.test(a) && /^[ء-ي]+$/.test(b)) {
        if (d && /^\s+$/.test(gap2 || '') && /^[ء-ي]+$/.test(d) && a.length <= 2 && b.length <= 2 && d.length <= 4 && (!common(a) || !common(b)) && common(a + b + d)) {
          out.push(a + b + d); i += 5; continue;
        }
        if ((a.length === 1 || b.length === 1 || (a.length <= 2 && !common(a)) || (b.length <= 2 && !common(b))) && a.length + b.length <= 12 && common(a + b) && !STOP.has(a) && !STOP.has(b)) {
          out.push(a + b); i += 3; continue;
        }
      }
      out.push(a); i++;
    }
    return out.join('');
  });
}

const GENERAL_CONCEPTS = new Set([
  'الناس والمجتمع', 'الزمن والدهر', 'الكلام والبلاغة', 'المعنى والغاية', 'الشدة والمرض', 'الحياة والبقاء'
]);

export class RafiiEngine {
  constructor(data, latent = null) {
    this.data = data;
    this.N = data.chunks.length;
    this.searchTexts = buildSearchTexts(data.chunks);
    this.D = data.dim;
    this.v = data.vec instanceof Int8Array ? data.vec : decode(data.vec);
    if (this.v.length !== this.N * this.D) throw Error('Vector index length mismatch');

    this.docs = [];
    this.post = new Map();
    this.docLen = new Uint16Array(this.N);
    this.masks = new BigUint64Array(this.N);
    let sum = 0;

    const conceptByTerm = new Map();
    RAFII_CONCEPTS.forEach((c, i) => c.terms.forEach(t => {
      if (!conceptByTerm.has(t)) conceptByTerm.set(t, []);
      conceptByTerm.get(t).push(i);
    }));

    data.chunks.forEach((c, i) => {
      const ws = safeTokens(this.searchTexts[i]);
      const counts = new Map();
      ws.forEach(w => counts.set(w, (counts.get(w) || 0) + 1));
      this.docs.push(counts);
      this.docLen[i] = ws.length;
      sum += ws.length;
      let mask = 0n;
      for (const [w, n] of counts) {
        if (!this.post.has(w)) this.post.set(w, []);
        this.post.get(w).push([i, n]);
        for (const v of safeVariants(w)) {
          for (const k of conceptByTerm.get(v) || []) mask |= 1n << BigInt(k);
        }
      }
      this.masks[i] = mask;
    });

    this.avgLen = sum / this.N || 1;
    this.conceptDF = RAFII_CONCEPTS.map((_, k) => {
      let n = 0;
      const b = 1n << BigInt(k);
      for (const m of this.masks) if (m & b) n++;
      return n;
    });
    this.latent = latent && this.initLatent(latent);
  }

  idf(w) {
    const n = this.post.get(w)?.length || 0;
    return Math.log(1 + (this.N - n + 0.5) / (n + 0.5));
  }

  bm25(terms) {
    const s = new Float32Array(this.N);
    for (const w of uniq(terms)) {
      const alt = new Map();
      for (const v of safeVariants(w)) {
        const post = this.post.get(v);
        if (!post || (v !== w && (v.length < 3 || post.length > this.N * 0.07))) continue;
        const weight = this.idf(v) * (v === w ? 1 : 0.64);
        for (const [i, n] of post) {
          const x = weight * (n * 2.2) / (n + 1.2 * (0.25 + 0.75 * this.docLen[i] / this.avgLen));
          if (x > (alt.get(i) || 0)) alt.set(i, x);
        }
      }
      for (const [i, x] of alt) s[i] += x;
    }
    return s;
  }

  initLatent(m) {
    if (m.documents !== this.N || m.version !== 1) return null;
    const dim = m.dimensions, raw = decode(m.projection);
    if (raw.length !== m.terms.length * dim) return null;
    const ix = new Map(m.terms.map((w, i) => [w, i]));
    const p = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) p[i] = raw[i] * m.scale[i % dim];
    this.lat = { dim, ix, p, idf: m.idf };
    const docs = new Float32Array(this.N * dim);
    for (let i = 0; i < this.N; i++) docs.set(this.project(trainTokens(this.searchTexts[i])), i * dim);
    return docs;
  }

  project(ws) {
    const { dim, ix, p, idf } = this.lat;
    const a = new Float32Array(dim), tf = new Map();
    for (const w of ws) tf.set(w, (tf.get(w) || 0) + 1);
    for (const [w, n] of tf) {
      const k = ix.get(w);
      if (k === undefined) continue;
      const weight = (1 + Math.log(n)) * idf[k];
      for (let j = 0; j < dim; j++) a[j] += weight * p[k * dim + j];
    }
    return normVec(a);
  }

  latentScore(q) {
    if (!this.latent) return null;
    const a = this.project(trainTokens(q));
    if (!a.some(x => x !== 0)) return null;
    return Float32Array.from({ length: this.N }, (_, i) => dot(a, this.latent, i * a.length));
  }

  semantic(qv) {
    if (!qv || qv.length !== this.D) return null;
    return Float32Array.from({ length: this.N }, (_, i) => dot(qv, this.v, i * this.D) / 127);
  }

  phraseExpansions(q) {
    const n = ' ' + rawWords(q).join(' ') + ' ';
    return Object.entries(this.data.para || {}).filter(([k]) => n.includes(' ' + rawWords(k).join(' ') + ' ')).map(([, v]) => v).slice(0, 3);
  }

  rank(q, { vectors = [], limit = 45 } = {}) {
    const a = analyze(q);
    if (!a.terms.length && !vectors.length && !a.concepts.length) return { analysis: a, candidates: [], mode: 'empty' };
    const expanded = [...this.phraseExpansions(q), ...a.allusionTerms];
    const literal = this.bm25(a.terms), lex = relative(literal);
    const exactTerms = a.terms.filter(w => this.post.has(w));
    const denom = exactTerms.reduce((s, w) => s + this.idf(w), 0) || 1;
    const ls = this.latentScore(q + ' ' + expanded.join(' ')), latent = ls && relative(ls);
    const semRaw = this.semantic(vectors[0]), sem = semRaw && relative(semRaw);
    const clauseLex = a.clauses.map(c => relative(this.bm25(safeTokens(c))));
    const clauseLat = a.clauses.map(c => this.latentScore(c)).filter(Boolean).map(relative);
    const clauseSem = vectors.slice(1).map(v => this.semantic(v)).filter(Boolean).map(relative);

    const conceptLex = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) {
      let found = 0, total = 0;
      for (const c of a.concepts) {
        const general = GENERAL_CONCEPTS.has(c.name) ? 0.40 : 1.0;
        const w = general * (1 + Math.min(c.matched.length, 3) * 0.2) * Math.log(2 + this.N / (2 + this.conceptDF[c.i]));
        total += w;
        if (this.masks[i] & (1n << BigInt(c.i))) found += w;
      }
      conceptLex[i] = total ? found / total : 0;
    }

    const n = this.N, candidates = [];
    for (let i = 0; i < n; i++) {
      const c = this.data.chunks[i], doc = this.docs[i];
      let coverage = 0;
      for (const w of exactTerms) if (doc.has(w)) coverage += this.idf(w) / denom;
      const cl = a.clauses.length ? lowerClause(a.clauses.map((_, j) => {
        const l = clauseLex[j]?.[i] || 0, k = clauseLat[j]?.[i] || 0, e = clauseSem[j]?.[i] || 0;
        return clauseSem.length ? 0.70 * e + 0.18 * k + 0.12 * l : clauseLat.length ? 0.65 * k + 0.35 * l : l;
      })) : 0;

      let score, wt;
      if (sem) { score = 0.58 * sem[i] + 0.17 * (latent?.[i] || 0) + 0.12 * lex[i] + 0.07 * coverage + 0.06 * conceptLex[i]; wt = latent ? 1 : 0.83; }
      else if (latent) { score = a.concepts.length ? 0.32 * latent[i] + 0.22 * lex[i] + 0.12 * coverage + 0.34 * conceptLex[i] : 0.58 * latent[i] + 0.29 * lex[i] + 0.13 * coverage; wt = 1; }
      else { score = 0.60 * lex[i] + 0.25 * coverage + 0.15 * conceptLex[i]; wt = 1; }

      score /= wt;
      if (a.clauses.length) score = 0.88 * score + 0.12 * cl;
      if (a.concepts.length && !sem) score *= 0.38 + 0.62 * conceptLex[i];
      if (a.concepts.length >= 2 && sem) score *= 0.84 + 0.16 * conceptLex[i];

      const text = c.text.trim();
      const letters = (normalize(text).match(/[ء-ي]/g) || []).length;
      if (text.length < 65) score *= 0.82;
      if ((text.match(/[\u202a-\u202e]/g) || []).length >= 4) score *= 0.89;
      if (letters / Math.max(1, text.length) < 0.48) score *= 0.86;
      if (/^(?:الفصل|الجزء|صفحة|فهرس)\s*\d*\s*$/.test(normalize(text))) score *= 0.1;
      if (expanded.length && a.terms.some(w => doc.has(w))) score += 0.005;
      const co = a.concepts.length ? conceptLex[i] : 0;
      candidates.push({ id: i, score: clamp(score), semantic: semRaw?.[i] ?? null, latent: ls?.[i] ?? null, coverage, concept: co, clause: cl });
    }
    candidates.sort((x, y) => y.score - x.score || x.id - y.id);
    return { analysis: a, candidates: candidates.slice(0, limit), mode: sem ? 'e5' : latent ? 'latent' : 'lexical' };
  }

  select(ranked, { count = 5, preferred = [] } = {}) {
    const chosen = [];
    const strong = ranked.candidates[0]?.score || 0;
    if (strong < 0.12) return [];
    const pool = ranked.candidates.filter(c => c.score >= Math.max(0.22, strong * 0.72) && (ranked.mode === 'e5' || !ranked.analysis.concepts.length || c.concept > 0.18 || c.coverage > 0.45));
    const byId = new Map(pool.map(x => [x.id, x]));
    const duplicate = (x, y) => {
      const a = this.docs[x], b = this.docs[y];
      let shared = 0;
      for (const w of a.keys()) if (b.has(w)) shared++;
      const jac = shared / Math.max(1, a.size + b.size - shared);
      let d = 0;
      for (let j = 0; j < this.D; j++) d += this.v[x * this.D + j] * this.v[y * this.D + j] / 16129;
      return jac > 0.64 || d > 0.955;
    };
    const valid = x => !chosen.some(y => y.id === x.id || duplicate(x.id, y.id));
    for (const i of preferred) { const c = byId.get(i); if (c && valid(c) && chosen.length < count) chosen.push(c); }
    for (const c of pool) {
      if (chosen.length >= count) break;
      if (!valid(c)) continue;
      const o = this.data.chunks[c.id];
      if (chosen.filter(x => { const p = this.data.chunks[x.id]; return p.book === o.book && p.chapter === o.chapter; }).length >= 2) continue;
      chosen.push(c);
    }
    for (const c of pool) { if (chosen.length >= count) break; if (valid(c)) chosen.push(c); }
    return chosen;
  }
}
