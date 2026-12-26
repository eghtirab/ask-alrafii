import {combine} from "./facets.mjs";
import facetIndex from "./facets-index.mjs";
import {situation} from './phrase.mjs';
// Offline two-stage Proposition-Level Semantic Retriever (v5) with:
// - Structured Proposition Representation (PropositionIndex + analyzeProposition)
// - Meaning Cards & Al-Rafii Concept Network (antonymy, causality, gradation)
// - Capped & Meaning-Gated BM25 (keywords alone can NEVER top results)
// - Explicit Hard Penalties (negation flip, role reversal, causal inversion, polemic mismatch, keyword trap)
// - Stage-2 Proposition-to-Proposition Reranker + Optional Debug Breakdown.
// Zero external APIs, 100% in-browser.

import { analyze, normalize } from './engine.mjs';
import {
  ANTONYM_PAIRS, CAUSAL_EDGES, GRADATION_CHAINS,
  METAPHOR_MOTIFS, SITUATIONS,
  popcount32, expandThesaurus
} from './rafii-network.mjs';
import {
  analyzeProposition, PropositionIndex, stripHonorifics,
  SPEECH_ACTS, PROP_FRAMES, PROP_METAPHORS, RESPONSE_TYPES
} from './proposition-engine.mjs';
import { studentTokens, fnv1a } from './student.mjs';

// Compact hashed TF-IDF index over offline LLM-distilled propositions +
// paraphrases (plain-language meaning of every span). Query text is compared
// directly with that meaning text: visitor wording matches paraphrase wording
// even when it shares no word with al-Rafi'i's original. Zero runtime API.
export class DistilledIndex {
  constructor(meta, bytes) {
    if (!meta || meta.version !== 1 || bytes.byteLength !== meta.features + meta.documents * meta.topk * 3) {
      throw Error('Invalid distilled index');
    }
    this.N = meta.documents;
    this.H = meta.features;
    this.topk = meta.topk;
    this.bytes = new Uint8Array(bytes);
    this.idf = Float32Array.from(this.bytes.subarray(0, this.H), v => v / 255);
  }

  score(q) {
    const toks = studentTokens(q);
    const qf = new Map();
    let prev = null;
    for (const w of toks) {
      const i = fnv1a('w:' + w) & (this.H - 1);
      qf.set(i, (qf.get(i) || 0) + 1);
      if (prev) {
        const j = fnv1a('b:' + prev + ' ' + w) & (this.H - 1);
        qf.set(j, (qf.get(j) || 0) + 0.6);
      }
      prev = w;
    }
    let norm = 0;
    for (const [i, tf] of qf) {
      const w = (1 + Math.log(tf)) * this.idf[i];
      qf.set(i, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    const scores = new Float32Array(this.N);
    const b = this.bytes;
    for (let d = 0; d < this.N; d++) {
      let off = this.H + d * this.topk * 3, acc = 0;
      for (let k = 0; k < this.topk; k++, off += 3) {
        const w = b[off + 2];
        if (!w) continue;
        const qw = qf.get(b[off] | (b[off + 1] << 8));
        if (qw) acc += qw * w / 255;
      }
      scores[d] = acc / norm;
    }
    return scores;
  }
}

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
  constructor(engine, student = null, meaningCards = null, propositions = null, distilled = null) {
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
    this.props = null;
    if (propositions) {
      this.props = propositions instanceof PropositionIndex
        ? propositions
        : new PropositionIndex(propositions.meta, propositions.bytes);
      if (this.props.N !== this.N) this.props = null;
    }
    this.distilled = null;
    this.distilledWeight = 0.10;
    if (distilled) {
      this.distilled = distilled instanceof DistilledIndex
        ? distilled
        : new DistilledIndex(distilled.meta, distilled.bytes);
      if (this.distilled.N !== this.N) this.distilled = null;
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

  rank(q, { limit = 60, nominate = false, feedbackEnabled = true, weights = null, guideId = null, exclude = [], debug = false } = {}) {
    const a = analyze(q);
    const qProp = analyzeProposition(q, { concepts: a.concepts });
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

    // Proposition + Meaning-Card + Thesaurus dual matching (enables zero-keyword semantic recall!)
    const thes = expandThesaurus(a.terms, 8);
    const propFrameName = qProp.frameId !== 255 ? PROP_FRAMES[qProp.frameId]?.name : '';
    const propMetTargets = PROP_METAPHORS
      .filter((_, k) => qProp.metaphorMask & (1 << k))
      .map(x => x.targetConcept);
    const qCardParts = [
      propFrameName,
      SPEECH_ACTS[qProp.speechAct],
      ...a.concepts.slice(0, 4).map(c => c.name),
      ...propMetTargets,
      ...METAPHOR_MOTIFS.filter((_, k) => a.metaphorMask & (1 << k)).map(x => x[0]),
      ...SITUATIONS.filter((_, k) => k !== 11 && (a.situationMask & (1 << k))).slice(0, 2),
      ...thes
    ].filter(Boolean);
    const qCardText = qCardParts.join(' ');
    const semCard = qCardText && this.student ? rel(this.student.score(qCardText)?.scores) : null;

    const cardScores = this.cards ? this.cards.scoreConcepts(a) : null;
    const cardRel = cardScores ? rel(cardScores) : null;
    const distRel = this.distilled ? rel(this.distilled.score(q)) : null;

    const clauses = a.clauses;
    const sub = clauses.map(c => rel(this.student?.score(c)?.scores));

    const exactDen = known.reduce((s, w) => s + this.engine.idf(w), 0) || 1;
    const cov = new Float32Array(this.N);
    for (const w of known) {
      const value = this.engine.idf(w) / exactDen;
      for (const [i] of this.engine.post.get(w)) cov[i] += value;
    }

    // High-precision pseudo-relevance feedback (strictly excluding polemics for personal queries)
    const seeds = [];
    const qIsPolemic = !!(qProp.roles & (1 << 14));
    if (this.student && feedbackEnabled && known.length >= 2) {
      const anchor = top(lex, 32).sort((x, y) =>
        (0.40 * lex[y] + 0.30 * cov[y] + 0.30 * (b[y]?.concept || 0)) -
        (0.40 * lex[x] + 0.30 * cov[x] + 0.30 * (b[x]?.concept || 0))
      );
      for (const i of anchor) {
        if (seeds.length >= 4) break;
        if (this.engine.data.chunks[i].excluded) continue;
        if (!qIsPolemic && this.props && (this.props.roles[i] & (1 << 14))) continue;
        if (lex[i] < 0.62 || cov[i] < 0.44) continue;
        if (a.concepts.length >= 2 && (b[i]?.concept || 0) < 0.35) continue;
        if (seeds.some(([j]) => overlap(this.engine.docs[i], this.engine.docs[j]) > 0.5)) continue;
        seeds.push([i, lex[i] * cov[i]]);
      }
    }
    const fb = rel(this.student ? feedback(this.student, seeds) : null);
    const guide = guideId !== null && this.student ? rel(feedback(this.student, [[guideId, 1]])) : null;

    const specificCount = a.concepts.filter(c => !GENERAL_CONCEPTS.has(c.name)).length;
    const qnorm = normalize(q);
    const socialLoneliness = /وحد[هة]|وحش|عزل|وحيد|اغتراب|غرب[هة]/.test(qnorm) && /الناس|الاهل|الاصدقاء|الزحام|الجموع|من حولي|حولي/.test(qnorm);
    const queryHasSalamNotHonorific = /(?:^|\s)سلام(?:ا|\s|$)/.test(qnorm) && !/عليه\s+(?:الصلا[ةه]\s+و)?السلام/.test(qnorm);

    const values = new Float32Array(this.N);
    const evidence = new Array(this.N);

    for (let i = 0; i < this.N; i++) {
      const old = b[i];
      const co = old?.concept || 0;
      const st = sem?.[i] || 0;
      const stx = semExtra?.[i] ?? st;
      const stCard = semCard?.[i] ?? st;
      const lr = lex[i];
      const cv = cov[i];
      const prior = old?.score || 0;
      const mc = cardRel?.[i] || 0;
      const ds = distRel?.[i] || 0;
      const hasSem = !!sem;

      // Blend direct semantic + allusion + proposition-card/thesaurus semantic (boosts zero-keyword recall!)
      const stBlended = extra.length
        ? (0.54 * st + 0.24 * stx + 0.22 * stCard)
        : (0.78 * st + 0.22 * stCard);

      // Meaning-gated & capped BM25: keywords alone can NEVER lift an unrelated passage!
      const meaningSupport = Math.max(stBlended, co, mc, ds);
      const lexGate = meaningSupport < 0.32 ? (meaningSupport / 0.32) : 1.0;
      const cappedLex = Math.min(0.14, 0.14 * lr * lexGate);

      const w = weights || (hasSem
        ? (this.cards ? [0.36, 0.25, 0.07, 0.09, 0.09] : [0.40, 0.27, 0.07, 0.12, 0])
        : (this.cards ? [0, 0.38, 0.14, 0.12, 0.14] : [0, 0.44, 0.16, 0.14, 0]));

      let score = w[0] * stBlended
        + cappedLex
        + w[1] * prior
        + w[2] * cv * lexGate
        + w[3] * co
        + (w[4] || 0) * mc
        + (distRel ? this.distilledWeight * ds : 0);

      if (fb) score = 0.91 * score + 0.09 * fb[i];
      if (guide) score = 0.72 * score + 0.28 * guide[i];

      let whole = 0;
      if (sub.length >= 2 && sub.every(Boolean)) {
        const ss = sub.map(s => s[i]);
        whole = 0.65 * Math.min(...ss) + 0.35 * ss.reduce((s, x) => s + x, 0) / ss.length;
        score = 0.88 * score + 0.12 * (specificCount >= 3 && co > 0.75 ? Math.max(whole, 0.65 * co) : whole);
      }

      if (specificCount >= 3) score += 0.16 * Math.pow(co, 3);
      else if (specificCount === 2) score += 0.08 * Math.pow(co, 3);

      if (a.concepts.length >= 2 && co < 0.22 && cv < 0.30 && mc < 0.25 && stCard < 0.50) score *= 0.85;

      // Fast Stage-1 polemic suppression so genuine personal quotes enter top-180 pool!
      if (!qIsPolemic && this.props && (this.props.roles[i] & (1 << 14))) {
        score *= 0.76;
      }

      if (/وحده|وحدة|وحش|عزل|وحيد|اغتراب/.test(qnorm)) {
        const txt = normalize(this.engine.data.chunks[i].text);
        if (/وحد[هة]/.test(txt) && /قصيد|الشعر|ذهن|الفكر|الامه|الامة|المجتمع|الادب|مستشرق/.test(txt) && !/عزل|وحش|وحيد|اغتراب|غرب[هة]|غريب|انفراد/.test(txt)) {
          score *= 0.52;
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
      values[i] = score;
      evidence[i] = {
        id: i,
        score,
        semantic: sm?.scores[i] ?? null,
        stBlended,
        cappedLex,
        coverage: cv,
        concept: co,
        card: cardScores?.[i] ?? null,
        distilled: ds,
        lexical: lr,
        whole,
        latent: old?.latent ?? null,
        prior,
        seed: fb?.[i] ?? null
      };
    }

    // Stage 2: Proposition-to-Proposition Reranker over top-180 candidates with Explicit Hard Penalties
    const topPool = top(values, 180);
    const rescued = new Set();
    if (nominate && guideId === null) {
      const blocked = new Set(exclude);
      const phrase = this.phrases?.score(q);
      const expansion = this.phrases && situation(qnorm);
      if(expansion){
        const contextual=this.phrases.score(expansion);
        let peak=0;
        for(const v of contextual)peak=Math.max(peak,v);
        if(peak>.18)for(let i=0;i<this.N;i++){
          const confidence=contextual[i]/peak;
          if(confidence>=.55)phrase[i]=Math.max(phrase[i],confidence);
        }
      }
      const signals=this.bridge?.score(q,this.engine.data.chunks);
      const learned=rel(signals?.out),topic=rel(signals?.topic),interpretation=rel(signals?.interpretation);
      const themes=rel(this.topics?.score(q));
      const active = evidence.filter(c=>!this.engine.data.chunks[c.id].excluded && !blocked.has(c.id));
      for(const c of active){c.phrase=phrase?.[c.id]||0;c.bridge=learned?.[c.id]||0;c.themes=themes?.[c.id]||0;c.topic=topic?.[c.id]||0;c.interpretation=interpretation?.[c.id]||0}
      // Rank before applying any blended cutoff. Avoid tie floods for broad concepts.
      for(const [key,weight] of [['themes',.6],['bridge',1.65],['distilled',1.25],['phrase',1.15],['stBlended',1],['lexical',.85],['card',.8],['concept',.65]]){
        const list=[];
        for(const c of active){
          const x=c[key];
          if(!(x>0))continue;
          if(list.length===60 && x<list[59][key])continue;
          let lo=0,hi=list.length;
          while(lo<hi){
            const mid=(lo+hi)>>>1,b=list[mid];
            if(x>b[key]||(x===b[key]&&c.score>b.score))hi=mid;
            else lo=mid+1;
          }
          if(lo<60){list.splice(lo,0,c);if(list.length>60)list.pop()}
        }
        for(let j=0;j<Math.min(60,list.length);j++){
          const c=list[j];
          if(j<40&&['bridge','themes','distilled','stBlended','lexical','phrase'].includes(key)){
            c.agree=(c.agree||0)+weight*14/(14+j);
            c.votes=(c.votes||0)+1;
          }
          if(c[key]<(key==="bridge"?.26:.5)*list[0][key])continue;
          if(j<3&&key==='bridge')c.leader=true;
          if(j<12&&['lexical','phrase','distilled'].includes(key))c.corrob=true;
          c.fusion=(c.fusion||0)+weight*12/(12+j);
          if(j<(key==='bridge'?24:12)) rescued.add(c.id);
        }
      }
      for(const c of active){
        const length=this.engine.data.chunks[c.id].text.length;
        c.agree=(c.agree||0)*Math.sqrt(c.votes||0)/Math.pow(Math.max(1,length/330),.36);
      }
      for(const c of active.sort((a,b)=>b.agree-a.agree).slice(0,45))if(c.votes>=2)rescued.add(c.id);
      // Extend the review union with two complementary views, independent of raw score.
      for(const key of ['topic','interpretation']){
        const leaders=active.slice().sort((a,b)=>b[key]-a[key]||b.score-a.score);
        for(const c of leaders.slice(0,12)){
          if(c[key]<.20 || c.bridge<.10)continue;
          c.alternative=Math.max(c.alternative||0,c[key]);
          rescued.add(c.id)
        }
      }
      // Reserve a single place for unusually strong paired evidence.
      const [lead,second]=combine(facetIndex,q);
      if(lead && lead.score>=200 && lead.score>(second?.score||0) && !blocked.has(lead.id) && !this.engine.data.chunks[lead.id].excluded){
        evidence[lead.id].motif=true;
        rescued.add(lead.id);
      }
      const initial=new Set(topPool);
      for(const i of rescued)if(!initial.has(i))topPool.push(i);
    }
    const poolSet = new Set(topPool);
    const qSitMask = a.situationMask & ~(1 << 11);

    for (const i of topPool) {
      if (this.engine.data.chunks[i].excluded) continue;
      let bonus = 0;
      let hardPenalty = 0;
      let mult = 1.0;

      // Proposition comparison
      const cmp = this.props ? this.props.compare(qProp, i) : null;
      let keywordTrapPen = 0;
      let honorificPen = 0;

      if (cmp) {
        bonus += 0.062 * cmp.propScore;
        bonus += 0.028 * cmp.relScore;
        bonus += 0.028 * cmp.stanceScore;
        bonus += 0.025 * cmp.roleScore;
        bonus += 0.035 * cmp.metaphorScore;
        bonus += 0.026 * cmp.responseScore;

        hardPenalty += cmp.penalties.total;

        // Explicit Keyword-Trap Penalty: high lexical overlap WITHOUT proposition/meaning alignment!
        if (evidence[i].lexical >= 0.65 && cmp.propScore < 0.20 && evidence[i].concept < 0.28 && (sem?.[i] || 0) < 0.58) {
          keywordTrapPen = 0.16;
          hardPenalty += keywordTrapPen;
        }

        // Honorific false-hit guard (e.g. "عليه السلام" hijacking "سلام")
        if (queryHasSalamNotHonorific) {
          const rawTxt = this.engine.data.chunks[i].text;
          if (/عليه(?:ما|م)?\s+(?:الصلا[ةه]\s+و)?السلام/.test(rawTxt) && !/(?:^|\s)سلام/.test(stripHonorifics(rawTxt))) {
            honorificPen = 0.24;
            hardPenalty += honorificPen;
          }
        }

        // Complete proposition unit modulation (prefers self-contained complete thoughts)
        mult *= 0.95 + 0.07 * cmp.completeness;
      }

      // Holistic Multi-Facet Coherence from Meaning Cards & Concept Network
      if (specificCount >= 2) {
        const co = evidence[i].concept;
        const mc = evidence[i].card || 0;
        const sv = sem?.[i] || 0;
        if (co >= 0.72 && (mc >= 0.25 || sv >= 0.50)) {
          bonus += 0.048 * co * co;
        } else if (co < 0.35 && evidence[i].coverage < 0.35 && (cmp?.propScore || 0) < 0.35) {
          mult *= 0.92;
        }
      }

      if (this.cards) {
        if (a.metaphorMask) bonus += 0.032 * maskF1(a.metaphorMask, this.cards.metaphor[i]);
        if (a.antonymMask) bonus += 0.035 * maskF1(a.antonymMask, this.cards.antonym[i]);
        if (a.causalMask) bonus += 0.032 * maskF1(a.causalMask, this.cards.causal[i]);
        if (a.gradationMask) bonus += 0.022 * maskF1(a.gradationMask, this.cards.gradation[i]);
        if (qSitMask) bonus += 0.018 * maskF1(qSitMask, this.cards.situation[i] & ~(1 << 11));
        mult *= 0.95 + 0.07 * this.cards.quality[i];
      }

      // Gentle chapter-neighbor context smoothing
      let near = 0;
      for (const j of [i - 1, i + 1]) {
        if (j >= 0 && j < this.N && this.group[j] === this.group[i]) near = Math.max(near, values[j]);
      }

      const reranked = Math.max(0.001, (0.96 * values[i] + 0.04 * near + bonus - hardPenalty) * mult);
      evidence[i].rawScore = reranked;
      // Rescue only for the final pool. Keep the original ranking penalty.
      evidence[i].rescue = !!((evidence[i].motif && !honorificPen && !cmp?.penalties.polemic) || evidence[i].leader && evidence[i].corrob && !honorificPen && (!cmp?.penalties.polemic || evidence[i].bridge>.95));
      evidence[i].blocked = hardPenalty >= .15;
      if(nominate && !evidence[i].blocked) evidence[i].rawScore += .032*(evidence[i].fusion||0)+.012*(evidence[i].agree||0);
      evidence[i].score = reranked;
      evidence[i].rerankBonus = +bonus.toFixed(4);

      if (debug && cmp) {
        evidence[i].breakdown = {
          proposition: +(0.36 * evidence[i].stBlended + 0.062 * cmp.propScore).toFixed(3),
          relation: +(0.028 * cmp.relScore).toFixed(3),
          stanceNegation: +(0.028 * cmp.stanceScore).toFixed(3),
          roles: +(0.025 * cmp.roleScore).toFixed(3),
          metaphor: +(0.035 * cmp.metaphorScore).toFixed(3),
          responseFit: +(0.026 * cmp.responseScore).toFixed(3),
          completeness: +cmp.completeness.toFixed(3),
          lexicalCapped: +evidence[i].cappedLex.toFixed(3),
          penalties: {
            ...cmp.penalties,
            keywordTrap: +keywordTrapPen.toFixed(3),
            honorific: +honorificPen.toFixed(3),
            total: +hardPenalty.toFixed(3)
          }
        };
      }
    }

    for (let i = 0; i < this.N; i++) {
      if (!poolSet.has(i)) {
        evidence[i].rawScore = values[i] * 0.90;
        evidence[i].score = evidence[i].rawScore;
      }
    }

    evidence.sort((x, y) => y.rawScore - x.rawScore || x.id - y.id);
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

    const available=evidence.filter(c=>!this.engine.data.chunks[c.id].excluded && !exclude.includes(c.id) && c.id!==guideId);
    const shortlist=available.slice(0,limit);
    if(nominate && limit>=100 && rescued.size){
      const keep=new Set(available.slice(0,100).map(c=>c.id));
      for(const c of available)if(keep.size<limit && c.rescue)keep.add(c.id);
      for(const c of available)if(keep.size<limit && c.alternative && !c.blocked)keep.add(c.id);
      for(const c of available)if(keep.size<limit && rescued.has(c.id)&&!c.blocked)keep.add(c.id);
      for(const c of available){if(keep.size>=limit)break;keep.add(c.id)}
      shortlist.splice(0,shortlist.length,...available.filter(c=>keep.has(c.id)));
    }
    return {
      analysis: {
        ...a,
        aliases: extra,
        facets: a.concepts,
        proposition: {
          frame: qProp.frameId !== 255 ? PROP_FRAMES[qProp.frameId]?.name : null,
          speechAct: SPEECH_ACTS[qProp.speechAct],
          seeks: RESPONSE_TYPES.filter((_, k) => qProp.seeks & (1 << k)),
          polemicQuery: qIsPolemic
        }
      },
      candidates: shortlist,
      mode: this.student ? 'student-hybrid' : 'latent-hybrid',
      diagnostics: {
        learnedPeak: sm?.max ?? null,
        learnedStrength: sm?.strength ?? null,
        seedCount: seeds.length,
        knownWords: known.length,
        bm25Peak: maxLex,
        meaningCards: !!this.cards,
        propositions: !!this.props,
        peak: peak?.score ?? 0
      }
    };
  }

  select(ranked, count = 5) {
    const first = ranked.candidates[0];
    if (!first || first.score < 0.18) return [];
    const eligible = ranked.candidates.filter(c =>
      c.score >= Math.max(0.18, first.score * 0.70) &&
      (c.coverage > 0.06 || c.concept > 0.14 || (c.card !== null && c.card > 0.18) || (c.semantic !== null && c.semantic > 0.42))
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
