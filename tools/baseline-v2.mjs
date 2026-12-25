// Pure ranking core: usable in a Worker, browser or Node; no remote requests.
const STOP=new Set('من في على الى عن مع بين عند حتى بعد قبل منذ خلال تحت فوق دون هذا هذه ذلك تلك الذي التي الذين اللاتي ما لا لم لن ليس غير ان كان كانت يكون تكون قد كما كل بعض هو هي هم هن انا انت نحن ثم او ام بل و ف ب ك ل يا اذا حين هنا هناك له لها لهم فيه فيها منه منها عليه عليها اليه اليها به بها في انما اي ايضا لماذا كيف هل ماذا عندما لان لكن رغم'.split(' '));
export const normalize=s=>String(s).normalize('NFKC').replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي');
const stem=w=>{w=w.replace(/^(?:وال|فال|بال|كال|لل|ال)(?=.{3,}$)/,'');if(w.length>=5)w=w.replace(/(?:هما|كم|كن|هم|هن|نا|ها|يه|ات)$/,'');if(w.length>=4)w=w.replace(/ة$/,'');return w};
const rawWords=s=>normalize(s).match(/[ء-ي]+/g)||[];
// Match the offline training tokenizer exactly.
const TRAIN_STOP=new Set([...STOP].filter(x=>!['لماذا','كيف','هل','ماذا','عندما','لان','لكن','رغم'].includes(x)));
export function trainTokens(s){return rawWords(s).filter(w=>w.length>=2&&!TRAIN_STOP.has(w)).map(stem).filter(w=>w.length>=2&&!TRAIN_STOP.has(w))}
// The lexical channel preserves tāʾ marbūṭa (الوحدة ≠ وحدها) and short roots (الحب).
const QUERY_NOISE=new Set('اريد اريدان اشعر شعور اشعران كثير الكثير ذلك هذا اجد اجده اجدها اشعرني ياترى وقت عندما حينما ربما احيانا'.split(' '));
export function tokens(s){return rawWords(s).filter(w=>w.length>=2&&!STOP.has(w)).map(w=>{if(['الام','الاب','الوفي','الله'].includes(w))return w;w=w.replace(/^(?:وال|فال|بال|كال|لل|ال)(?=.{2,}$)/,'');if(w.length>=4)w=w.replace(/(?:هما|كم|كن|هم|هن|نا|ها|يه|ات)$/,'');return w}).filter(w=>w.length>=2&&!STOP.has(w)&&!QUERY_NOISE.has(w))}
const uniq=a=>[...new Set(a)];
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const normVec=a=>{let n=0;for(const x of a)n+=x*x;n=Math.sqrt(n)||1;for(let i=0;i<a.length;i++)a[i]/=n;return a};
const dot=(a,b,off=0)=>{let v=0;for(let j=0;j<a.length;j++)v+=a[j]*b[off+j];return v};
const CONCEPTS=[
 ['الغياب والفراق','فراق هجر وداع غياب رحيل نأي ابتعاد بعدت افترق افتراق انقطاع فارق غائب غاب'],
 ['الشوق','شوق اشتياق مشتاق حنين لهفة صبابة لوعة تلهف اشتقت أشتاق توق شغف'],
 ['المحبة','محبة حب أحب حبيب حبيبي محب محبوب عشق هوى غرام مودة أحبها يحب هواه أحببته المحبين'],
 ['الوحدة','وحشة وحدة عزلة اغتراب غربة وحيد انفراد وحيدا غريب استوحش مستوحش توحش'],
 ['الخوف','خوف خشية خائف أخاف أخشى يخاف يخشى نخاف نخشى يخيفنا رهبة هلع فزع قلق وجل'],
 ['الرجاء','أمل رجاء أرجو يرجو راجٍ تفاؤل يرجى مأمول الأمنية'],
 ['الألم','ألم وجع حزن أسى كمد لوعة عذاب شقاء أحزان أحزن بكاء دموع صرخة جراح'],
 ['الرضا','رضا قناعة تسليم راض اطمئنان سكينة طمأنينة سلام قانع راضية'],
 ['القدر','قدر أقدار قضاء بقضاء مقادير غيب مقدور ابتلاء بلاء مصيبة محنة نازلة اقدار'],
 ['الزمن','زمن زمان دهر أيام سنين سنوات عمر ماض حاضر مستقبل امتد مرّ يزداد'],
 ['الفقد','فقد فقدان فقدت أفقد يفقد نفقد فقدته مفقود خسارة ضياع غياب رحيل مات موت وفاة حرمان'],
 ['الذكرى','ذكرى تذكر ذكريات ماض ذاكرة نسيان ينسى طيف خيال أنسى يتذكر ذكرى'],
 ['الإيمان','إيمان يقين توكل الله رب دعاء صلاة عبادة إسلام قرآن خشوع'],
 ['الصبر','صبر يصبر اصبر احتمال احتمل جلد ثبات عزم صابر مثابرة'],
 ['الكرامة','كرامة عزة عز إباء كبرياء أنفة كرامتي مهانة ذل أذل يذل ذلة خضوع استكانة استذلال'],
 ['الوفاء','وفاء الوفي وفيا إخلاص مخلص أمانة عهد أوفياء وفية'],
 ['الصداقة','صديق صداقة رفيق خليل صحبة خلة أصدقاء صديقي أصحابي'],
 ['الخيانة','خيانة يخون خان خائن غدر غادر غدرت غدرا خذلان خذل نفاق'],
 ['الشدة','شدة ضيق محنة كرب مصيبة بلاء شدائد مكروه نائبة نوائب عسر أزمة'],
 ['الندم','ندم ندمت نادم ندامة أسف تحسر حسرة توبة تائب'],
 ['الموت','موت مات ميت وفاة قبر فناء هلاك رحيل آخرة فقدتو'],
 ['العجز','عجز عاجز ضعف ضعيف مستحيل استحالة يستحيل لااستطيع عجزت المستحيلات'],
 ['الجمال','جمال بهاء حسن فتنة سحر جميلة بديع روعة عيون عينين'],
 ['الكلام','كلام قول لفظ كلمات كلمة صمت سكوت لسان بلاغة بيان بوح أقول'],
 ['الناس','ناس قوم مجتمع بشر خلق إنسان أناس الإنسانية جماعتهم الآخرين'],
 ['الخداع','خداع كذب زور رياء نفاق كاذب زيف تمثيل حقيقة صدق يكذب'],
 ['الرحمة','رحمة رأفة شفقة حنان عطف لين عفو مسامحة غفران رأف'],
 ['الحكمة','حكمة عبرة معرفة علم فهم إدراك عقل تفكير بصيرة حكيم العبرة'],
 ['القسوة','قسوة قسوة القلب قاس جفاء جاف قسوة ظلم جور قساوة جفوة'],
 ['الحرية','حرية تحرر قيد قيود قيدت أسر عبودية استعباد أسير سجن'],
 ['الأم','الأم أمي أمه والدة والدتي الأمومة حنان أمنا والدته'],
 ['الأبناء','ولد ولده ولدي ولدها ابن ابنة طفلة طفل رضيع أولاد أبناء بنين ابني'],
 ['الجحود','جحود جحد إنكار ينكر جاحد عقوق كفران نكران معروف إحسان'],
 ['التعلق','تعلق تعلقنا متعلق تشبث تشبثت رغبة تعلقه يتمسك استمساك أتعلق تعلقات تعلقا'],
 ['المعنى والغاية','معنى غاية هدف مغزى قيمة جدوى عبث معنى وجود'],
 ['السعادة','فرح سعادة سرور بهجة لذة ابتسامة ضحك مسرور سعيد'],
 ['العلم والجهل','علم تعلم معرفة جهالة جهل عالم جاهل ثقافة أدب قراءة كتاب'],
 ['الظلم','ظلم جور عدل إنصاف مظلوم ظالم حق حقوق فساد استبداد']
].map(([name,s])=>({name,terms:new Set(tokens(s))}));
// Compact relation patterns preserve a complete thought instead of expanding every theme word.
const RELATIONS=[
 [/كلما|يزداد|يزيد|اشتد|امتد|مع مرور|مع الزمن/, 'ازدياد وتغير بمرور الزمن'],
 [/رغم|مع ان|مع انه|ولكن|لكن|على الرغم|ومع ذلك|ليس.*بل/, 'مفارقة وتضاد'],
 [/بسبب|لان|نتيجة|لكي|حتى يكون|سبب|يجعل|يولد/, 'سبب ونتيجة'],
 [/لو |لولا|لو لم|ليت|اسف|ندم|فات|بعدما/, 'ندم أو تمني أو شرط'],
 [/لا |لم |لن |ليس|ليست|دون|غير /, 'نفي أو استثناء']
];
function clauses(q){const c=q.split(/[؟?!؛;،,\.\n]+|\s+(?=(?:ولكن|لكن|بل|رغم|مع أن|مع انه|لأن|كلما|مع مرور)\s)/).map(s=>s.trim()).filter(s=>tokens(s).length>=2);return c.length>=2?c.slice(0,3):[]}
export function analyze(q){const qs=normalize(q);const t=uniq(tokens(q));const ts=new Set(t);const concepts=CONCEPTS.map((c,i)=>({i,name:c.name,matched:[...c.terms].filter(x=>ts.has(x))})).filter(c=>c.matched.length).sort((a,b)=>b.matched.length-a.matched.length).slice(0,6);return {query:q,terms:t,clauses:clauses(q),concepts,relations:RELATIONS.filter(([r])=>r.test(qs)).map(([,s])=>s)}}
function decode(s){return new Int8Array(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer)}
function relative(scores){let max=0;const ordered=Array.from(scores).sort((a,b)=>a-b);const base=ordered[Math.floor(ordered.length*.55)]||0;max=ordered.at(-1)||0;const denom=max-base;if(denom<1e-7)return new Float32Array(scores.length);return Float32Array.from(scores,s=>clamp((s-base)/denom))}
function lowerClause(vals){if(!vals.length)return 0;return Math.min(...vals)*.65+vals.reduce((a,b)=>a+b,0)/vals.length*.35}
export class RafiiEngine{
 constructor(data,latent=null){
  this.data=data;this.N=data.chunks.length;this.D=data.dim;this.v=decode(data.vec);if(this.v.length!==this.N*this.D)throw Error('Vector index length mismatch');
  this.docs=[];this.post=new Map();this.docLen=new Uint16Array(this.N);this.masks=new BigUint64Array(this.N);let sum=0;
  const conceptByTerm=new Map();CONCEPTS.forEach((c,i)=>c.terms.forEach(t=>{if(!conceptByTerm.has(t))conceptByTerm.set(t,[]);conceptByTerm.get(t).push(i)}));
  data.chunks.forEach((c,i)=>{const ws=tokens(c.text),counts=new Map();ws.forEach(w=>counts.set(w,(counts.get(w)||0)+1));this.docs.push(counts);this.docLen[i]=ws.length;sum+=ws.length;let mask=0n;
    for(const [w,n] of counts){if(!this.post.has(w))this.post.set(w,[]);this.post.get(w).push([i,n]);for(const k of conceptByTerm.get(w)||[])mask|=1n<<BigInt(k)}this.masks[i]=mask});
  this.avgLen=sum/this.N||1;this.conceptDF=CONCEPTS.map((_,k)=>{let n=0;const b=1n<<BigInt(k);for(const m of this.masks)if(m&b)n++;return n});this.latent=latent&&this.initLatent(latent);
 }
 idf(w){const n=this.post.get(w)?.length||0;return Math.log(1+(this.N-n+.5)/(n+.5))}
 bm25(terms){const s=new Float32Array(this.N);for(const w of uniq(terms)){const post=this.post.get(w);if(!post)continue;const weight=this.idf(w);for(const [i,n] of post)s[i]+=weight*(n*2.2)/(n+1.2*(.25+.75*this.docLen[i]/this.avgLen))}return s}
 initLatent(m){if(m.documents!==this.N||m.version!==1)return null;const dim=m.dimensions,raw=decode(m.projection);if(raw.length!==m.terms.length*dim)return null;const ix=new Map(m.terms.map((w,i)=>[w,i])),p=new Float32Array(raw.length);for(let i=0;i<raw.length;i++)p[i]=raw[i]*m.scale[i%dim];this.lat={dim,ix,p,idf:m.idf};const docs=new Float32Array(this.N*dim);
  for(let i=0;i<this.N;i++)docs.set(this.project(trainTokens(this.data.chunks[i].text)),i*dim);return docs;
 }
 project(ws){const {dim,ix,p,idf}=this.lat;const a=new Float32Array(dim),tf=new Map();for(const w of ws)tf.set(w,(tf.get(w)||0)+1);for(const [w,n] of tf){const k=ix.get(w);if(k===undefined)continue;const weight=(1+Math.log(n))*idf[k];for(let j=0;j<dim;j++)a[j]+=weight*p[k*dim+j]}return normVec(a)}
 latentScore(q){if(!this.latent)return null;const a=this.project(trainTokens(q));if(!a.some(x=>x!==0))return null;return Float32Array.from({length:this.N},(_,i)=>dot(a,this.latent,i*a.length))}
 semantic(qv){if(!qv||qv.length!==this.D)return null;return Float32Array.from({length:this.N},(_,i)=>dot(qv,this.v,i*this.D)/127)}
 phraseExpansions(q){const n=' '+rawWords(q).join(' ')+' ';return Object.entries(this.data.para||{}).filter(([k])=>n.includes(' '+rawWords(k).join(' ')+' ')).map(([,v])=>v).slice(0,3)}
 rank(q,{vectors=[],limit=45}={}){
  const a=analyze(q);if(!a.terms.length&&!vectors.length)return {analysis:a,candidates:[],mode:'empty'};
  const expanded=this.phraseExpansions(q);const literal=this.bm25(a.terms),lex=relative(literal);
  const exactTerms=a.terms.filter(w=>this.post.has(w));const denom=exactTerms.reduce((s,w)=>s+this.idf(w),0)||1;
  const ls=this.latentScore(q+' '+expanded.join(' ')),latent=ls&&relative(ls);
  const semRaw=this.semantic(vectors[0]),sem=semRaw&&relative(semRaw);
  const clauseLex=a.clauses.map(c=>relative(this.bm25(tokens(c))));
  const clauseLat=a.clauses.map(c=>this.latentScore(c)).filter(Boolean).map(relative);
  const clauseSem=vectors.slice(1).map(v=>this.semantic(v)).filter(Boolean).map(relative);
  const conceptLex=new Float32Array(this.N);for(let i=0;i<this.N;i++){let found=0,total=0;for(const c of a.concepts){const general=['الناس','الزمن','الكلام','المعنى والغاية','الشدة'].includes(c.name)?.36:1;const w=general*(1+Math.min(c.matched.length,3)*.2)*Math.log(2+this.N/(2+this.conceptDF[c.i]));total+=w;if(this.masks[i]&(1n<<BigInt(c.i)))found+=w}conceptLex[i]=total?found/total:0}
  const n=this.N,candidates=[];
  for(let i=0;i<n;i++){
    const c=this.data.chunks[i],doc=this.docs[i];let coverage=0;for(const w of exactTerms)if(doc.has(w))coverage+=this.idf(w)/denom;
    const cl=a.clauses.length?lowerClause(a.clauses.map((_,j)=>{const l=clauseLex[j]?.[i]||0,k=clauseLat[j]?.[i]||0,e=clauseSem[j]?.[i]||0;return clauseSem.length? .70*e+.18*k+.12*l:clauseLat.length?.65*k+.35*l:l})):0;
    // Semantic meaning is primary. Lexical matching is capped and is never a union of every theme word.
    let score,wt;if(sem){score=.58*sem[i]+.17*(latent?.[i]||0)+.12*lex[i]+.07*coverage+.06*conceptLex[i];wt=latent?1:.83}
    else if(latent){score=a.concepts.length?.32*latent[i]+.22*lex[i]+.12*coverage+.34*conceptLex[i]:.58*latent[i]+.29*lex[i]+.13*coverage;wt=1}
    else {score=.60*lex[i]+.25*coverage+.15*conceptLex[i];wt=1}
    score/=wt;if(a.clauses.length)score=.88*score+.12*cl;
    if(a.concepts.length&&!sem)score*=.38+.62*conceptLex[i];
    if(a.concepts.length>=2&&sem)score*=.84+.16*conceptLex[i];
    // Small bonuses/penalties: do not fake an understanding of authorial stance.
    const text=c.text.trim();const letters=(normalize(text).match(/[ء-ي]/g)||[]).length;
    if(text.length<65)score*=.82;if((text.match(/[\u202a-\u202e]/g)||[]).length>=4)score*=.89;if(letters/Math.max(1,text.length)<.48)score*=.86;
    if(/^(?:الفصل|الجزء|صفحة|فهرس)\s*\d*\s*$/.test(normalize(text)))score*=.1;
    if(expanded.length&&a.terms.some(w=>doc.has(w)))score+=.005;
    const co=a.concepts.length?conceptLex[i]:0;
    candidates.push({id:i,score:clamp(score),semantic:semRaw?.[i]??null,latent:ls?.[i]??null,coverage,concept:co,clause:cl});
  }
  candidates.sort((x,y)=>y.score-x.score||x.id-y.id);
  return {analysis:a,candidates:candidates.slice(0,limit),mode:sem?'e5':latent?'latent':'lexical'}
 }
 select(ranked,{count=5,preferred=[]}={}){
  const chosen=[];const strong=ranked.candidates[0]?.score||0;
  if(strong<.12)return [];
  const pool=ranked.candidates.filter(c=>c.score>=Math.max(.22,strong*.72)&&(ranked.mode==='e5'||!ranked.analysis.concepts.length||c.concept>.18||c.coverage>.45));
  const byId=new Map(pool.map(x=>[x.id,x]));
  const duplicate=(x,y)=>{const a=this.docs[x],b=this.docs[y];let shared=0;for(const w of a.keys())if(b.has(w))shared++;const jac=shared/Math.max(1,a.size+b.size-shared);let dot=0;for(let j=0;j<this.D;j++)dot+=this.v[x*this.D+j]*this.v[y*this.D+j]/16129;return jac>.64||dot>.955};
  const valid=x=>!chosen.some(y=>y.id===x.id||duplicate(x.id,y.id));
  for(const i of preferred){const c=byId.get(i);if(c&&valid(c)&&chosen.length<count)chosen.push(c)}
  for(const c of pool){if(chosen.length>=count)break;if(!valid(c))continue;const o=this.data.chunks[c.id];if(chosen.filter(x=>{const p=this.data.chunks[x.id];return p.book===o.book&&p.chapter===o.chapter}).length>=2)continue;chosen.push(c)}
  for(const c of pool){if(chosen.length>=count)break;if(valid(c))chosen.push(c)}
  return chosen
 }
}
