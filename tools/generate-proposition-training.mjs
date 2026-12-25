// Generates ~38,000 offline proposition-level training triplets (query, pos, hard_negs)
// with Zero-Keyword Paraphrases, Light Colloquial Arabic, Metaphor<->Abstract reframing,
// and Mined Keyword-Trap Hard Negatives. Strictly isolated from blind-benchmark-100.json,
// independent-hard-benchmark.json, and diagnostic5.
import fs from 'fs';
import { applyFullCorpus } from '../full-corpus.mjs';
import { analyze, normalize, tokens } from '../engine.mjs';
import {
  RAFII_CONCEPTS, ARABIC_THESAURUS, expandThesaurus, safeVariants
} from '../rafii-network.mjs';
import {
  analyzeProposition, PROP_FRAMES, PROP_METAPHORS, SPEECH_ACTS,
  STANCE_BITS, REL_BITS, ROLE_BITS
} from '../proposition-engine.mjs';

const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const m = json('full-corpus/index.json');
const data = applyFullCorpus(m, m.files.map(f => json('full-corpus/' + f.path)));
const N = data.chunks.length;

// Strict isolation: collect all forbidden benchmark/diagnostic query strings
const forbiddenQueries = new Set();
for (const f of ['tools/blind-benchmark-100.json', 'tools/independent-hard-benchmark.json']) {
  if (!fs.existsSync(f)) continue;
  const obj = json(f);
  for (const c of (obj.cases || [])) forbiddenQueries.add(normalize(c.query));
  for (const d of (obj.diagnostic5 || [])) forbiddenQueries.add(normalize(d.query));
}

// Deterministic PRNG
let seed = 20261225;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const pick = arr => arr[Math.floor(rand() * arr.length)];

// Pre-analyze all passages + build inverted index for fast hard-negative mining
console.log('Analyzing propositions and building inverted index for hard-negative mining...');
const props = new Array(N);
const analyses = new Array(N);
const docWords = new Array(N);
const inv = new Map();

for (let i = 0; i < N; i++) {
  const c = data.chunks[i];
  if (c.excluded) continue;
  const a = analyze(c.text);
  const p = analyzeProposition(c.text, { book: c.book, chapter: c.chapter, kind: c.kind, concepts: a.concepts });
  analyses[i] = a;
  props[i] = p;
  const wset = new Set(a.terms.filter(w => w.length >= 3));
  docWords[i] = wset;
  for (const w of wset) {
    let list = inv.get(w);
    if (!list) { list = []; inv.set(w, list); }
    if (list.length < 220) list.push(i);
  }
}

// Mine keyword-trap hard negatives for passage i:
// High shared surface words, but DIFFERENT polemic flag / frame / speechAct / negation!
function mineHardNegatives(i, k = 2) {
  const p = props[i];
  const wset = docWords[i];
  if (!p || !wset || !wset.size) return [];
  const counts = new Map();
  for (const w of wset) {
    const list = inv.get(w);
    if (!list || list.length > 180) continue;
    for (const j of list) {
      if (j === i) continue;
      counts.set(j, (counts.get(j) || 0) + 1);
    }
  }
  const scored = [];
  const iPol = !!(p.roles & ROLE_BITS.POLEMIC_CRITICISM);
  for (const [j, shared] of counts.entries()) {
    if (shared < 2) continue;
    const pj = props[j];
    if (!pj) continue;
    // Must be a genuine semantic mismatch (different chapter AND different proposition signal)
    if (data.chunks[j].chapterKey === data.chunks[i].chapterKey) continue;
    let trapScore = shared;
    const jPol = !!(pj.roles & ROLE_BITS.POLEMIC_CRITICISM);
    if (iPol !== jPol) trapScore += 4.0; // Ideal polemic vs personal keyword trap!
    if (p.frameId !== 255 && pj.frameId !== p.frameId) trapScore += 2.5;
    if (p.negConcept !== 255 && pj.negConcept !== p.negConcept) trapScore += 1.8;
    if (p.speechAct !== pj.speechAct) trapScore += 1.2;
    scored.push([j, trapScore]);
  }
  scored.sort((a, b) => b[1] - a[1]);
  return scored.slice(0, k).map(x => x[0]);
}

// General Arabic paraphrase templates (literary + light colloquial + speech-act specific)
const COLLOQUIAL_BY_FRAME = {
  0: ['أحس إن الشك والقلق يهددون ثباتي ومحتاج أتمسك بيقيني', 'كيف أثبت قلبي بالإيمان وقت الاضطراب والحيرة؟', 'الإيمان الصادق هو المرساة التي تحمي النفس من القلق'],
  1: ['طول الغياب يوجع القلب لكن عندي أمل كبير إننا نرجع نلتقي', 'الحنين بعد الفراق لا يموت بل يظل ينتظر لحظة الوصال', 'مهما طال البعد يبقى الشوق حياً في الصدر'],
  2: ['الناس لا يعرفون قيمة من يحبون إلا بعد أن يفقدوهم', 'لا تنتظر رحيل الأحباب حتى تكتشف كم كانوا غالين عليك', 'الندم بعد الفقد لا يعيد من غاب'],
  3: ['قررت أمضي في طريقي بكرامة ومن غير ما ألتفت ورائي', 'الوداع الهادئ بكرامة أرحم من التعلق المهين', 'اترك ما يؤذيك وامضِ بسلام دون رجوع للخلف'],
  4: ['أسأل الله أن يحفظك ويعافيك من كل سوء ومكروه', 'دعاء بالسلامة والوقاية من البلاء والأذى', 'اللهم سلمنا من المحن والهموم'],
  5: ['الوجع والمحن تصقل الروح وتجعل الإنسان أقوى وأعمق', 'الألم ليس عذاباً فارغاً بل تربية ترفع النفس وتنضجها', 'من رحم الشدة والمعاناة يولد النضج والحكمة'],
  6: ['أشعر بغربة شديدة ووحدة حتى وأنا وسط الزحام والناس', 'الناس حولي كثير لكني أحس إني غريب عنهم وحدي', 'الوحشة الروحية أصعب من العزلة الجسدية'],
  7: ['الفلوس والمال مش هما اللي يجيبوا السعادة الحقيقية للإنسان', 'الثروة ليست في الذهب والدراهم بل في غنى النفس والكرامة', 'كم من غني يعيش تعيساً وكم من فقير يملك راحة البال'],
  8: ['الجمال الحقيقي في الروح والأخلاق مش مجرد شكل ومظهر خارجي', 'حسن النفس يضيء كل ما حول الإنسان ويجعل الحياة أجمل', 'جمال الباطن يبقى حين يذبل جمال الجسد'],
  9: ['أحياناً السكوت والدموع يعبرون عن اللي في القلب أصدق من أي كلام', 'الكلمات تعجز حين يكون الشعور أكبر من الألفاظ', 'الصمت البليغ يختصر ما لا تقدر عليه العبارات'],
  10: ['المصيبة مش في الحدث نفسه بل في طريقة استقبال قلبك لها', 'كيف تقابل الشدائد هو ما يحدد أثرها في نفسك', 'قوة الداخل تهون وقع النكبات الخارجية'],
  11: ['النفاق والمدح الكاذب والزيف يفسدون القلوب والعلاقات', 'الناس تبالغ في التمثيل والكذب وتخفي حقيقتها', 'الصراحة والصدق أبقى من كل تجميل مزيف'],
  12: ['الظلم لا يدوم وعاقبته تهلك الظالم نفسه في النهاية', 'العدل والحق أقوى من الطغيان والاستبداد مهما طال', 'نصرة المظلوم والوقوف مع الحق واجب الشرفاء'],
  13: ['العطاء والإحسان يغنيان نفس المعطي قبل المحتاج', 'الرحمة بالضعيف والفقير تفتح أبواب الخير والسكينة', 'الكرم الحقيقي أن تعطي بلا منّ ولا أذى'],
  14: ['أحس إن الدنيا ضاقت عليّ ومحتاج كلمة تطمن قلبي وتفتح باب الأمل', 'لا تيأس مهما اشتد الكرب فإن رحمة الله والفرج قريبان', 'كيف أستعيد السكينة والرجاء حين يثقل الهم صدري؟'],
  15: ['الحب الصادق يغير نظرة الإنسان للكون كله ويخلق له عالماً جديداً', 'حين تمتلئ الروح بالمحبة تتجاوز قوانين المادة الضيقة', 'العشق الروحي يسمو بالإنسان فوق تفاهات الحياة'],
  16: ['القراءة والكتاب العظيم يبنيان وعي الإنسان ويجعلانه أكبر من نفسه', 'الأدب الحي يحرك الروح كما تحرك الأعصاب الجسد', 'الكلمة الصادقة تترك أثراً خالداً في القلوب'],
  17: ['الاستسلام للشهوات يطفئ العقل ويهبط بالإنسان عن كرامته', 'الزهد في ملذات الجسد يمنح النفس راحة وطمأنينة', 'من يتحكم في رغباته يملك حريته الحقيقية'],
  18: ['الضمير الحي لا يترك الإنسان يرتاح بعد الخطأ بل يوقظه بالندم', 'محاسبة النفس ومراجعة الذنوب بداية التوبة والنقاء', 'أشعر بالندم على زلاتي وأريد أن أطهّر قلبي'],
  19: ['حضن الأم وبراءة الطفولة هما أصدق ملاذ للحنان في الحياة', 'فقدان الأم يترك الطفل وحيداً في مواجهة قسوة الأيام', 'الرحمة بالصغار واليتامى مقياس إنسانية المجتمع'],
  20: ['الصداقة المخلصة والوفاء يبقيان ثابتين مهما تغيرت الظروف', 'مشاركة الصديق الصادق في المحنة تخفف ثقل الهموم', 'الوفاء الحقيقي يظهر وقت الشدة لا وقت الرخاء'],
  21: ['الأيام تمضي سريعاً وتكشف حقائق الناس وتفضح الأوهام', 'الموت ليس نهاية الوجود بل نهاية الشقاء الدنيوي', 'عمر الإنسان قصير كالزهرة التي تذبل مع أول نسمة'],
  22: ['الحرية الحقيقية تبدأ من تحرر النفس من القيود الداخلية والخوف', 'لا يمكن للإنسان أن يكون حراً وهو أسير لشهواته أو ذله', 'الكرامة والانطلاق الروحي يكسران كل قيد']
};

// Build zero-keyword paraphrase from passage concepts + thesaurus (stripping all words appearing in passage!)
function buildZeroKeywordParaphrase(i) {
  const a = analyses[i];
  const p = props[i];
  const pWords = docWords[i];
  if (!a || !p || !a.concepts.length) return null;

  // Gather synonyms of passage's terms that do NOT appear in the passage!
  const syns = expandThesaurus(a.terms, 12).filter(w => !pWords.has(w) && w.length >= 3);
  const conceptWords = [];
  for (const c of a.concepts.slice(0, 3)) {
    const parts = tokens(normalize(c.name)).filter(w => w.length >= 3 && !pWords.has(w));
    conceptWords.push(...parts);
  }
  const pool = [...new Set([...syns, ...conceptWords])].slice(0, 8);
  if (pool.length < 3) return null;

  // Wrap in speech-act / stance appropriate syntactic frame (without copying passage words)
  const w1 = pool[0], w2 = pool[1], w3 = pool[2], w4 = pool[3] || '';
  if (p.stance & STANCE_BITS.NEGATE) {
    return `ليست الحقيقة في ${w1} بل في ${w2} و${w3} ${w4}`.trim();
  }
  if (p.relMask & REL_BITS.CAUSE_EFFECT) {
    return `إن ${w1} يورث ${w2} ويقود إلى ${w3} ${w4}`.trim();
  }
  if (p.relMask & REL_BITS.CONDITION_RESULT) {
    return `إذا تحقق ${w1} و${w2} أثمر ذلك ${w3} ${w4}`.trim();
  }
  if (p.relMask & REL_BITS.CONTRAST) {
    return `شتان بين ${w1} وبين ${w2} حين يظهر ${w3} ${w4}`.trim();
  }
  if (p.speechAct === 1 || p.speechAct === 7) {
    return `عليك بـ${w1} و${w2} لتجد ${w3} ${w4}`.trim();
  }
  if (p.speechAct === 4) {
    return `أشعر بثقل ${w1} و${w2} وأفتقد ${w3} ${w4}`.trim();
  }
  return `معنى ${w1} و${w2} يتجلى في ${w3} ${w4}`.trim();
}

// Build metaphor-target abstract paraphrase
function buildMetaphorParaphrase(i) {
  const p = props[i];
  if (!p || !p.metaphorMask) return null;
  const targets = [];
  for (let k = 0; k < PROP_METAPHORS.length; k++) {
    if (p.metaphorMask & (1 << k)) targets.push(PROP_METAPHORS[k].name + ' ' + PROP_METAPHORS[k].targetConcept);
  }
  if (!targets.length) return null;
  const cNames = analyses[i].concepts.slice(0, 2).map(c => c.name).join(' و');
  return `صورة ${targets.slice(0, 2).join(' مع ')} تعبّر عن ${cNames || 'معنى عميق في النفس'}`;
}

const triplets = [];
let zkCount = 0, frameCount = 0, metaCount = 0, propCardCount = 0;

for (let i = 0; i < N; i++) {
  const c = data.chunks[i];
  if (c.excluded || c.text.length < 55) continue;
  const p = props[i];
  const a = analyses[i];
  if (!p || !a) continue;

  const hardNegs = mineHardNegatives(i, 2);

  // 1) Zero-keyword paraphrase (for every passage with enough synonyms)
  const zk = buildZeroKeywordParaphrase(i);
  if (zk && !forbiddenQueries.has(normalize(zk))) {
    triplets.push({ q: zk, pos: i, hard_negs: hardNegs, style: 'zero_keyword' });
    zkCount++;
  }

  // 2) Colloquial / frame-level natural utterance (for framed non-polemic passages)
  if (p.frameId !== 255 && p.frameId !== 23 && COLLOQUIAL_BY_FRAME[p.frameId] && p.completeness >= 150) {
    const utt = pick(COLLOQUIAL_BY_FRAME[p.frameId]);
    if (!forbiddenQueries.has(normalize(utt))) {
      triplets.push({ q: utt, pos: i, hard_negs: hardNegs, style: 'colloquial_frame' });
      frameCount++;
    }
  }

  // 3) Metaphor-to-abstract paraphrase
  const mp = buildMetaphorParaphrase(i);
  if (mp && !forbiddenQueries.has(normalize(mp))) {
    triplets.push({ q: mp, pos: i, hard_negs: hardNegs, style: 'metaphor_abstract' });
    metaCount++;
  }

  // 4) Structured Proposition Card text (speechAct + frame + concepts + stance)
  if (a.concepts.length >= 2) {
    const fName = p.frameId !== 255 ? PROP_FRAMES[p.frameId].name : '';
    const actName = SPEECH_ACTS[p.speechAct];
    const cStr = a.concepts.slice(0, 3).map(x => x.name).join(' ');
    const cardQ = `${actName} ${fName} ${cStr}`.trim();
    if (!forbiddenQueries.has(normalize(cardQ))) {
      triplets.push({ q: cardQ, pos: i, hard_negs: hardNegs, style: 'proposition_card' });
      propCardCount++;
    }
  }
}

fs.writeFileSync('tools/proposition-training-triplets.jsonl', triplets.map(x => JSON.stringify(x)).join('\n') + '\n');
console.log(JSON.stringify({
  total_triplets: triplets.length,
  zero_keyword: zkCount,
  colloquial_frame: frameCount,
  metaphor_abstract: metaCount,
  proposition_card: propCardCount,
  with_hard_negatives: triplets.filter(x => x.hard_negs.length > 0).length
}, null, 2));
