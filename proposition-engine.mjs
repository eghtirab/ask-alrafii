// Structured Proposition Representation Engine (v5) for «اسأل والرافعي يجيبك».
// Shared by offline corpus indexer (tools/build-propositions.mjs) and in-browser runtime.
// Zero external APIs, deterministic, <2ms per query.

import { normalize, rawWords as tokens, RAFII_CONCEPTS as CONCEPTS, safeVariants, popcount32 } from './rafii-network.mjs';

// Strip formulaic honorifics ONLY for proposition analysis (displayed text is NEVER modified).
const HONORIFIC_RE = /(?:عليه(?:ما|م)?\s+(?:الصلا[ةه]\s+و)?السلام|صلى\s+الله\s+عليه\s+وسلم|ﷺ|رضي\s+الله\s+عنه(?:ما|م|ا)?|رحمه(?:ما|م|ا)?\s+الله|يرحمك\s+الله)/g;

export function stripHonorifics(text) {
  return normalize(String(text || '').replace(HONORIFIC_RE, ' '));
}

export const SPEECH_ACTS = [
  'خبر وتقرير',     // 0 STATEMENT
  'وصية وتثبيت',    // 1 COUNSEL
  'سؤال واستفهام',  // 2 QUESTION
  'دعاء وتضرع',     // 3 PRAYER
  'شكوى ورثاء',     // 4 LAMENT
  'تعجب وانبهار',   // 5 EXCLAMATION
  'تحذير وعتاب',    // 6 WARNING
  'مواساة وتخفيف'   // 7 CONSOLATION
];

export const RESPONSE_TYPES = [
  'تثبيت',  // 0 REASSURE
  'مواساة', // 1 CONSOLE
  'تأييد',  // 2 AFFIRM
  'عتاب',   // 3 REPROACH
  'تفسير',  // 4 EXPLAIN
  'تحذير'   // 5 WARN
];

export const STANCE_BITS = {
  AFFIRM: 1 << 0,
  NEGATE: 1 << 1,
  PROHIBIT: 1 << 2,
  WISH: 1 << 3,
  DENOUNCE: 1 << 4,
  OBLIGATION: 1 << 5,
  EXCEPTION: 1 << 6,
  CONDITIONAL: 1 << 7
};

export const REL_BITS = {
  CAUSE_EFFECT: 1 << 0,
  CONDITION_RESULT: 1 << 1,
  CONTRAST: 1 << 2,
  PURPOSE: 1 << 3,
  EXCEPTION: 1 << 4,
  CONCESSION: 1 << 5,
  TEMPORAL_CRISIS: 1 << 6
};

export const ROLE_BITS = {
  LOVER_ACTIVE: 1 << 0,
  BELOVED_ACTS: 1 << 1,
  DEPARTER: 1 << 2,
  LEFT_BEHIND: 1 << 3,
  OPPRESSOR: 1 << 4,
  VICTIM: 1 << 5,
  GIVER: 1 << 6,
  RECEIVER: 1 << 7,
  BETRAYER: 1 << 8,
  FAITHFUL: 1 << 9,
  FIRST_PERSON: 1 << 10,
  SECOND_PERSON: 1 << 11,
  ACTIVE_RESOLVE: 1 << 12,
  PASSIVE_DISTRESS: 1 << 13,
  POLEMIC_CRITICISM: 1 << 14,
  PERSONAL_SPIRITUAL: 1 << 15
};

// 16 Figurative Vehicle -> Target Meaning mappings
export const PROP_METAPHORS = [
  { name: 'عاصفة واضطراب', vehicle: /عاصف|عواصف|امواج|موج|رياح|زلزال|سيل|طوفان/, targetConcept: 'الشدة والمرض' },
  { name: 'مرساة وثبات', vehicle: /مرسا[ةه]|حصن|حبل|جبل|اعتصم|نعتصم|ملاذ|ركن|عماد/, targetConcept: 'الإيمان واليقين' },
  { name: 'نور وهداية', vehicle: /نور|مصباح|فجر|شمس|ضياء|شعاع|اشراق|بزوغ|صبح/, targetConcept: 'الأمل والرجاء' },
  { name: 'ظلام وغيمة', vehicle: /ظلام|ظلم[ةه]|غيم[ةه]|سحاب[ةه]\s+سوداء|سواد|ليل\s+طويل/, targetConcept: 'الحزن والألم' },
  { name: 'نار وجمر', vehicle: /جمر|لهب|حريق|يحترق|نار|شرر|تلذع|اشتعل/, targetConcept: 'الشوق والحنين' },
  { name: 'قيد وسجن', vehicle: /قيد|قيود|سجن|قفص|وثاق|اسر|اسير|محبوس/, targetConcept: 'الحرية والقيد' },
  { name: 'مرآة وظل', vehicle: /مرا[ةه]|ظل|ظلال|صد[اأ]|صور[ةه]\s+في/, targetConcept: 'النفس والروح' },
  { name: 'زهرة وشوك وبذرة', vehicle: /زهر[ةه]|ورد[ةه]|شوك|شوك[ةه]|بذر[ةه]|شجر[ةه]|غصن|ثمر|ذبل|ذبول|بيض[ةه]/, targetConcept: 'الجمال والفن' },
  { name: 'بحر وماء وملح', vehicle: /بحر|نهر|ماء|ملح|مالح|عذوب[ةه]|ظما|عطش|ينبوع/, targetConcept: 'المعنى والغاية' },
  { name: 'قبر وأنقاض', vehicle: /قبر|كفن|اكفان|رماد|انقاض|اطلال|مهدوم|فناء/, targetConcept: 'الموت والفناء' },
  { name: 'سراب ومسرح', vehicle: /سراب|تمثيل|مسرح|رواي[ةه]|قناع|وهم|بريق|مرا[ةه]\s+دينار/, targetConcept: 'الكذب والزيف' },
  { name: 'جرح ودواء وأعصاب', vehicle: /جرح|جراح|دواء|اعصاب|دم[اء]|يذبح|مرض|شفا[ءئ]/, targetConcept: 'الشدة والمرض' },
  { name: 'طريق ورحيل والتفات', vehicle: /طريق|سفر|رحيل|باب|التفات|خطو[ةه]|مضى|وراء/, targetConcept: 'الفراق والبعد' },
  { name: 'قرطاس وحبر', vehicle: /قرطاس|صحيف[ةه]|حبر|سطر|قلم|محبر[ةه]/, targetConcept: 'الكتابة والقلم' },
  { name: 'طفولة ويتم', vehicle: /طفل|طفول[ةه]|يتيم|يتامى|صغير|اموم[ةه]|حضن/, targetConcept: 'الأسرة والطفولة' },
  { name: 'دار وقصر وسعة', vehicle: /قصر|دار\s+صغير|جدران|سع[ةه]|رحاب[ةه]|ضيق/, targetConcept: 'النفس والروح' }
];

// Concept name -> index lookup
const CONCEPT_IDX = new Map(CONCEPTS.map((c, i) => [c.name, i]));
const CONCEPT_PATTERNS = CONCEPTS.map(c => ({
  name: c.name,
  i: CONCEPT_IDX.get(c.name),
  words: new Set(Array.from(c.terms || c.words || []).map(w => normalize(w)))
}));

function tokenToConcept(tok) {
  for (const v of safeVariants(tok)) {
    for (const cp of CONCEPT_PATTERNS) {
      if (cp.words.has(v)) return cp.i;
    }
  }
  return 255;
}

// 24 General Al-Rafii Proposition Frames (strictly corpus-level philosophical themes)
export const PROP_FRAMES = [
  { id: 0, name: 'ثبات الإيمان واليقين أمام الشك والخوف', needAny: ['الإيمان واليقين', 'الرضا والسكينة'], withAny: ['الشك والحيرة', 'الخوف والقلق', 'الشدة والمرض', 'التوكل'] },
  { id: 1, name: 'يقين اللقاء وحنين الشوق بعد الفراق', needAny: ['الفراق والبعد', 'الشوق والحنين'], withAny: ['اللقاء والوصال', 'الذكرى والماضي', 'الأمل والرجاء'] },
  { id: 2, name: 'قيمة الأحباب قبل الفقد والرحيل', needAny: ['الفراق والبعد', 'الموت والفناء', 'الغياب'], withAny: ['الحب والعشق', 'الندم', 'الصداقة والأخوة', 'الوفاء والإخلاص'] },
  { id: 3, name: 'الوداع الحاسم والكرامة بلا رجوع', needAny: ['الكرامة والعزة', 'الفراق والبعد'], withAny: ['الصمت والسكوت', 'اليأس والقنوط', 'الإرادة والعمل'] },
  { id: 4, name: 'الدعاء بالسلامة والوقاية من البلاء', needAny: ['الدعاء والعبادة', 'الرحمة والرفق'], withAny: ['الشدة والمرض', 'الرضا والسكينة', 'الأمل والرجاء'] },
  { id: 5, name: 'الألم والمصيبة يصنعان القوة والسمو', needAny: ['الحزن والألم', 'الشدة والمرض'], withAny: ['القوة والعزم', 'النفس والروح', 'العلم والحكمة', 'الصبر والثبات'] },
  { id: 6, name: 'الوحدة والغربة الروحية بين الناس', needAny: ['الوحدة والعزلة'], withAny: ['الناس والمجتمع', 'النفس والروح', 'الحزن والألم'] },
  { id: 7, name: 'المال ليس مقياس السعادة ولا الحياة', needAny: ['المال والغنى', 'الفقر والبؤس'], withAny: ['السعادة والفرح', 'الحياة والبقاء', 'الكرامة والعزة', 'الأخلاق والفضيلة'] },
  { id: 8, name: 'الجمال الروحي أسمى من المظهر الجسدي', needAny: ['الجمال والفن'], withAny: ['النفس والروح', 'الحب والعشق', 'الأخلاق والفضيلة'] },
  { id: 9, name: 'الصمت والدمع أبلغ من الكلام والألفاظ', needAny: ['الصمت والسكوت', 'الحزن والألم'], withAny: ['الكلام والبلاغة', 'النفس والروح', 'الحب والعشق'] },
  { id: 10, name: 'المصيبة تقاس بكيفية استقبال النفس لها', needAny: ['الشدة والمرض', 'الحزن والألم'], withAny: ['النفس والروح', 'الرضا والسكينة', 'الصبر والثبات'] },
  { id: 11, name: 'الكذب والنفاق والزيف في الناس', needAny: ['الكذب والزيف', 'الغدر والخيانة'], withAny: ['الصدق والحق', 'الناس والمجتمع', 'الأخلاق والفضيلة'] },
  { id: 12, name: 'الظلم يهلك صاحبه والعدل والحق يبقيان', needAny: ['الظلم والفساد', 'العدل والحق'], withAny: ['القوة والعزم', 'الحرية والقيد', 'الكرامة والعزة'] },
  { id: 13, name: 'العطاء والرحمة والإحسان يغنيان النفس', needAny: ['العطاء والكرم', 'الرحمة والرفق'], withAny: ['الفقر والبؤس', 'النفس والروح', 'الشكر والامتنان'] },
  { id: 14, name: 'المواساة والأمل والرجاء عند الضيق واليأس', needAny: ['الأمل والرجاء', 'الرضا والسكينة'], withAny: ['اليأس والقنوط', 'الحزن والألم', 'الشدة والمرض', 'الإيمان واليقين'] },
  { id: 15, name: 'الحب يغير إدراك الكون ويخلق عالماً للروح', needAny: ['الحب والعشق'], withAny: ['النفس والروح', 'الجمال والفن', 'الحياة والبقاء'] },
  { id: 16, name: 'الأدب والكتاب والقلم تبني الروح والوعي', needAny: ['الكتابة والقلم', 'الكلام والبلاغة'], withAny: ['العلم والحكمة', 'النفس والروح', 'الجمال والفن'] },
  { id: 17, name: 'الشهوات والانغماس المادي يفسدان العقل والروح', needAny: ['المال والغنى', 'السعادة والفرح'], withAny: ['العلم والحكمة', 'الأخلاق والفضيلة', 'الحرية والقيد'] },
  { id: 18, name: 'الضمير والندم ومحاسبة النفس', needAny: ['الأخلاق والفضيلة', 'النفس والروح'], withAny: ['الحزن والألم', 'الصدق والحق', 'الإيمان واليقين'] },
  { id: 19, name: 'الأمومة والطفولة والرحمة بالضعيف', needAny: ['الأسرة والطفولة'], withAny: ['الرحمة والرفق', 'الحب والعشق', 'الفراق والبعد'] },
  { id: 20, name: 'الصداقة والوفاء الصادق', needAny: ['الصداقة والأخوة', 'الوفاء والإخلاص'], withAny: ['الحب والعشق', 'الحزن والألم', 'الصدق والحق'] },
  { id: 21, name: 'الزمن والموت وكشف حقائق الدنيا', needAny: ['الموت والفناء', 'الزمن والدهر'], withAny: ['الحياة والبقاء', 'الذكرى والماضي', 'الأمل والرجاء'] },
  { id: 22, name: 'الحرية والقيد الداخلي والخارجي', needAny: ['الحرية والقيد'], withAny: ['النفس والروح', 'الكرامة والعزة', 'الإيمان واليقين'] },
  { id: 23, name: 'النقد الأدبي والجدل اللغوي والصحفي', needAny: ['الكتابة والقلم', 'الكلام والبلاغة'], withAny: ['العلم والحكمة'] }
];

const NEG_MARKERS = new Set(['لا', 'ليس', 'ليست', 'ليسا', 'ليسوا', 'لم', 'لن', 'ما', 'غير', 'بلا', 'دون', 'بدون', 'فلا', 'ولا']);
const EXCEPT_MARKERS = new Set(['الا', 'سوى', 'غير']);
const CLAUSE_BREAK = new Set(['بل', 'ولكن', 'لكن', 'انما', 'فان', 'لأن', 'لان', 'ثم', 'اما']);

// Detect negated concept within strict scope of negation (skipping emphatic قصر `لا ... إلا`)
function detectNegationScope(normText, toks) {
  let stance = 0;
  let negConcept = 255;

  const hasExcept = /(?:^|\s)(?:لا|ليس|ليست|لم|ما|فلا|ولا)(?:\s|$)[^.!؟،؛]{1,65}(?:^|\s)(?:الا|سوى)(?:\s|$)/.test(normText);
  if (hasExcept) stance |= STANCE_BITS.EXCEPTION;

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!NEG_MARKERS.has(t)) continue;
    // Skip interrogative 'ما' at start of question ("ما بال", "ما هي", "ما الذي", "ما أكثر")
    if (t === 'ما' && i + 1 < toks.length && /^(?:بال|هي|هو|الذي|التي|اكثر|اجمل|اقسى|اعجب|عسى|اشبه|ادري)$/.test(toks[i + 1])) {
      continue;
    }
    stance |= STANCE_BITS.NEGATE;
    // Check prohibition (نهي): لا + تـ... (second person jussive)
    if ((t === 'لا' || t === 'فلا' || t === 'ولا') && i + 1 < toks.length && /^ت[ء-ي]{2,}/.test(toks[i + 1])) {
      stance |= STANCE_BITS.PROHIBIT;
    }
    // Look ahead 1..4 tokens for the negated concept (stopping at clause break or إلا)
    if (negConcept === 255 && !hasExcept) {
      for (let k = 1; k <= 4 && i + k < toks.length; k++) {
        const nt = toks[i + k];
        if (CLAUSE_BREAK.has(nt) || EXCEPT_MARKERS.has(nt)) break;
        const ci = tokenToConcept(nt);
        if (ci !== 255) { negConcept = ci; break; }
      }
    }
  }

  if (/(?:ليت|اتمنى|لو ان|كم تمن|وددت|يا ليت|اريد ان|ارجو)/.test(normText)) stance |= STANCE_BITS.WISH;
  if (/(?:ويحك|بئس|قبح|غير جدير|لعن[ةه]|سحق|عجيب امر|كيف يجوز|ايليق|ما احمق|مغفل)/.test(normText)) stance |= STANCE_BITS.DENOUNCE;
  if (/(?:لا بد|ينبغي|يجب|علينا ان|فلتكن|فليكن|عليك ان|واجب|حتم[اًا]|لزما|اعتصم|نعتصم|اثبت)/.test(normText)) stance |= STANCE_BITS.OBLIGATION;
  if (/(?:^|\s)(?:ان كنت|ان لم|اذا|متى|مهما|لو |من اراد|من يظن|من لا )/.test(normText)) stance |= STANCE_BITS.CONDITIONAL;
  if (!(stance & STANCE_BITS.NEGATE)) stance |= STANCE_BITS.AFFIRM;

  return { stance, negConcept };
}

// Detect directed logical relations (causeConcept -> effectConcept)
function detectRelations(normText, toks) {
  let relMask = 0;
  let causeConcept = 255;
  let effectConcept = 255;

  if (/(?:لان|لانه|لانها|لانهم|اذ كان|بسبب|العله في|السبب في|فانما|يورث|يثمر|يولد|تجعل|يجعل|ينتج)/.test(normText)) {
    relMask |= REL_BITS.CAUSE_EFFECT;
    // Split on 'لان' (effect BEFORE, cause AFTER) vs 'يجعل/تجعل/يورث' (cause BEFORE, effect AFTER)
    const idxLan = toks.findIndex(t => /^لان/.test(t) || t === 'بسبب');
    const idxMake = toks.findIndex(t => /^(?:يجعل|تجعل|يورث|تورث|يثمر|تثمر|يحول|تحول|يولد|تولد)$/.test(t));
    if (idxLan > 0) {
      for (let i = idxLan - 1; i >= Math.max(0, idxLan - 8); i--) {
        const c = tokenToConcept(toks[i]); if (c !== 255) { effectConcept = c; break; }
      }
      for (let i = idxLan + 1; i < Math.min(toks.length, idxLan + 9); i++) {
        const c = tokenToConcept(toks[i]); if (c !== 255) { causeConcept = c; break; }
      }
    } else if (idxMake > 0) {
      for (let i = idxMake - 1; i >= Math.max(0, idxMake - 8); i--) {
        const c = tokenToConcept(toks[i]); if (c !== 255) { causeConcept = c; break; }
      }
      for (let i = idxMake + 1; i < Math.min(toks.length, idxMake + 9); i++) {
        const c = tokenToConcept(toks[i]); if (c !== 255) { effectConcept = c; break; }
      }
    }
  }

  if (/(?:^|\s)(?:اذا|متى|مهما|ان كنت|ان لم|لو |من يظن|من اراد|من كان)/.test(normText)) relMask |= REL_BITS.CONDITION_RESULT;
  if (/(?:^|\s)(?:بل|ولكن|لكن|اما |بينما|شتان|ضد|عكس|بخلاف|غير ان)/.test(normText)) relMask |= REL_BITS.CONTRAST;
  if (/(?:لكي|لاجل|كيلا|حتى لا|ليكون|لتكون|ليخرج|ليرفع)/.test(normText)) relMask |= REL_BITS.PURPOSE;
  if (/(?:الا |سوى |لا غير|فقط)/.test(normText)) relMask |= REL_BITS.EXCEPTION;
  if (/(?:مع ان|رغم|وان كان|ولو |مهما)/.test(normText)) relMask |= REL_BITS.CONCESSION;
  if (/(?:عند |حين |ساع[ةه] |وقت |بعد ان|قبل ان)/.test(normText)) relMask |= REL_BITS.TEMPORAL_CRISIS;

  return { relMask, causeConcept, effectConcept };
}

// Detect Speech Act (primary 0..7 + secondary mask)
function detectSpeechAct(rawText, normText, stance) {
  let mask = 0;
  let primary = 0; // STATEMENT

  const hasQ = /[؟?]/.test(rawText) || /^(?:كيف|لماذا|هل|اين|متى|ما هي|ما الذي|ما بال|من اين|أترى|أليس)/.test(normText);
  const hasPray = /(?:اللهم|يا رب|سبحانك|رحماك|حنانيك|عافاك|حفظك|وقاك|سلمك|لا بليت|فلا بليت|اسال الله|بارك الله|يرحمك الله|يا الهي)/.test(normText);
  const hasCounsel = /(?:لا بد|ينبغي|يجب|فلتكن|فليكن|عليك ان|اصبر|اعتصم|نعتصم|تمسك|اثبت|توضا|امعن|احفظ|اعلم ان|فلتعلم)/.test(normText);
  const hasWarn = /(?:اياك|لا تغتر|لا تحسب|ويحك|غير جدير|حذار|احذر|لا تخاف|لا تخف|قبح الله|بئس)/.test(normText);
  const hasConsole = /(?:لا يياس|لا يقنط|لا تخف|اطمئن|سكين[ةه]|هون عليك|رحم[ةه] الله|حسبكم|حسبك|لا ضير|الفرج|سوف|حتما سنلتقي|لا يدعك حتى تنجح|كتب لك الخير)/.test(normText);
  const hasLament = /(?:اه |واحسرتاه|اشكو|اثقلتني|ضاقت|تعبت|وحيد|فقدت|حسرتي|بكائي|دموعي|انيني|اضعفتني|اخشى|اخاف ان|اشعر بالياس|اشعر بالوحد)/.test(normText);
  const hasExcl = /!/.test(rawText) || /^(?:ما اقسى|ما اجمل|ما اعجب|ما اشد|يا ل|عجبا|هنيئا)/.test(normText);

  if (hasPray) mask |= (1 << 3);
  if (hasQ) mask |= (1 << 2);
  if (hasCounsel) mask |= (1 << 1);
  if (hasConsole) mask |= (1 << 7);
  if (hasWarn) mask |= (1 << 6);
  if (hasLament) mask |= (1 << 4);
  if (hasExcl) mask |= (1 << 5);
  if (!mask) mask |= (1 << 0);

  // Priority resolution for primary speech act
  if (hasPray) primary = 3;
  else if (hasQ) primary = 2;
  else if (hasConsole) primary = 7;
  else if (hasCounsel) primary = 1;
  else if (hasWarn) primary = 6;
  else if (hasLament) primary = 4;
  else if (hasExcl) primary = 5;
  else primary = 0;

  return { speechAct: primary, speechActMask: mask };
}

// Detect Semantic Roles & Polemic vs Personal Domain
function detectRoles(normText, book = '', chapter = '') {
  let roles = 0;
  // Lover vs Beloved
  if (/(?:العاشق|المحب|حبي |قلبي |شوقي |اهواها|احببت|وجدتك)/.test(normText)) roles |= ROLE_BITS.LOVER_ACTIVE;
  if (/(?:المحبوب|الحبيب[ةه]?|المعشوق|صدها|هجرها|عيناها|ابتسامها|كبرياؤها|تخفي|تعذبني)/.test(normText)) roles |= ROLE_BITS.BELOVED_ACTS;
  // Departer vs Left behind
  if (/(?:يرحلون|رحلوا|غادر|مضى|فارق|وداع|تناءينا|هجرني|سلام لا يعقبه التفات)/.test(normText)) roles |= ROLE_BITS.DEPARTER;
  if (/(?:انتظر|ارقب|باق|وحيد|يتيم|بعدهم|وراءهم|ابحث عن احبابك|غاب)/.test(normText)) roles |= ROLE_BITS.LEFT_BEHIND;
  // Oppressor vs Victim
  if (/(?:الظالم|الطغا[ةه]|الاستبداد|المستبد|السلطان|السفهاء|العدو)/.test(normText)) roles |= ROLE_BITS.OPPRESSOR;
  if (/(?:المظلوم|الضعيف|المسكين|الفقير|اليتيم|البائس|السجين|المضطهد)/.test(normText)) roles |= ROLE_BITS.VICTIM;
  // Giver vs Receiver
  if (/(?:المحسن|الكريم|المعطي|احسنت|اكرمت|العطاء|البذل|الصدقه|سترتها)/.test(normText)) roles |= ROLE_BITS.GIVER;
  if (/(?:المحتاج|السائل|الفقير|الاخذ|المحروم|الجائع)/.test(normText)) roles |= ROLE_BITS.RECEIVER;
  // Betrayer vs Faithful
  if (/(?:الغدر|الخيان[ةه]|المنافق|الكاذب|الرياء|الخداع|سوء المكافا[ةه])/.test(normText)) roles |= ROLE_BITS.BETRAYER;
  if (/(?:الوفي|المخلص|الصادق|الامين|الاخلاص|الوفاء|المروء[ةه])/.test(normText)) roles |= ROLE_BITS.FAITHFUL;
  // Person deixis
  if (/(?:^|\s)(?:انا|نحن|نفسي|قلبي|روحي|لي |عندي|لنا|ايماننا|يقيننا|اشعر|احس|اخاف|اريد|اتمنى)/.test(normText)) roles |= ROLE_BITS.FIRST_PERSON;
  if (/(?:^|\s)(?:انت|انتم|نفسك|قلبك|روحك|لك |عندك|احبابك|عليك|ايها|ايتها)/.test(normText)) roles |= ROLE_BITS.SECOND_PERSON;
  // Active Resolve vs Passive Distress
  if (/(?:اعتصم|نعتصم|اصبر|اثبت|صمود|عزيم[ةه]|قو[ةه]|بطول[ةه]|اراد[ةه]|يقين|توكل|وقار|كرام[ةه]|عز[ةه]|اكبر من همومك)/.test(normText)) roles |= ROLE_BITS.ACTIVE_RESOLVE;
  if (/(?:اثقلتني|اضعف|قلق|اضطراب|حير[ةه]|ياس|قنوط|خوف|انكسار|ضيق|تعب|وحش[ةه]|غرق|تاه|عجز)/.test(normText)) roles |= ROLE_BITS.PASSIVE_DISTRESS;

  // Polemic / Literary Criticism / Historical-Journalistic Debate vs Personal/Spiritual Reflection
  const chNorm = normalize(chapter || '');
  const polSrc = normText + ' ' + chNorm;
  const isPolemic =
    /(?:طه حسين|الشعر الجاهلي|الجامع[ةه] المصري|استاذ الجامع[ةه]|وزار[ةه] المعارف|المستشرق|الاستشراق|ديكارت|جريد[ةه] السياس[ةه]|رئيس التحرير|الصحاف[ةه]|ديوان|الجاحظ|الاصمعي|سيبويه|العروض|القافي[ةه]|الاعراب|النحو|القاياتي|شوقي|حافظ ابراهيم|اميل زولا|فيلسوف[ةه] النمل|ابو مرغريت|سانسور|الدكتور في|ذو الاقفال|كليل[ةه] ودمن[ةه]|خطب[ةه] الاستاذ|المجدد الجريء)/.test(polSrc) ||
    (book.includes('تحت راية القرآن') && /(?:استاذ|كتاب|مؤلف|شعر|جامع[ةه]|دكتور|مقال|صحف|نقد|تاريخ|ادب|لغ[ةه]|فيلسوف[ةه] النمل|دمن[ةه]|الاقفال|القاياتي|السياس[ةه]|الجريد[ةه]|المنطق|الطلب[ةه])/.test(polSrc));

  if (isPolemic) {
    roles |= ROLE_BITS.POLEMIC_CRITICISM;
  } else if (/(?:قلب|نفس|روح|ايمان|يقين|حب|حزن|الم|صبر|امل|رجاء|سكين[ةه]|طمأنين[ةه]|طمانين[ةه]|الله|رب|كرام[ةه]|اخلاق|فضيل[ةه]|ضمير|فراق|شوق|وحد[ةه]|حيا[ةه]|موت|دموع|صمت|رحم[ةه]|جمال)/.test(normText)) {
    roles |= ROLE_BITS.PERSONAL_SPIRITUAL;
  }

  return roles;
}

// Detect Metaphor Vehicles -> Target Concepts
function detectPropMetaphors(normText) {
  let mask = 0;
  let primaryTarget = 255;
  for (let k = 0; k < PROP_METAPHORS.length; k++) {
    if (PROP_METAPHORS[k].vehicle.test(normText)) {
      mask |= (1 << k);
      if (primaryTarget === 255) {
        primaryTarget = CONCEPT_IDX.get(PROP_METAPHORS[k].targetConcept) ?? 255;
      }
    }
  }
  return { metaphorMask: mask, metaphorTarget: primaryTarget };
}

// Detect Response Type (for quotes: what kind of response this quote offers; for queries: what response it seeks)
function detectResponseProfile(speechAct, stance, roles, normText) {
  let offers = 0; // What a quote offers
  let seeks = 0;  // What a user query seeks

  // What a quote offers
  if (speechAct === 1 || (roles & ROLE_BITS.ACTIVE_RESOLVE) || /(?:يقين|ايمان|توكل|ثبات|قو[ةه]|عزم|اطمئن|سكين[ةه]|ربط الله على قلبك)/.test(normText)) offers |= (1 << 0); // REASSURE
  if (speechAct === 7 || /(?:رحم[ةه]|فرج|امل|رجاء|سع[ةه]|ترفعنا الهموم|اسلوب الهي رحيم|الشفاء|دواء|عزاء|سلوان|مصاحب[ةه] البائس)/.test(normText)) offers |= (1 << 1); // CONSOLE
  if (speechAct === 0 || (stance & STANCE_BITS.AFFIRM)) offers |= (1 << 2); // AFFIRM
  if (speechAct === 6 || (stance & STANCE_BITS.DENOUNCE) || /(?:عتاب|غير جدير|غدر|نفاق|كذب|غرور|احمق|سفهاء)/.test(normText)) offers |= (1 << 3); // REPROACH
  if (/(?:انما|المعنى|حقيق[ةه]|سر |فلسف[ةه]|لان|ليس .* بل|الفرق بين)/.test(normText)) offers |= (1 << 4); // EXPLAIN
  if (speechAct === 6 || (stance & STANCE_BITS.PROHIBIT) || /(?:اياك|لا تغتر|خطر|عاقب[ةه]|يهلك|فساد|سقوط)/.test(normText)) offers |= (1 << 5); // WARN

  // What a user query seeks (asymmetric mapping!)
  if (speechAct === 4 || (roles & ROLE_BITS.PASSIVE_DISTRESS)) {
    // Lament/distress -> seeks CONSOLE + REASSURE + EXPLAIN
    seeks |= (1 << 1) | (1 << 0) | (1 << 4);
  } else if (speechAct === 2) {
    // Question -> seeks EXPLAIN + REASSURE + CONSOLE
    seeks |= (1 << 4) | (1 << 0) | (1 << 1);
  } else if (speechAct === 1 || (stance & STANCE_BITS.OBLIGATION)) {
    // Counsel/obligation ("لا بد أن نعتصم...") -> seeks REASSURE + AFFIRM
    seeks |= (1 << 0) | (1 << 2);
  } else if (speechAct === 3) {
    // Prayer -> seeks CONSOLE + REASSURE + AFFIRM
    seeks |= (1 << 1) | (1 << 0) | (1 << 2);
  } else if (speechAct === 6 || (stance & STANCE_BITS.DENOUNCE)) {
    // Warning/reproach -> seeks REPROACH + WARN + AFFIRM
    seeks |= (1 << 3) | (1 << 5) | (1 << 2);
  } else {
    // Statement / reflection -> seeks AFFIRM + EXPLAIN
    seeks |= (1 << 2) | (1 << 4);
  }

  return { offers, seeks };
}

// Compute self-contained Proposition Unit Completeness (0..255) for corpus passages
export function computeCompleteness(rawText, kind = 'body', roles = 0) {
  const s = String(rawText || '').trim();
  const len = s.length;
  let score = 0.72;
  if (len >= 80 && len <= 460) score += 0.16;
  else if (len < 45) score -= 0.35;
  else if (len < 70) score -= 0.14;
  else if (len > 750) score -= 0.12;

  // Penalize dangling narrative fragments that lack an antecedent
  const n = normalize(s);
  if (/^(?:فقال|وقال|ثم قال|قالت|فقالت|قالوا|فاجاب|فقلت|قلت لها|ثم ان|فلما|وبعد قليل|اما بعد|وهكذا|وكذلك|ففي ذلك)/.test(n)) {
    score -= 0.22;
  }
  // Reward clean aphoristic/complete-proposition openings
  if (/^(?:انما|ان |ليس|ليست|لا |الحب|الالم|الجمال|القلب|النفس|المال|المصيب[ةه]|الحيا[ةه]|الصدق|الصمت|الصبر|الدموع|الايمان|متى|اذا |كل |من )/.test(n)) {
    score += 0.12;
  }
  // Complete sentence punctuation at end
  if (/[.؟!…»"]$/.test(s)) score += 0.05;
  if (kind === 'quoted') score -= 0.18;
  if (roles & ROLE_BITS.POLEMIC_CRITICISM) score -= 0.12;

  return Math.max(0, Math.min(255, Math.round(score * 255)));
}

// Identify primary proposition frame (0..23, or 255) from concept names + roles
function detectFrame(conceptNamesSet, speechAct, roles) {
  if (roles & ROLE_BITS.POLEMIC_CRITICISM) return 23;
  if (speechAct === 3) return 4;
  let best = 255, bestScore = 0;
  for (const f of PROP_FRAMES) {
    if (f.id === 23) continue;
    let a = 0, b = 0;
    for (const c of f.needAny) if (conceptNamesSet.has(c)) a++;
    for (const c of f.withAny) if (conceptNamesSet.has(c)) b++;
    if (a > 0 && b > 0) {
      const sc = a * 2 + b;
      if (sc > bestScore) { bestScore = sc; best = f.id; }
    }
  }
  return best;
}

// Main unified analyzer: works identically on a corpus passage or a user query!
export function analyzeProposition(rawText, { book = '', chapter = '', kind = 'body', concepts = null } = {}) {
  const cleanNorm = stripHonorifics(rawText);
  const toks = tokens(cleanNorm);

  // Extract concepts directly from honorific-stripped tokens if not provided
  const cCounts = new Map();
  if (Array.isArray(concepts) && concepts.length) {
    for (const c of concepts) cCounts.set(c.i, (cCounts.get(c.i) || 0) + (c.weight || 1));
  } else {
    for (const t of toks) {
      const ci = tokenToConcept(t);
      if (ci !== 255) cCounts.set(ci, (cCounts.get(ci) || 0) + 1);
    }
  }

  const { metaphorMask, metaphorTarget } = detectPropMetaphors(cleanNorm);
  if (metaphorTarget !== 255) {
    cCounts.set(metaphorTarget, (cCounts.get(metaphorTarget) || 0) + 1.2);
  }

  const rankedC = [...cCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const subjectConcept = rankedC[0]?.[0] ?? 255;
  const objectConcept = rankedC[1]?.[0] ?? 255;
  const conceptNames = new Set(rankedC.slice(0, 5).map(([i]) => CONCEPTS[i]?.name).filter(Boolean));

  const { stance, negConcept } = detectNegationScope(cleanNorm, toks);
  const { relMask, causeConcept, effectConcept } = detectRelations(cleanNorm, toks);
  const { speechAct, speechActMask } = detectSpeechAct(rawText, cleanNorm, stance);
  const roles = detectRoles(cleanNorm, book, chapter);
  const { offers, seeks } = detectResponseProfile(speechAct, stance, roles, cleanNorm);
  const completeness = computeCompleteness(rawText, kind, roles);
  const frameId = detectFrame(conceptNames, speechAct, roles);

  return {
    frameId,
    subjectConcept,
    objectConcept,
    speechAct,
    speechActMask,
    stance,
    negConcept,
    relMask,
    causeConcept,
    effectConcept,
    roles,
    metaphorMask,
    metaphorTarget,
    offers,
    seeks,
    completeness,
    cleanNorm
  };
}

// Binary Proposition Index (24 bytes/passage = ~202 KB raw, ~80 KB gzip)
export class PropositionIndex {
  constructor(meta, bytes) {
    if (!meta || meta.version !== 1 || meta.record_bytes !== 24 || bytes.byteLength !== meta.documents * 24) {
      throw Error('Invalid proposition index');
    }
    this.N = meta.documents;
    const dv = new DataView(bytes);
    this.frameId = new Uint8Array(this.N);
    this.subject = new Uint8Array(this.N);
    this.object = new Uint8Array(this.N);
    this.speechAct = new Uint8Array(this.N);
    this.speechActMask = new Uint8Array(this.N);
    this.stance = new Uint8Array(this.N);
    this.negConcept = new Uint8Array(this.N);
    this.relMask = new Uint8Array(this.N);
    this.causeConcept = new Uint8Array(this.N);
    this.effectConcept = new Uint8Array(this.N);
    this.roles = new Uint16Array(this.N);
    this.metaphorMask = new Uint16Array(this.N);
    this.metaphorTarget = new Uint8Array(this.N);
    this.offers = new Uint8Array(this.N);
    this.completeness = new Uint8Array(this.N);

    for (let i = 0; i < this.N; i++) {
      const o = i * 24;
      this.frameId[i] = dv.getUint8(o + 0);
      this.subject[i] = dv.getUint8(o + 1);
      this.object[i] = dv.getUint8(o + 2);
      this.speechAct[i] = dv.getUint8(o + 3);
      this.speechActMask[i] = dv.getUint8(o + 4);
      this.stance[i] = dv.getUint8(o + 5);
      this.negConcept[i] = dv.getUint8(o + 6);
      this.relMask[i] = dv.getUint8(o + 7);
      this.causeConcept[i] = dv.getUint8(o + 8);
      this.effectConcept[i] = dv.getUint8(o + 9);
      this.roles[i] = dv.getUint16(o + 10, true);
      this.metaphorMask[i] = dv.getUint16(o + 12, true);
      this.metaphorTarget[i] = dv.getUint8(o + 14);
      this.offers[i] = dv.getUint8(o + 15);
      this.completeness[i] = dv.getUint8(o + 16);
      // bytes 17..23 reserved for future extensions (zeroed)
    }
  }

  // Proposition-to-Proposition comparison returning structured scores + explicit hard penalties!
  compare(qProp, i) {
    // 1) Proposition Core & Frame match (0..1)
    let propScore = 0;
    if (qProp.frameId !== 255 && this.frameId[i] === qProp.frameId) propScore += 0.55;
    const qs = qProp.subjectConcept, qo = qProp.objectConcept;
    const ds = this.subject[i], do_ = this.object[i];
    if (qs !== 255 && (qs === ds || qs === do_)) propScore += 0.25;
    if (qo !== 255 && (qo === ds || qo === do_)) propScore += 0.20;
    if (qProp.metaphorTarget !== 255 && (qProp.metaphorTarget === ds || qProp.metaphorTarget === do_ || qProp.metaphorTarget === this.metaphorTarget[i])) {
      propScore += 0.18;
    }
    if (propScore > 1) propScore = 1;

    // 2) Logical Relation match (0..1) + Causal Inversion Penalty
    let relScore = 0;
    let causalPenalty = 0;
    const qRel = qProp.relMask, dRel = this.relMask[i];
    if (qRel && dRel) {
      const hit = popcount32(qRel & dRel);
      relScore = (2 * hit) / (popcount32(qRel) + popcount32(dRel));
    }
    if (qProp.causeConcept !== 255 && qProp.effectConcept !== 255 && this.causeConcept[i] !== 255 && this.effectConcept[i] !== 255) {
      if (qProp.causeConcept === this.causeConcept[i] && qProp.effectConcept === this.effectConcept[i]) {
        relScore = Math.min(1, relScore + 0.50);
      } else if (qProp.causeConcept === this.effectConcept[i] && qProp.effectConcept === this.causeConcept[i]) {
        causalPenalty = 0.12; // Explicit hard penalty: cause/effect reversed!
      }
    }

    // 3) Stance & Negation-Scope match (0..1) + Negation-Flip Penalty
    let stanceScore = 0;
    let negPenalty = 0;
    const qSt = qProp.stance, dSt = this.stance[i];
    if (qSt && dSt) {
      const hit = popcount32(qSt & dSt);
      stanceScore = (2 * hit) / (popcount32(qSt) + popcount32(dSt));
    }
    // Check negation-scope polarity flip (excluding emphatic قصر `لا ... إلا`)
    const qHasPureNeg = (qSt & STANCE_BITS.NEGATE) && !(qSt & STANCE_BITS.EXCEPTION);
    const dHasPureNeg = (dSt & STANCE_BITS.NEGATE) && !(dSt & STANCE_BITS.EXCEPTION);
    if (qHasPureNeg && qProp.negConcept !== 255) {
      if (dHasPureNeg && this.negConcept[i] === qProp.negConcept) {
        stanceScore = Math.min(1, stanceScore + 0.45);
      } else if (!dHasPureNeg && (this.subject[i] === qProp.negConcept) && !(dSt & STANCE_BITS.EXCEPTION)) {
        // Query explicitly negates concept X, while passage strongly affirms X as its main subject!
        negPenalty = 0.16;
      }
    } else if (!qHasPureNeg && !(qSt & STANCE_BITS.EXCEPTION) && dHasPureNeg && this.negConcept[i] !== 255) {
      if (qProp.subjectConcept === this.negConcept[i]) {
        negPenalty = 0.14;
      }
    }

    // 4) Semantic Roles match (0..1) + Role-Reversal & Polemic-Mismatch Penalties
    let roleScore = 0;
    let rolePenalty = 0;
    let polemicPenalty = 0;
    const qR = qProp.roles, dR = this.roles[i];
    const domainBits = 0x03FF; // First 10 bits (5 directional role pairs)
    if ((qR & domainBits) && (dR & domainBits)) {
      const hit = popcount32((qR & domainBits) & (dR & domainBits));
      roleScore = (2 * hit) / (popcount32(qR & domainBits) + popcount32(dR & domainBits));
    }
    // Check explicit role flips on the 5 directional pairs (only when query has one side and doc has ONLY the opposite side)
    for (let p = 0; p < 5; p++) {
      const a = 1 << (p * 2), b = 1 << (p * 2 + 1);
      const qa = !!(qR & a), qb = !!(qR & b);
      const da = !!(dR & a), db = !!(dR & b);
      if ((qa && !qb && !da && db) || (!qa && qb && da && !db)) {
        rolePenalty += 0.08;
      }
    }
    if (rolePenalty > 0.16) rolePenalty = 0.16;

    // Hard penalty when user asks a personal/spiritual/counsel/prayer/lament query and quote is literary/journalistic polemic!
    const qIsPolemic = !!(qR & ROLE_BITS.POLEMIC_CRITICISM);
    const dIsPolemic = !!(dR & ROLE_BITS.POLEMIC_CRITICISM);
    if (!qIsPolemic && dIsPolemic) {
      polemicPenalty = 0.22;
    }

    // 5) Metaphor Vehicle & Target match (0..1)
    let metaphorScore = 0;
    if (qProp.metaphorMask && this.metaphorMask[i]) {
      const hit = popcount32(qProp.metaphorMask & this.metaphorMask[i]);
      metaphorScore = (2 * hit) / (popcount32(qProp.metaphorMask) + popcount32(this.metaphorMask[i]));
    }
    if (qProp.metaphorTarget !== 255 && qProp.metaphorTarget === this.metaphorTarget[i]) {
      metaphorScore = Math.min(1, metaphorScore + 0.35);
    }

    // 6) Asymmetric Response-Type Compatibility (0..1)
    let responseScore = 0;
    if (qProp.seeks && this.offers[i]) {
      const hit = popcount32(qProp.seeks & this.offers[i]);
      responseScore = hit / Math.max(1, popcount32(qProp.seeks));
    }
    // Extra bonus when prayer matches prayer/consolation, or counsel matches reassure/counsel
    if (qProp.speechAct === 3 && (this.speechAct[i] === 3 || (this.offers[i] & ((1 << 0) | (1 << 1))))) {
      responseScore = Math.min(1, responseScore + 0.35);
    }

    const completeness = this.completeness[i] / 255;
    const totalPenalty = causalPenalty + negPenalty + rolePenalty + polemicPenalty;

    return {
      propScore,
      relScore,
      stanceScore,
      roleScore,
      metaphorScore,
      responseScore,
      completeness,
      penalties: {
        causal: +causalPenalty.toFixed(3),
        negation: +negPenalty.toFixed(3),
        roleFlip: +rolePenalty.toFixed(3),
        polemic: +polemicPenalty.toFixed(3),
        total: +totalPenalty.toFixed(3)
      }
    };
  }
}
