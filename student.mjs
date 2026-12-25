// Local contrastive literary semantic student. Matches tools/train-contrastive-student.py exactly.
import { normalize } from './rafii-network.mjs';

const STOP = new Set(
  'من في علي الي عن مع بين عند حتي بعد قبل منذ خلال تحت فوق هذا هذه ذلك تلك الذي التي الذين اللاتي ما ان كان كانت يكون تكون قد كما كل بعض هو هي هم هن انا انت نحن ثم او ام و ف ب ك ل يا اذا حين هنا هناك له لها لهم فيه فيها منه منها عليه عليها اليه اليها به بها انما اي ايضا لماذا كيف هل ماذا عندما اريد اشعر شعور كثير الكثير ياتري ربما احيانا وقت'.split(' ')
);
const REL = new Set('لا لم لن ليس ليست غير دون بل لكن ولكن رغم لان كلما لو لولا مهما'.split(' '));
const DEFINITE_KEEP = new Set(['بعد', 'قرب', 'كل', 'غير', 'بين', 'فوق', 'تحت', 'قبل']);
const PROTECTED = new Set([
  'يعقوب', 'يوسف', 'ايوب', 'يونس', 'موسي', 'عيسي', 'ادم', 'حواء', 'نوح',
  'ابراهيم', 'سليمان', 'داود', 'جبريل', 'قيس', 'ليلي', 'المتنبي', 'الجاحظ',
  'المعري', 'ابليس', 'فرعون', 'قارون', 'الام', 'الاب', 'الوفي', 'الله',
  'مهما', 'كيفما', 'اينما', 'حيثما', 'طالما', 'انما', 'كلما', 'ربما', 'بينما'
]);

export function studentTokens(s) {
  const rs = [];
  for (let w of normalize(s).match(/[ء-ي]+/g) || []) {
    if (w.length < 2 || STOP.has(w)) continue;
    if (/^[وفبكل]/.test(w) && PROTECTED.has(w.slice(1))) {
      w = w.slice(1);
    } else if (!PROTECTED.has(w)) {
      const m = w.match(/^(?:وال|فال|بال|كال|لل|ال)(.{2,})$/);
      if (m) {
        w = DEFINITE_KEEP.has(m[1]) ? 'ال' + m[1] : m[1];
      } else if (/^س[يتنا].{3,}$/.test(w)) {
        w = w.slice(1);
      }
      if (!PROTECTED.has(w) && w.length >= 5) {
        const cand = w.replace(/(?:هما|كم|كن|هم|هن|نا|ها|يه|ات|ون|ين)$/, '');
        if (cand.length >= 3) w = cand;
      }
    }
    if (w.length >= 2 && !STOP.has(w)) rs.push(w);
    if (rs.length >= 200) break;
  }
  return rs;
}

export function fnv1a(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function featureMap(tokens, H) {
  const f = new Map();
  function add(s, v) {
    const h = fnv1a(s), i = h & (H - 1);
    f.set(i, (f.get(i) || 0) + (h & 0x80000000 ? -v : v));
  }
  let prev = null;
  for (const w of tokens) {
    add('w:' + w, REL.has(w) ? 0.95 : 1.7);
    const p = '^' + w + '$';
    for (const n of [3, 4]) {
      for (let i = 0; i <= p.length - n; i++) add('c:' + p.slice(i, i + n), n === 3 ? 0.6 : 0.8);
    }
    if (prev) add('b:' + prev + ' ' + w, 0.95);
    prev = w;
  }
  return f;
}

export class RafiiStudent {
  constructor(meta, docBytes) {
    if (meta.version !== 1 || meta.features < 2 || (meta.features & (meta.features - 1)) !== 0 || meta.dimensions < 1 || meta.documents < 1) {
      throw Error('Invalid student metadata');
    }
    this.H = meta.features;
    this.D = meta.dimensions;
    this.N = meta.documents;
    this.idf = Float32Array.from(meta.feature_idf);
    this.scale = Float32Array.from(meta.scale);
    this.w = new Int8Array(Uint8Array.from(atob(meta.weights), c => c.charCodeAt(0)).buffer);
    this.docs = new Int8Array(docBytes);
    if (this.idf.length !== this.H || this.scale.length !== this.D || this.w.length !== this.H * this.D || this.docs.length !== this.N * this.D) {
      throw Error('Student model size mismatch');
    }
  }
  encode(q) {
    const ws = studentTokens(q);
    const f = featureMap(ws, this.H);
    const a = new Float32Array(this.D);
    let norm = 0;
    for (const [i, v] of f) {
      if (Math.abs(v) < 1e-6) continue;
      const z = Math.sign(v) * Math.log1p(Math.abs(v)) * this.idf[i];
      norm += z * z;
      for (let j = 0; j < this.D; j++) a[j] += z * this.w[i * this.D + j] * this.scale[j];
    }
    if (norm <= 1e-8) return null;
    norm = Math.sqrt(norm);
    let size = 0;
    for (let j = 0; j < this.D; j++) {
      a[j] /= norm;
      size += a[j] * a[j];
    }
    size = Math.sqrt(size);
    if (size < 1e-8) return null;
    for (let j = 0; j < this.D; j++) a[j] /= size;
    return { vector: a, strength: size, tokens: ws.length };
  }
  attachAnchors(meta, bytes) {
    if (meta.version !== 1 || meta.dimensions !== this.D || meta.documents !== this.N || meta.record_bytes !== this.D + 3 || bytes.byteLength !== meta.anchors * meta.record_bytes) {
      throw Error('Anchor index mismatch');
    }
    const dv = new DataView(bytes), raw = new Int8Array(bytes);
    this.anchorIds = new Uint16Array(meta.anchors);
    this.anchorQuality = new Float32Array(meta.anchors);
    this.anchorDocs = new Int8Array(meta.anchors * this.D);
    for (let i = 0; i < meta.anchors; i++) {
      const pos = i * meta.record_bytes, id = dv.getUint16(pos, true);
      if (id >= this.N) throw Error('Invalid anchor ID');
      this.anchorIds[i] = id;
      this.anchorQuality[i] = dv.getUint8(pos + 2) / 255;
      this.anchorDocs.set(raw.subarray(pos + 3, pos + 3 + this.D), i * this.D);
    }
  }
  score(q) {
    const rep = this.encode(q);
    if (!rep) return null;
    const a = rep.vector, scores = new Float32Array(this.N);
    let max = -1;
    for (let i = 0; i < this.N; i++) {
      let v = 0;
      for (let j = 0; j < this.D; j++) v += a[j] * this.docs[i * this.D + j] / 127;
      scores[i] = v;
      if (v > max) max = v;
    }
    if (this.anchorIds) {
      const base = scores.slice();
      for (let i = 0; i < this.anchorIds.length; i++) {
        const id = this.anchorIds[i];
        let v = 0;
        for (let j = 0; j < this.D; j++) v += a[j] * this.anchorDocs[i * this.D + j] / 127;
        const quality = this.anchorQuality[i];
        const candidate = (0.72 + 0.16 * quality) * v + (0.28 - 0.16 * quality) * base[id] - 0.025 * (1 - quality);
        if (candidate > scores[id]) scores[id] = candidate;
      }
      max = -1;
      for (const v of scores) if (v > max) max = v;
    }
    return { scores, max, strength: rep.strength, tokens: rep.tokens };
  }
}
