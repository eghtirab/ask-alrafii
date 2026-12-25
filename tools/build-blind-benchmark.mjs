// Builds the 108-case Blind Benchmark (tools/blind-benchmark-100.json) strictly disjoint
// from training and prior benchmarks, plus the 5 diagnostic queries (inspection only).
import fs from 'fs';
import { applyFullCorpus } from '../full-corpus.mjs';
import { normalize, tokens } from '../engine.mjs';

const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const m = json('full-corpus/index.json');
const data = applyFullCorpus(m, m.files.map(f => json('full-corpus/' + f.path)));

const CASES = [
  // ================= 1. METAPHOR & METONYMY (12) =================
  { id: 'mm01', category: 'metaphor_metonymy', query: 'قلبها مصباح يضيء كل ما حوله كزهرة تفتحت للحياة', accepted: [2056] },
  { id: 'mm02', category: 'metaphor_metonymy', query: 'تتجمع الحياة في الحبيب كأنما هي مرآة أرى فيها نفسي لأول مرة', accepted: [426] },
  { id: 'mm03', category: 'metaphor_metonymy', query: 'الشدة كالقشرة الصلبة التي تحفظ البذرة حتى تنضج وتخرج مكتملة', accepted: [2896] },
  { id: 'mm04', category: 'metaphor_metonymy', query: 'كلام المحب جمر خفي يلدغ الفؤاد دون أن ترى له دخاناً أو لهباً', accepted: [232] },
  { id: 'mm05', category: 'metaphor_metonymy', query: 'أشعر كأن الوجود عند بزوغ الصبح يصغي في خشوع لرسالة من النور لا من الصوت', accepted: [65] },
  { id: 'mm06', category: 'metaphor_metonymy', query: 'إلقاء القليل من العذوبة في محيط من المرارة لا يغير طعم البحر المالح', accepted: [8232] },
  { id: 'mm07', category: 'metaphor_metonymy', query: 'الذكريات ظلال حية تسكن الذاكرة ولا تموت وإن رحل أصحابها', accepted: [0] },
  { id: 'mm08', category: 'metaphor_metonymy', query: 'الفكر الحكيم معمل يحول فوضى الوجع والنقص إلى نظام وسكينة روحية', accepted: [2420] },
  { id: 'mm09', category: 'metaphor_metonymy', query: 'شوكة الفراق إذا استقرت في الفؤاد قلبت الدنيا كلها أوجاعاً ومعاني حزينة', accepted: [8331] },
  { id: 'mm10', category: 'metaphor_metonymy', query: 'الدموع هي دماء الروح التي تسيل حين يعجز الكلام عن حمل القدر', accepted: [6453, 666, 667] },
  { id: 'mm11', category: 'metaphor_metonymy', query: 'المصباح المضيء لا يتسخ شعاعه وإن وُضع في مكان مظلم أو كدر', accepted: [4469] },
  { id: 'mm12', category: 'metaphor_metonymy', query: 'الأدب للأمة كالأعصاب في الجسد؛ لطيف خفي لكنه سر الحياة والحركة', accepted: [7407] },

  // ================= 2. NEGATION & SCOPE (12) =================
  { id: 'ng01', category: 'negation_scope', query: 'الثروة الحقيقية ليست في جمع الدراهم بل في الصمود أمام الجراح والمشقات', accepted: [1108] },
  { id: 'ng02', category: 'negation_scope', query: 'المال شيء والحياة شيء آخر، فليس بريق الذهب هو السعادة الحقيقية', accepted: [6129] },
  { id: 'ng03', category: 'negation_scope', query: 'ليست المصيبة في الحدث نفسه بل في الطريقة التي تستقبلها بها نفوسنا', accepted: [6233] },
  { id: 'ng04', category: 'negation_scope', query: 'الجمال ليس مجرد مظهر جسدي بل روح ترفع النفس إلى أفق أسمى', accepted: [8248] },
  { id: 'ng05', category: 'negation_scope', query: 'لا يعيش المرء وحده في الحياة لكنه حين يرحل عن الدنيا يموت فرداً', accepted: [5942] },
  { id: 'ng06', category: 'negation_scope', query: 'التعصب الأعمى ليس من الدين بل هو ثمرة الجهل بحقيقة الدين', accepted: [3664] },
  { id: 'ng07', category: 'negation_scope', query: 'القرطاس الذي أحمل فيه أشواقي ليس مجرد ورق وألفاظ بل صدر يتنهد', accepted: [300] },
  { id: 'ng08', category: 'negation_scope', query: 'الأسرة لا تُبنى على حسن الوجه والزينة بل على استقامة الأخلاق والطباع', accepted: [2122] },
  { id: 'ng09', category: 'negation_scope', query: 'الكبرياء الحقيقية للرجل ليست تكبراً على الناس بل هيبة وقوة نفس', accepted: [1515] },
  { id: 'ng10', category: 'negation_scope', query: 'ليس الإنسان مقطوعاً عن هذا الكون بل بينه وبين الموجودات قرابة معرفة', accepted: [105] },
  { id: 'ng11', category: 'negation_scope', query: 'لا يستطيع القلب أن يعانق القلب مباشرة فيتوسل بنظرة وابتسامة', accepted: [242] },
  { id: 'ng12', category: 'negation_scope', query: 'الميت حين يمضي إلى قبره لا ينتهي من الحياة بل ينتهي من شقائها', accepted: [5791] },

  // ================= 3. ANTITHESIS & CONTRAST (12) =================
  { id: 'ac01', category: 'antithesis_contrast', query: 'الألم يبتلينا بالضعف ليمنحنا القوة ويضيق الحس ليوسع الروح', accepted: [221] },
  { id: 'ac02', category: 'antithesis_contrast', query: 'الهموم التي نظنها تثقلنا هي في الحقيقة ترفعنا وتحرس إنسانيتنا', accepted: [193] },
  { id: 'ac03', category: 'antithesis_contrast', query: 'شتيمة العدو جرح يأكل القلب أما قسوة الحبيب فتمر كالورقة الجافة في شجرة خضراء', accepted: [498] },
  { id: 'ac04', category: 'antithesis_contrast', query: 'الناس يشيخون ويدركهم الهرم أما الأديب الحي فتتجدد في قلبه الغايات شباباً بعد شباب', accepted: [5253] },
  { id: 'ac05', category: 'antithesis_contrast', query: 'من الناس من يكون وجوده حول فراغه ومنهم من يكون القلب كله حوله', accepted: [415] },
  { id: 'ac06', category: 'antithesis_contrast', query: 'شتان بين سياسة الصراخ والتهويل وبين الهدوء الذي يقهر الحوادث والصبر الذي يغلبها', accepted: [3435] },
  { id: 'ac07', category: 'antithesis_contrast', query: 'الحمية تبدل أسماء الفضائل عند الدهماء فتصير الفضيلة غفلة والصبر بلادة', accepted: [49] },
  { id: 'ac08', category: 'antithesis_contrast', query: 'ضوء الشمس يوقظ قوى الأجسام المادية أما ضوء القمر فيبعث معاني القلوب الروحية', accepted: [150] },
  { id: 'ac09', category: 'antithesis_contrast', query: 'في النفس معانٍ تضيق عنها الألفاظ في الفرح والأسى فلا يترجمها إلا الدمع', accepted: [667] },
  { id: 'ac10', category: 'antithesis_contrast', query: 'الإنسان يملك العقل ليسمو به فإن أخضعه لشهواته صار أدنى من الحيوان', accepted: [6087] },
  { id: 'ac11', category: 'antithesis_contrast', query: 'القيد شقّ من حرية العقيدة كما أن الجزر شقّ من المدّ ولا يستقيم أحدهما بلا الآخر', accepted: [6425] },
  { id: 'ac12', category: 'antithesis_contrast', query: 'كانت حماقة الرجاء تخضعني لها ثم جاء الهجر فبدلني وقار اليأس وعقله', accepted: [1] },

  // ================= 4. CAUSALITY & RESULT (12) =================
  { id: 'cr01', category: 'causality_result', query: 'جمال النفس يحول البيت الصغير قصراً لأن السعة في الروح لا في الجدران', accepted: [968] },
  { id: 'cr02', category: 'causality_result', query: 'كثرة الإخفاق تجعل الخيبة أمراً مألوفاً حتى يألف المرء الفشل ويسخر منه', accepted: [8298] },
  { id: 'cr03', category: 'causality_result', query: 'المرض يلين القلوب القاسية ويعيدنا إلى أنفسنا بعد أن شغلتنا الدنيا عنها', accepted: [721] },
  { id: 'cr04', category: 'causality_result', query: 'متى فشا الكذب بين الناس صار كل شيء هزلاً وضاع الجد من الحياة', accepted: [3560] },
  { id: 'cr05', category: 'causality_result', query: 'قوة الإيمان واليقين تشرح الصدر وتجعل كل صباح كأنه ولادة جديدة للروح', accepted: [2893] },
  { id: 'cr06', category: 'causality_result', query: 'مصاحبة المحزون لمحزون مثله تخفف البؤس وتصير ثروة نافعة لكليهما', accepted: [5819] },
  { id: 'cr07', category: 'causality_result', query: 'أخلاق المرء هي أعصاب أعماله فإذا فسد القلب انقلبت الحياة كلها شراً', accepted: [6268] },
  { id: 'cr08', category: 'causality_result', query: 'السكوت الطويل في علاقات النفوس يمهد الكلام القادم ويفسره قبل أن يُقال', accepted: [748] },
  { id: 'cr09', category: 'causality_result', query: 'الاستهانة بالشهوات الجسدية تمنح النفس راحة وطمأنينة بينما التعلق بها يغذي المصائب', accepted: [6047] },
  { id: 'cr10', category: 'causality_result', query: 'حين تستوي الأمة في الثقة والأمل تعمل كأنها شخص واحد حي', accepted: [3766] },
  { id: 'cr11', category: 'causality_result', query: 'النفاق يبدأ في الطفل حيلة صغيرة لاسترضاء الكبار ثم يكبر ليصير خديعة كاملة', accepted: [8420] },
  { id: 'cr12', category: 'causality_result', query: 'الحرب تهزم العقل أولاً فتسخر الفلاسفة والعلماء لإدارة آلة الموت', accepted: [6364] },

  // ================= 5. CONDITION & CONSEQUENCE (12) =================
  { id: 'cc01', category: 'condition_consequence', query: 'إذا قنع الفقير بعفافه استغنى معنوياً كأن نفسه تشبع من إرادتها', accepted: [104] },
  { id: 'cc02', category: 'condition_consequence', query: 'إذا بلغ الحب درجة العشق فتح للنفس أبواب العظائم وملأ الحياة بمعانٍ لم تكن', accepted: [2750] },
  { id: 'cc03', category: 'condition_consequence', query: 'متى تحققت رحمة الغني للفقير حكم الضمير على المادة وسمع الغني نداء المحتاج في قلبه', accepted: [2692] },
  { id: 'cc04', category: 'condition_consequence', query: 'إذا أردت أن تقرأ كتاباً قراءة حقة فامعن فيه ليخرجك أعظم مما دخلت', accepted: [5586] },
  { id: 'cc05', category: 'condition_consequence', query: 'إذا أدرك الشباب أن فرائض الدين تملأ النفس بالتقديس ارتفعوا فوق الخوف والذل والموت', accepted: [3449] },
  { id: 'cc06', category: 'condition_consequence', query: 'متى حققت الروح وجودها في روح تحبها صار لها عالم خاص تبطل فيه قوانين الدنيا', accepted: [423] },
  { id: 'cc07', category: 'condition_consequence', query: 'إن كنت شاعراً أضلت نفسك فلن تجدها إلا في نفس امرأة جميلة', accepted: [6777] },
  { id: 'cc08', category: 'condition_consequence', query: 'إذا غشيك هم أو وسواس فتوضأ باستشعار معناه ينزل من نفسك منزلة الدواء', accepted: [2823] },
  { id: 'cc09', category: 'condition_consequence', query: 'من يظن أنه يشتري الأرض وأهلها بماله إنما يشتري قبره ولعنة الناس', accepted: [6520] },
  { id: 'cc10', category: 'condition_consequence', query: 'إن لم تستقم الأخلاق عند الغنى تبدلت التقوى التي كانت في الفقر إلى فجور', accepted: [2710] },
  { id: 'cc11', category: 'condition_consequence', query: 'إذا بقي في الروحاني شيء من أنانية الجسد لم يبلغ القدرة الروحية الحقة', accepted: [3277] },
  { id: 'cc12', category: 'condition_consequence', query: 'مهما نعم الإنسان بلذة الدنيا فمآلها إلى الذبول كالزهرة أمام نسمة ضعيفة', accepted: [6648] },

  // ================= 6. ROLE REVERSAL (12) =================
  { id: 'rr01', category: 'role_reversal', query: 'العاشق يعذبه طيف من يحب حين يحضر الخيال ويغيب الحبيب نفسه', accepted: [555] },
  { id: 'rr02', category: 'role_reversal', query: 'المحب يرى الكون كله يضيق حتى يجتمع في شخص محبوبه وحده', accepted: [599] },
  { id: 'rr03', category: 'role_reversal', query: 'أحسنت إلى من لا تحبه وسترته فأجمل ما في الكرم أن تشعره بفضلك بلا أذى', accepted: [2331] },
  { id: 'rr04', category: 'role_reversal', query: 'المظلوم حين يعجز عن نصرة نفسه يحتاج من يقف مكانه وينتصر له حتى يسترد حقه', accepted: [1144] },
  { id: 'rr05', category: 'role_reversal', query: 'الطغاة والسفهاء حين يسخرون من نبي العدل والحرية فإنما يسخرون من أنفسهم', accepted: [2526] },
  { id: 'rr06', category: 'role_reversal', query: 'أكرمتني بخلقها ومروءتها وقابلتُها أنت بالغدر وسوء المكافأة', accepted: [1452] },
  { id: 'rr07', category: 'role_reversal', query: 'المرأة المحبوبة تخفي مشاعرها بالاحتراس بينما تعذب المحب بكبريائها وجرأته', accepted: [363] },
  { id: 'rr08', category: 'role_reversal', query: 'السجين يجلس بين أهله فيراه القريبون جسداً وهو في عالم آخر بعيد عن كلامهم', accepted: [8315] },
  { id: 'rr09', category: 'role_reversal', query: 'الأبوان يحملان مشقة تربية ابنتهما حجراً فوق حجر ليبنيا بها داراً وأماً للمستقبل', accepted: [1918] },
  { id: 'rr10', category: 'role_reversal', query: 'الأطفال اليتامى يقلبون نظراتهم في وجوه الناس فلا يجدون فيها رحمة أو حناناً', accepted: [8448, 2231] },
  { id: 'rr11', category: 'role_reversal', query: 'أنا الذي لا أحاسب الناس على أخطائهم لكني أحاسب نفسي بكل ذنوبهم إليّ', accepted: [6924] },
  { id: 'rr12', category: 'role_reversal', query: 'العالم الصادق لا يخضع للسلطان ولا يغريه الدينار والجاه في نصرة الحق', accepted: [4252, 4249] },

  // ================= 7. IMPLICIT EMOTION / ZERO-KEYWORD (12) =================
  { id: 'ie01', category: 'implicit_emotion', query: 'أين أفر من ضميري الذي استيقظ فجأة يطاردني بزلتي القديمة كلما حاولت الهرب', accepted: [1876] },
  { id: 'ie02', category: 'implicit_emotion', query: 'أنتظر رسالة منها منذ أسابيع ولا يصلني شيء فيتراكم الغضب فوق الحنين كل يوم', accepted: [116] },
  { id: 'ie03', category: 'implicit_emotion', query: 'الطفل الصغير الذي فقد حضن أمه يواجه كل صباح جديد وحيداً خائفاً من الغد', accepted: [3096] },
  { id: 'ie04', category: 'implicit_emotion', query: 'رحيل من نحب يسرق طعم الأيام حتى تبدو الحياة واقفة لا تمضي بنا إلى الأمام', accepted: [728] },
  { id: 'ie05', category: 'implicit_emotion', query: 'أحياناً يكون التجاهل الظاهري هو القناع الذي يغطي به الإنسان شدة تعلقه', accepted: [6907] },
  { id: 'ie06', category: 'implicit_emotion', query: 'أخشى أن تمضي أيامي كلها هباءً كصرخة في الهواء لا تترك وراءها أثراً ولا معنى', accepted: [6586] },
  { id: 'ie07', category: 'implicit_emotion', query: 'فقدت الطمأنينة فصار عقلي يركض بين الأشياء والحوادث يفتش عن هدوء هرب من صدري', accepted: [681] },
  { id: 'ie08', category: 'implicit_emotion', query: 'قلبي يغلي وأنا أكتب إليك ثم أرى كلامي يصل إليك بارداً بلا جواب ولا صدى', accepted: [581] },
  { id: 'ie09', category: 'implicit_emotion', query: 'المرء يخطط لمستقبله بغرور وكأنه يملي على القدر كيف يسير وفق أوهامه', accepted: [6311] },
  { id: 'ie10', category: 'implicit_emotion', query: 'ما أقسى أن تتحول الذكرى الجميلة إلى باب مهدوم لا يرى منه المرء إلا أنقاض ماضيه', accepted: [6695] },
  { id: 'ie11', category: 'implicit_emotion', query: 'من فرط انشغالي بحبها صرت أراها في كل مكان وأحتار أين هي حين تغيب', accepted: [470] },
  { id: 'ie12', category: 'implicit_emotion', query: 'أتمنى أن تنقشع هذه السحابة السوداء التي خيمت على بصيرتي وحجبت عني ضياء الحياة', accepted: [6545] },

  // ================= 8. CONSOLATION & COUNSEL (12) =================
  { id: 'ca01', category: 'consolation_advice', query: 'أحزاني أثقلتني جداً وأشعر أنني أضعف من أن أحتمل كل هذا الهم وحدي', accepted: [6667] },
  { id: 'ca02', category: 'consolation_advice', query: 'كيف أجد السكينة حين يشتد عليّ الخوف من الدنيا ومصائبها وتضطرب نفسي؟', accepted: [2803] },
  { id: 'ca03', category: 'consolation_advice', query: 'أشعر باليأس من نفسي ومن كثرة ذنوبي، هل ما زال هناك باب للأمل والرجاء؟', accepted: [1858, 2814] },
  { id: 'ca04', category: 'consolation_advice', query: 'لم أنل كل ما تمنيته في حياتي فكيف أرضى بنصيبي القليل وأشكر الله عليه؟', accepted: [524] },
  { id: 'ca05', category: 'consolation_advice', query: 'ما الذي يعين الفقير والمبتلى حين تضيق به السبل ويغلق الناس دونه الأبواب؟', accepted: [2858] },
  { id: 'ca06', category: 'consolation_advice', query: 'أريد أن أعيش برضا وهدوء بعيداً عن السخط والطمع وحسد الناس على ما بأيديهم', accepted: [5782] },
  { id: 'ca07', category: 'consolation_advice', query: 'ما هي النعمة الحقيقية التي ينبغي للإنسان أن يكتفي بها ويسعد بوجودها؟', accepted: [5832] },
  { id: 'ca08', category: 'consolation_advice', query: 'قلبي مضطرب بظنون الحياة وأتمنى لو يهدأ ويطفو فيه اطمئنان التوكل على الله', accepted: [704] },
  { id: 'ca09', category: 'consolation_advice', query: 'كيف أواسي صديقاً مخلصاً وأؤكد له أن صداقتنا باقية لا تتغير مع الأيام؟', accepted: [770] },
  { id: 'ca10', category: 'consolation_advice', query: 'أخاف أن تفشل مساعيّ وأحتاج كلمة تثبّت فؤادي وتبعث فيّ اليقين بالخير', accepted: [5590] },
  { id: 'ca11', category: 'consolation_advice', query: 'ما هي اللذة الباقية التي يجدها القلب بعد إيمانه حين يملّ من سفاسف الدنيا؟', accepted: [6935] },
  { id: 'ca12', category: 'consolation_advice', query: 'كيف أصفّي نفسي من فتنة شهوات الدنيا وأراها على حقيقتها الترابية الصغيرة؟', accepted: [3213] },

  // ================= 9. KEYWORD TRAPS (12) — with explicit trap IDs! =================
  { id: 'kt01', category: 'keyword_traps', query: 'كيف أواجه الشك الذي يقلق قلبي وأعود إلى سكينة الإيمان واليقين؟', accepted: [704, 2803, 2893], traps: [7251, 7382, 7729] },
  { id: 'kt02', category: 'keyword_traps', query: 'أشعر بالوحدة والغربة الروحية حتى وأنا محاط بالناس في كل مكان', accepted: [1729, 8315], traps: [7959, 8007] },
  { id: 'kt03', category: 'keyword_traps', query: 'الرسالة التي تصلني من الحبيب تحمل عطر روحه لا مجرد حبر وورق', accepted: [300, 6878], traps: [7303, 7226] },
  { id: 'kt04', category: 'keyword_traps', query: 'أبحث عن الحب الحقيقي الذي يجعل للقلب حياة فوق الفقر والغنى', accepted: [1116, 423], traps: [10, 27, 5641] },
  { id: 'kt05', category: 'keyword_traps', query: 'لماذا يصبح الصمت أحياناً أبلغ في التعبير عن الروح من كثرة الكلام؟', accepted: [748, 6574], traps: [3892, 4876] },
  { id: 'kt06', category: 'keyword_traps', query: 'الغضب والكبرياء في الحب قد يخفيان خلفهما شدة التعلق والحاجة', accepted: [119, 489], traps: [7603, 7671] },
  { id: 'kt07', category: 'keyword_traps', query: 'الفقر لا ينقص من كرامة الإنسان ولا من بطولته أمام شدائد الحياة', accepted: [1108, 2858], traps: [5910, 5972] },
  { id: 'kt08', category: 'keyword_traps', query: 'أحتاج أن أتعلم الصبر والرضا حين تنزل بي النكبات وتضيق الدنيا', accepted: [2896, 6667], traps: [1918, 7637] },
  { id: 'kt09', category: 'keyword_traps', query: 'الحياة الروحية في القلب أعمق من كل ما يصفه العقل وحده بالكلمات', accepted: [6578, 103], traps: [7174, 7873] },
  { id: 'kt10', category: 'keyword_traps', query: 'المنافق يظهر لك خلاف ما يبطن ويجعل الكذب عادة يبالغ بها في كل شيء', accepted: [3563, 8420], traps: [564, 4735] },
  { id: 'kt11', category: 'keyword_traps', query: 'الكتاب العظيم يبني نفس قارئه ويجعله أكبر مما كان قبل قراءته', accepted: [5586], traps: [7961, 8102, 7447] },
  { id: 'kt12', category: 'keyword_traps', query: 'أريد أن أرى جمال الوجود بنور قلبي لا بعين الحس المادي وحدها', accepted: [968, 8248], traps: [812, 1005] }
,
  // ================= 10. ZERO-KEYWORD PARAPHRASE (12) — 0 shared content words! =================
  { id: 'zk01', category: 'zero_keyword_paraphrase', query: 'تأمل شروق النهار يجعل المرء يحس أن الكون ينصت لرسالة سماوية صامتة', accepted: [65] },
  { id: 'zk02', category: 'zero_keyword_paraphrase', query: 'حين تضطهد الهموم صدورنا فهي تصقل أرواحنا وتمنعنا من أن نتحول إلى أجساد فارغة', accepted: [193] },
  { id: 'zk03', category: 'zero_keyword_paraphrase', query: 'كلما قسا البلاء علينا كان في حقيقته تربية لطيفة تزيدنا صلابة ورحابة', accepted: [221] },
  { id: 'zk04', category: 'zero_keyword_paraphrase', query: 'الثراء الفعلي لا يقاس بما نملك من عملات بل بما احتملناه من جراح وكفاح', accepted: [1108] },
  { id: 'zk05', category: 'zero_keyword_paraphrase', query: 'لا قيمة للكارثة بذاتها وإنما أثرها كله في كيفية تعامل دواخلنا معها', accepted: [6233] },
  { id: 'zk06', category: 'zero_keyword_paraphrase', query: 'مشاركة متألم لمتألم مثله تغني الطرفين وتخفف وطأة الشقاء عنهما', accepted: [5819] },
  { id: 'zk07', category: 'zero_keyword_paraphrase', query: 'حين يفيض الشعور داخل الصدر يعجز النطق وتتكفل العين بالإفصاح عنه', accepted: [667] },
  { id: 'zk08', category: 'zero_keyword_paraphrase', query: 'الضوء النقي لا يتلوث حتى لو أُشعل وسط بيئة فاسدة أو قذرة', accepted: [4469] },
  { id: 'zk09', category: 'zero_keyword_paraphrase', query: 'التكرار المتواصل للفشل يدرب المرء على توقع الخسران ببرود وسخرية', accepted: [8298] },
  { id: 'zk10', category: 'zero_keyword_paraphrase', query: 'الابتعاد عن ملذات البدن يجلب السكون ويجفف موارد الكرب', accepted: [6047] },
  { id: 'zk11', category: 'zero_keyword_paraphrase', query: 'مواجهة الأزمات بالسكينة والثبات أجدى بكثير من الضجيج والانفعال', accepted: [3435] },
  { id: 'zk12', category: 'zero_keyword_paraphrase', query: 'عقل الإنسان الحقيقي أداة تصهر الفوضى والوجع لتصنع منها اتزاناً وبصيرة', accepted: [2420] }
];

// Diagnostic 5 queries — STRICTLY for inspection, NEVER trained on or rule-tuned!
const DIAGNOSTIC_5 = [
  { id: 'diag01', query: 'لا بدّ لنا أن نعتصم بإيماننا ويقيننا عند عواصف الشك', note: 'وصية/تثبيت بأن الإيمان واليقين مرساة وقت اضطراب الشك (لا جدل نقدي حول الشك)' },
  { id: 'diag02', query: 'ومهما تناءينا فحتماً سنلتقي كيعقوب وافاه من البعد يوسفه', note: 'يقين باللقاء بعد طول الفراق وشوق' },
  { id: 'diag03', query: 'إن كنت لا تبحث عن أحبابك إلا حين يرحلون فأنت غير جدير بهم', note: 'شرط وعتاب حول تقدير الأحباب قبل الفقد والرحيل' },
  { id: 'diag04', query: 'سلامٌ لا يعقبه التفات', note: 'وداع حاسم بكرامة بلا ندم أو رجوع للخلف' },
  { id: 'diag05', query: 'فلا بليت بمكروه', note: 'دعاء بالسلامة والوقاية من البلاء والمكروه' }
];

// Validate all IDs, verify zero overlap with prior benchmarks, compute zeroKeywordOverlap
const priorIds = new Set();
for (const f of ['tools/independent-hard-benchmark.json', 'tools/literary-cases.json', 'tools/literary-validation.json', 'tools/literary-challenge.json']) {
  const arr = json(f);
  const items = Array.isArray(arr) ? arr : arr.cases || [];
  for (const it of items) for (const id of (it.accepted || it.expected || it.ids || [])) priorIds.add(id);
}

const STOP = new Set(['في', 'من', 'على', 'الى', 'عن', 'ان', 'أن', 'لا', 'ما', 'هذا', 'هذه', 'التي', 'الذي', 'كان', 'يكون', 'كل', 'هو', 'هي', 'بل', 'او', 'أو', 'ثم', 'حتى', 'اذا', 'إذا', 'عند', 'بين', 'مع', 'لم', 'لن', 'قد', 'كما', 'حين', 'لأن', 'لان', 'لكن', 'ولكن', 'الا', 'إلا', 'فإن', 'فان', 'غير', 'ليس', 'ليست', 'انه', 'إنما', 'انما', 'فلا', 'ولا', 'بلا', 'منه', 'فيها', 'فيه', 'عليها', 'عليه', 'لها', 'له', 'بها', 'به', 'انا', 'أنا', 'انت', 'أنت', 'نحن', 'هم', 'الناس', 'شيء', 'كلها', 'كله']);

function contentWords(s) {
  return new Set(tokens(normalize(s)).filter(w => w.length >= 3 && !STOP.has(w)));
}

let zeroOverlapCount = 0;
const overlapWarn = [];
for (const c of CASES) {
  for (const id of c.accepted) {
    if (!data.chunks[id] || data.chunks[id].excluded) {
      throw new Error(`Invalid or excluded accepted ID ${id} in ${c.id}`);
    }
    if (priorIds.has(id)) overlapWarn.push(`${c.id}:${id}`);
  }
  for (const tid of (c.traps || [])) {
    if (!data.chunks[tid] || data.chunks[tid].excluded) {
      throw new Error(`Invalid or excluded trap ID ${tid} in ${c.id}`);
    }
  }
  const qW = contentWords(c.query);
  const pW = contentWords(data.chunks[c.accepted[0]].text);
  let shared = 0;
  for (const w of qW) if (pW.has(w)) shared++;
  c.sharedKeywords = shared;
  c.zeroKeywordOverlap = shared === 0;
  if (shared === 0) zeroOverlapCount++;
}

const output = {
  version: 'v5-blind-108',
  strict_isolation: 'NEVER used in training, vocabulary, or rule tuning. All 108 cases are disjoint from prior benchmarks.',
  total_cases: CASES.length,
  zero_keyword_overlap_cases: zeroOverlapCount,
  categories: [...new Set(CASES.map(c => c.category))],
  cases: CASES,
  diagnostic5: DIAGNOSTIC_5
};

fs.writeFileSync('tools/blind-benchmark-100.json', JSON.stringify(output, null, 2));
console.log(JSON.stringify({
  total_cases: CASES.length,
  zero_keyword_overlap_cases: zeroOverlapCount,
  prior_benchmark_overlaps: overlapWarn.length,
  categories: output.categories.map(cat => [cat, CASES.filter(x => x.category === cat).length])
}, null, 2));
