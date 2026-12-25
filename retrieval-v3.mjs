// Offline two-stage hybrid semantic retriever with Meaning Cards, Al-Rafii Concept Network
// (antonymy, causality, gradation), and Holistic Meaning Reranker. Zero API, 100% in-browser.
import { analyze, normalize } from './engine.mjs';
import {
  ANTONYM_PAIRS, CAUSAL_EDGES, GRADATION_CHAINS,
  METAPHOR_MOTIFS, SITUATIONS,
  popcount32, expandThesaurus
} from './rafii-network.mjs';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

function rel(s) {
  if (!s) return null;
  const sorted = Array.from(s).sort((a, b) => a - b);
  const b = sorted[Math.floor(sorted.length * 0.55)] || 0;
  const m = sorted.at(-1) || 0;
  return m - b < 1e-8 ? new Float32Array(s.length) : Float32Array.from(s, x => clamp((x - b) / (m - b)));
}

function top(s, n) {
  return Array.from({ length: s.length }, (_, i) => i).sort((a, b) => s[b] - s[a] || a - b).slice(0, n);
}

function overlap(a, b) {
  let common = 0;
  for (const w of a.keys()) if (b.has(w)) common++;
  return common / Math.max(1, a.size + b.size - common);
}

function maskF1(qMask, dMask) {
  const hit = popcount32(qMask & dMask);
  if (!hit) return 0;
  return (2 * hit) / (popcount32(qMask) + popcount32(dMask));
}

function normVector(v) {
  let ss = 0;
  for (const x of v) ss += x * x;
  const n = Math.sqrt(ss) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

function feedback(student, seeds) {
  if (!seeds.length) return null;
  const q = new Float32Array(student.D);
  for (const [id, w] of seeds) {
    for (let j = 0; j < student.D; j++) q[j] += w * student.docs[id * student.D + j] / 127;
  }
  normVector(q);
  const s = new Float32Array(student.N);
  for (let i = 0; i < student.N; i++) {
    let v = 0;
    for (let j = 0; j < student.D; j++) v += q[j] * student.docs[i * student.D + j] / 127;
    s[i] = v;
  }
  return s;
}

// Compact binary Meaning Cards index (24 bytes/passage)
export class MeaningCardIndex {
  constructor(meta, bytes) {
    if (!meta || meta.version !== 1 || meta.record_bytes !== 24 || bytes.byteLength !== meta.documents * 24) {
      throw Error('Invalid meaning cards index');
    }
    this.N = meta.documents;
    const dv = new DataView(bytes);
    this.topC = new Uint8Array(this.N * 4);
    this.topW = new Float32Array(this.N * 4);
    this.metaphor = new Uint16Array(this.N);
    this.situation = new Uint16Array(this.N);
    this.relation = new Uint8Array(this.N);
    this.quality = new Float32Array(this.N);
    this.gradation = new Uint16Array(this.N);
    this.antonym = new Uint32Array(this.N);
    this.causal = new Uint32Array(this.N);

    for (let i = 0; i < this.N; i++) {
      const off = i * 24;
      for (let k = 0; k < 4; k++) {
        this.topC[i * 4 + k] = dv.getUint8(off + k);
        this.topW[i * 4 + k] = dv.getUint8(off + 4 + k) / 255;
      }
      this.metaphor[i] = dv.getUint16(off + 8, true);
      this.situation[i] = dv.getUint16(off + 10, true);
      this.relation[i] = dv.getUint8(off + 12);
      this.quality[i] = dv.getUint8(off + 13) / 255;
      this.gradation[i] = dv.getUint16(off + 14, true);
      this.antonym[i] = dv.getUint32(off + 16, true);
      this.causal[i] = dv.getUint32(off + 20, true);
    }
  }

  // Score all N passages against query's weighted concept profile + concept network propagation
  scoreConcepts(analysis) {
    const scores = new Float32Array(this.N);
    if (!analysis.concepts.length) return scores;

    const qWeights = new Float32Array(64);
    let qTotal = 0;
    for (const c of analysis.concepts) {
      const w = 1.0 + Math.min(c.weight || 1, 3) * 0.25;
      qWeights[c.i] = Math.max(qWeights[c.i], w);
      qTotal += w;
    }

    // Concept-network propagation along antonymy, causality, and gradation edges
    if (analysis.relationMask & (1 << 1)) {
      for (const [a, b] of ANTONYM_PAIRS) {
        if (qWeights[a] > 0 && qWeights[b] === 0) qWeights[b] = 0.24 * qWeights[a];
        else if (qWeights[b] > 0 && qWeights[a] === 0) qWeights[a] = 0.24 * qWeights[b];
      }
    }
    if (analysis.relationMask & (1 << 2)) {
      for (const [a, b] of CAUSAL_EDGES) {
        if (qWeights[a] > 0 && qWeights[b] === 0) qWeights[b] = Math.max(qWeights[b], 0.22 * qWeights[a]);
        else if (qWeights[b] > 0 && qWeights[a] === 0) qWeights[a] = Math.max(qWeights[a], 0.18 * qWeights[b]);
      }
    }
    if (analysis.relationMask & (1 << 0)) {
      for (const chain of GRADATION_CHAINS) {
        for (let k = 0; k < chain.length - 1; k++) {
          const a = chain[k], b = chain[k + 1];
          if (qWeights[a] > 0 && qWeights[b] === 0) qWeights[b] = Math.max(qWeights[b], 0.20 * qWeights[a]);
        }
      }
    }

    const normDen = qTotal || 1;
    for (let i = 0; i < this.N; i++) {
      let acc = 0;
      const base = i * 4;
      for (let k = 0; k < 4; k++) {
        const ci = this.topC[base + k];
        if (ci === 255) break;
        const qw = qWeights[ci];
        if (qw > 0) acc += qw * (0.45 + 0.55 * this.topW[base + k]);
      }
      scores[i] = clamp(acc / normDen);
    }
    return scores;
  }
}

const GENERAL_CONCEPTS = new Set([
  'الناس والمجتمع', 'الزمن والدهر', 'الكلام والبلاغة', 'المعنى والغاية', 'الشدة والمرض', 'الحياة والبقاء'
]);

export class OfflineRetriever {
  constructor(engine, student = null, meaningCards = null) {
    this.engine = engine;
    this.student = student?.N === engine.N ? student : null;
    this.N = engine.N;
    this.cards = null;
    if (meaningCards) {
      this.cards = meaningCards instanceof MeaningCardIndex
        ? meaningCards
        : new MeaningCardIndex(meaningCards.meta, meaningCards.bytes);
      if (this.cards.N !== this.N) this.cards = null;
    }

    this.quality = new Float32Array(this.N);
    this.group = new Array(this.N);
    for (let i = 0; i < this.N; i++) {
      const c = engine.data.chunks[i], s = normalize(c.text);
      this.group[i] = c.book + '\u001f' + c.chapter;
      const controls = (c.text.match(/[\u202a-\u202e\u2066-\u2069]/g) || []).length;
      const isolated = (s.match(/(?:^|\s)[ء-ي](?=\s|$)/g) || []).length;
      let q = 1;
      if (controls >= 4) q -= 0.07;
      if (isolated >= 3) q -= Math.min(0.12, isolated * 0.008);
      if (c.text.length < 55) q -= 0.07;
      if (/^(?:الفصل|الجزء|فهرس|صفحه)\s*(?:\d+)?$/.test(s.trim())) q = 0.1;
      this.quality[i] = q;
    }
  }

  rank(q, { limit = 60, feedbackEnabled = true, weights = null, guideId = null, exclude = [] } = {}) {
    const a = analyze(q);
    const extra = a.allusionTerms || [];
    const text = extra.length ? q + ' ' + extra.join(' ') : q;
    if (!a.terms.length && !a.concepts.length) {
      return { analysis: a, candidates: [], mode: 'empty', reason: 'no-words' };
    }

    // Stage 1: Multi-channel recall across all N passages
    const base = this.engine.rank(text, { limit: this.N });
    const b = new Array(this.N);
    base.candidates.forEach(c => b[c.id] = c);

    const literal = this.engine.bm25(a.terms);
    const lex = rel(literal);
    const maxLex = Math.max(...literal);
    const known = a.terms.filter(x => this.engine.post.has(x));

    const sm = this.student?.score(q);
    const sem = rel(sm?.scores);
    const allSem = extra.length ? this.student?.score(text) : null;
    const semExtra = allSem ? rel(allSem.scores) : null;
    // Query-to-Meaning-Card dual matching: encode query's inferred concepts + metaphors + situations
    const thes = expandThesaurus(a.terms, 6);
    const qCardParts = [
      ...a.concepts.slice(0, 4).map(c => c.name),
      ...METAPHOR_MOTIFS.filter((_, k) => a.metaphorMask & (1 << k)).map(x => x[0]),
      ...SITUATIONS.filter((_, k) => k !== 11 && (a.situationMask & (1 << k))).slice(0, 2),
      ...thes
    ];
    const qCardText = qCardParts.join(' ');
    const semCard = qCardText && this.student ? rel(this.student.score(qCardText)?.scores) : null;

    const cardScores = this.cards ? this.cards.scoreConcepts(a) : null;
    const cardRel = cardScores ? rel(cardScores) : null;

    const clauses = a.clauses;
    const sub = clauses.map(c => rel(this.student?.score(c)?.scores));

    const exactDen = known.reduce((s, w) => s + this.engine.idf(w), 0) || 1;
    const cov = new Float32Array(this.N);
    for (const w of known) {
      const value = this.engine.idf(w) / exactDen;
      for (const [i] of this.engine.post.get(w)) cov[i] += value;
    }

    // High-precision pseudo-relevance feedback
    const seeds = [];
    if (this.student && feedbackEnabled && known.length >= 2) {
      const anchor = top(lex, 32).sort((x, y) =>
        (0.45 * lex[y] + 0.30 * cov[y] + 0.25 * (b[y]?.concept || 0)) -
        (0.45 * lex[x] + 0.30 * cov[x] + 0.25 * (b[x]?.concept || 0))
      );
      for (const i of anchor) {
        if (seeds.length >= 4) break;
        if (this.engine.data.chunks[i].excluded) continue;
        if (lex[i] < 0.60 || cov[i] < 0.42) continue;
        if (a.concepts.length >= 2 && (b[i]?.concept || 0) < 0.32) continue;
        if (seeds.some(([j]) => overlap(this.engine.docs[i], this.engine.docs[j]) > 0.5)) continue;
        seeds.push([i, lex[i] * cov[i]]);
      }
    }
    const fb = rel(this.student ? feedback(this.student, seeds) : null);
    const guide = guideId !== null && this.student ? rel(feedback(this.student, [[guideId, 1]])) : null;

    const specificCount = a.concepts.filter(c => !GENERAL_CONCEPTS.has(c.name)).length;
    const qnorm = normalize(q);
    const socialLoneliness = /وحد[هة]|وحش|عزل|وحيد|اغتراب|غرب[هة]/.test(qnorm) && /الناس|الاهل|الاصدقاء|الزحام|الجموع|من حولي|حولي/.test(qnorm);
    const isLiteraryCriticismQuery = !!(a.situationMask & (1 << 11));

    const values = new Float32Array(this.N);
    const evidence = new Array(this.N);

    for (let i = 0; i < this.N; i++) {
      const old = b[i];
      const co = old?.concept || 0;
      const st = sem?.[i] || 0;
      const stx = semExtra?.[i] ?? st;
      const lr = lex[i];
      const cv = cov[i];
      const prior = old?.score || 0;
      const mc = cardRel?.[i] || 0;
      const hasSem = !!sem;

      const w = weights || (hasSem
        ? (this.cards ? [0.32, 0.18, 0.27, 0.08, 0.08, 0.07] : [0.34, 0.19, 0.29, 0.08, 0.10, 0])
        : (this.cards ? [0, 0.30, 0.38, 0.15, 0.08, 0.09] : [0, 0.34, 0.43, 0.16, 0.07, 0]));

      const stCard = semCard?.[i] ?? st;
      const stBlended = extra.length
        ? (0.62 * st + 0.24 * stx + 0.14 * stCard)
        : (0.86 * st + 0.14 * stCard);
      let score = w[0] * stBlended
        + w[1] * lr
        + w[2] * prior
        + w[3] * cv
        + w[4] * co
        + (w[5] || 0) * mc;

      if (fb) score = 0.90 * score + 0.10 * fb[i];
      if (guide) score = 0.72 * score + 0.28 * guide[i];

      let whole = 0;
      if (sub.length >= 2 && sub.every(Boolean)) {
        const ss = sub.map(s => s[i]);
        whole = 0.65 * Math.min(...ss) + 0.35 * ss.reduce((s, x) => s + x, 0) / ss.length;
        score = 0.88 * score + 0.12 * (specificCount >= 3 && co > 0.75 ? Math.max(whole, 0.65 * co) : whole);
      }

      if (specificCount >= 3) score += 0.18 * Math.pow(co, 3);
      else if (specificCount === 2) score += 0.09 * Math.pow(co, 3);

      if (cv >= 0.66 && known.length >= 3 && lr >= 0.72) score += 0.045 * cv;
      if (a.concepts.length >= 2 && co < 0.24 && cv < 0.32 && mc < 0.28) score *= 0.85;

      if (/وحده|وحدة|وحش|عزل|وحيد|اغتراب/.test(qnorm)) {
        const txt = normalize(this.engine.data.chunks[i].text);
        if (/وحد[هة]/.test(txt) && /قصيد|الشعر|ذهن|الفكر|الامه|الامة|المجتمع|الادب|مستشرق/.test(txt) && !/عزل|وحش|وحيد|اغتراب|غرب[هة]|غريب|انفراد/.test(txt)) {
          score *= 0.58;
        }
        if (socialLoneliness) {
          const lonely = /وحد[هة]|عزل|وحش|وحيد|اغتراب|غرب[هة]|انفراد/.test(txt);
          const withPeople = /ناس|اهل|اصدقاء|جموع|زحام|الجمع|قوم|بشر/.test(txt);
          if (lonely && withPeople) score += 0.09;
          else if (!withPeople) score *= 0.84;
        }
      }

      score *= this.quality[i];
      if (this.engine.data.chunks[i].excluded) score = 0;
      values[i] = score; // Never clamp prematurely so ties cannot happen!
      evidence[i] = {
        id: i,
        score,
        semantic: sm?.scores[i] ?? null,
        coverage: cv,
        concept: co,
        card: cardScores?.[i] ?? null,
        lexical: lr,
        whole,
        latent: old?.latent ?? null,
        prior,
        seed: fb?.[i] ?? null
      };
    }

    // Stage 2: Holistic Meaning Reranker over top-160 candidates (density-normalized F1, no clamping ties)
    const topPool = top(values, 160);
    const poolSet = new Set(topPool);
    const qSitMask = a.situationMask & ~(1 << 11);

    for (const i of topPool) {
      if (this.engine.data.chunks[i].excluded) continue;
      let bonus = 0;
      let mult = 1.0;

      // 0) Holistic Multi-Facet Coherence: reward passages covering the WHOLE query (all facets + semantic + card)
      if (specificCount >= 2) {
        const co = evidence[i].concept;
        const mc = evidence[i].card || 0;
        const sv = sem?.[i] || 0;
        if (co >= 0.72 && (mc >= 0.25 || sv >= 0.50)) {
          bonus += 0.055 * co * co;
        } else if (co < 0.35 && evidence[i].coverage < 0.35) {
          mult *= 0.92;
        }
      }

      if (this.cards) {
        // 1) Figurative / Metaphor Motif F1 (rewards focused figurative alignment, avoids length bias)
        if (a.metaphorMask) {
          bonus += 0.045 * maskF1(a.metaphorMask, this.cards.metaphor[i]);
        }

        // 2) Concept-Network Structural Alignment (Antonymy, Causality, Gradation)
        if (a.antonymMask) {
          bonus += 0.042 * maskF1(a.antonymMask, this.cards.antonym[i]);
        } else if ((a.relationMask & (1 << 1)) && this.cards.antonym[i]) {
          bonus += 0.012;
        }

        if (a.causalMask) {
          bonus += 0.038 * maskF1(a.causalMask, this.cards.causal[i]);
        }

        if (a.gradationMask) {
          bonus += 0.025 * maskF1(a.gradationMask, this.cards.gradation[i]);
        }

        // 3) Rhetorical relation alignment (F1)
        if (a.relationMask) {
          bonus += 0.018 * maskF1(a.relationMask, this.cards.relation[i]);
        }

        // 4) Human situation & response-fit F1
        if (qSitMask) {
          bonus += 0.022 * maskF1(qSitMask, this.cards.situation[i] & ~(1 << 11));
        }

        // Downweight literary-criticism polemics on personal/emotional queries
        if (!isLiteraryCriticismQuery && (this.cards.situation[i] & (1 << 11))) {
          mult *= 0.88;
        }

        // Gentle aphoristic quality modulation
        mult *= 0.94 + 0.08 * this.cards.quality[i];

        // Anti-false-friend guard
        if (specificCount >= 2 && evidence[i].concept < 0.15 && (evidence[i].card || 0) < 0.15 && (sem?.[i] || 0) < 0.55) {
          mult *= 0.88;
        }
      }

      // Gentle chapter-neighbor context smoothing
      let near = 0;
      for (const j of [i - 1, i + 1]) {
        if (j >= 0 && j < this.N && this.group[j] === this.group[i]) near = Math.max(near, values[j]);
      }
      const reranked = (0.96 * values[i] + 0.04 * near + bonus) * mult;
      evidence[i].rawScore = reranked;
      evidence[i].score = reranked;
      evidence[i].rerankBonus = +bonus.toFixed(4);
    }

    for (let i = 0; i < this.N; i++) {
      if (!poolSet.has(i)) {
        evidence[i].rawScore = values[i] * 0.92;
        evidence[i].score = evidence[i].rawScore;
      }
    }

    evidence.sort((x, y) => y.rawScore - x.rawScore || x.id - y.id);
    // Normalize display score smoothly into [0, 1] without distorting top ordering
    const maxRaw = evidence[0]?.rawScore || 1;
    if (maxRaw > 1.0) {
      for (const e of evidence) e.score = clamp(e.rawScore / maxRaw);
    } else {
      for (const e of evidence) e.score = clamp(e.rawScore);
    }

    const peak = evidence[0];
    const hasEvidence = known.length || a.concepts.length || extra.length;
    if (!hasEvidence && (!sm || sm.max < 0.48 || sm.strength < 0.24)) {
      return { analysis: a, candidates: [], mode: 'empty', reason: 'weak-query' };
    }

    return {
      analysis: { ...a, aliases: extra, facets: a.concepts },
      candidates: evidence.filter(c => !this.engine.data.chunks[c.id].excluded && !exclude.includes(c.id) && c.id !== guideId).slice(0, limit),
      mode: this.student ? 'student-hybrid' : 'latent-hybrid',
      diagnostics: {
        learnedPeak: sm?.max ?? null,
        learnedStrength: sm?.strength ?? null,
        seedCount: seeds.length,
        knownWords: known.length,
        bm25Peak: maxLex,
        meaningCards: !!this.cards,
        peak: peak?.score ?? 0
      }
    };
  }

  select(ranked, count = 5) {
    const first = ranked.candidates[0];
    if (!first || first.score < 0.20) return [];
    const eligible = ranked.candidates.filter(c =>
      c.score >= Math.max(0.20, first.score * 0.72) &&
      (c.coverage > 0.08 || c.concept > 0.16 || (c.card !== null && c.card > 0.20) || (c.semantic !== null && c.semantic > 0.45))
    );
    const selected = [];
    for (const c of eligible) {
      if (selected.length >= count) break;
      if (selected.some(x => {
        const jac = overlap(this.engine.docs[x.id], this.engine.docs[c.id]);
        if (jac > 0.55) return true;
        let d = 0;
        const V = this.engine.v, D = this.engine.D;
        for (let k = 0; k < D; k++) d += V[x.id * D + k] * V[c.id * D + k] / 16129;
        return d > 0.95;
      })) continue;
      if (selected.filter(x => this.group[x.id] === this.group[c.id]).length >= 2) continue;
      selected.push(c);
    }
    return selected;
  }
}
