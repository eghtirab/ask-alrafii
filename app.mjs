const $=id=>document.getElementById(id);
const worker=new Worker('./worker.mjs',{type:'module'});
const debugMode=new URLSearchParams(location.search).get('debug')==='1';
let current=0,sequence=0,busy=true,rows=new Map(),selection=[],seen=[],quotePanels=new Map(),chapterPanels=new Map(),mode='',activeQuery='',hasModel=false,lastAnalysis=null,cascadeNote=null;
const status=s=>$('status').textContent=s;
const setBusy=b=>{busy=b;$('go').disabled=b;document.querySelectorAll('.refine').forEach(e=>e.disabled=b||!hasModel)};
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
const modeName=m=>({'student-hybrid':'محرك الرافعي الخاص • بحث على جهازك','latent-hybrid':'المحرك المحلي الاحتياطي','empty':'لم نجد ما يكفي من الشواهد للبحث'})[m]||'البحث المحلي';
function formatBreakdown(b,score){
 if(!b)return '';
 const p=b.penalties||{};
 const pen=p.total>0?` • عقوبات: -${p.total} (نفي ${p.negation}، أدوار ${p.roleFlip}، جدل ${p.polemic}، فخ لفظي ${p.keywordTrap})`:'';
 return `الدرجة ${score.toFixed(3)} — قضية: ${b.proposition} | علاقة: ${b.relation} | موقف ونفي: ${b.stanceNegation} | أدوار: ${b.roles} | استعارة: ${b.metaphor} | نوع الرد: ${b.responseFit} | اكتمال: ${b.completeness} | لفظ مسقوف: ${b.lexicalCapped}${pen}`;
}
function waitingNote(){return el('div','nearby waiting','الرافعي يقلّب أوراقه…')}
function render(ids){
 selection=ids;$('out').replaceChildren();if(cascadeNote)$('out').append(cascadeNote);quotePanels=new Map();chapterPanels=new Map();seen=[...new Set([...seen,...ids])].slice(-50);
 if(!ids.length){status('لم نجد اقتباسًا مناسبًا بما يكفي. جرّب إعادة صياغة السؤال.');return}
 status('من كتب الرافعي:');
 if(debugMode&&lastAnalysis?.proposition){
  const pr=lastAnalysis.proposition;
  const info=el('div','nearby','[وضع التصحيح] نوع الكلام: '+pr.speechAct+' • الإطار: '+(pr.frame||'عام')+' • الرد المطلوب: '+(pr.seeks||[]).join('، '));
  $('out').append(info);
 }
 for(const id of ids){const row=rows.get(id);if(!row)continue;const c=row.chunk,card=el('article','card');card.append(el('p','','«'+c.text+'»'));const src=el('div','src');if(c.kind==='quoted')src.append(el('span','edition','نص منقول ضمن الكتاب'));src.append(el('span','',c.book+' — «'+c.chapter+'»'));if(c.source){const a=el('a','edition','النص المرجعي');a.href=c.source.url;a.target='_blank';a.rel='noopener noreferrer';a.title=c.source.name;src.append(a)}const actions=el('div','actions'),copy=el('button','copy','نسخ'),context=el('button','context','السياق'),refine=el('button','context refine','المزيد من هذا المعنى'),chapter=el('button','context','الفصل كاملًا');copy.type=context.type=refine.type=chapter.type='button';
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(c.text+'\n— ورد في كتاب '+c.book+'، '+c.chapter);copy.textContent='نُسخ ✓'}catch{copy.textContent='تعذر النسخ'}};
  context.onclick=()=>{if(quotePanels.has(id)){const p=quotePanels.get(id);p.hidden=!p.hidden;context.setAttribute('aria-expanded',String(!p.hidden));return}const p=el('div','nearby','جارٍ جلب سياق المقطع…');card.append(p);quotePanels.set(id,p);context.setAttribute('aria-expanded','true');worker.postMessage({kind:'context',id:current,quoteId:id})};
  refine.onclick=()=>{if(busy||!hasModel)return;cascadeNote=null;current=++sequence;setBusy(true);status('جارٍ البحث عن مقاطع أخرى في هذا المعنى…');worker.postMessage({kind:'refine',id:current,query:activeQuery,anchor:id,exclude:seen,debug:debugMode})};
  refine.disabled=!hasModel;context.setAttribute('aria-expanded','false');chapter.onclick=()=>{if(chapterPanels.has(id)){const p=chapterPanels.get(id);p.hidden=!p.hidden;return}const p=el('div','nearby chapter-reader','جارٍ فتح الفصل…');card.append(p);chapterPanels.set(id,p);worker.postMessage({kind:'chapter',id:current,quoteId:id})};actions.append(context,chapter,copy,refine);src.append(actions);card.append(src);
  if(debugMode&&row.breakdown){card.append(el('div','nearby',formatBreakdown(row.breakdown,row.score)))}
  $('out').append(card);
 }
}
worker.onmessage=({data:m})=>{
 if(m.id!==current)return;
 if(m.kind==='ready'){hasModel=m.student;status('المكتبة جاهزة');$('meta').textContent='';setBusy(false);prepareOffline()}
 if(m.kind==='progress')status(m.message);
 if(m.kind==='results'){rows=new Map(m.candidates.map(x=>[x.id,x]));mode=m.mode;lastAnalysis=m.analysis;render(m.selected);$('meta').textContent=debugMode?modeName(mode)+(m.refined?' • استكشاف المعنى المختار':'')+' • وضع التصحيح':'';setBusy(false);if(!m.refined)cascade(m.id,activeQuery,m.candidates)}
 if(m.kind==='context'){const p=quotePanels.get(m.quoteId);if(!p)return;p.replaceChildren(el('div','','المقاطع المجاورة في الفصل، كما وردت في الكتاب:'));for(const c of m.context)p.append(el('p',c.id===m.quoteId?'current':'',c.text))}
 if(m.kind==='chapter'){const p=chapterPanels.get(m.quoteId);if(!p)return;p.replaceChildren(el('h3','',m.chapter.title));const body=el('p','chapter-text');body.append(document.createTextNode(m.chapter.text.slice(0,m.start)),el('mark','chapter-highlight',m.chapter.text.slice(m.start,m.end)),document.createTextNode(m.chapter.text.slice(m.end)));p.append(body);const mark=p.querySelector('mark');if(mark)mark.scrollIntoView({block:'nearest'});}
 if(m.kind==='error'){status('تعذر إتمام البحث. '+(current===0?'أعد تحميل الصفحة.':'جرّب مرة أخرى.'));setBusy(current===0);console.warn(m.message)}
};
worker.onerror=()=>{status('تعذر تشغيل محرك البحث. أعد تحميل الصفحة.');setBusy(true)};
const CASCADE_URL='https://ask-rafii-proxy.eghtirab.workers.dev/';
// Owner link (?owner=TOKEN) stores the token once and strips it from the
// URL; cascade calls then carry it and skip the visitor rate limit.
try{const u=new URL(location.href),t=u.searchParams.get('owner');if(t){localStorage.setItem('rafii-owner',t);u.searchParams.delete('owner');history.replaceState(null,'',u)}}catch{}
// Meaning explanation is owner-only (Ibrahim 2026-12-25): shown when the
// owner token is stored on this device, or with ?debug=1; never to visitors.
const showMeaning=()=>{if(debugMode)return true;try{return !!localStorage.getItem('rafii-owner')}catch{return false}};
const cascadeFailText=d=>debugMode?({'rate-limit':'بلغتَ حدّ أسئلة اليوم؛ هذه نتائج البحث في المؤلفات.','all-layers-failed':'هذه نتائج البحث في المؤلفات.','bad-request':'هذه نتائج البحث في المؤلفات.'}[d?.reason]||'هذه نتائج البحث في المؤلفات.'):'هذه نتائج البحث في المؤلفات.';
async function cascade(id,query,candidates){
 const note=cascadeNote||waitingNote();cascadeNote=note;if(!note.isConnected)$('out').prepend(note);
 // Visible diagnostics (2026-12-25): device failure note must carry
 // status/attempts/bytes/owner so one screenshot settles the cause.
 let diagAttempts=0,diagBytes=0,diagOwner=false;
 try{
  // Candidate text capped at 1200 chars for the Worker payload only;
  // display renders full local text from rows. Lesson extra picks are
  // the only truncated-display risk, accepted at 1200 (long quote).
  // Diversified nomination (Ibrahim 2026-12-25): same-theme questions
  // kept nominating the same ~20 texts. From the local ranked 70, keep
  // top 5 by relevance, then MMR-select to 50 (Ibrahim 2026-12-25: 50 texts) penalising same
  // book/chapter repeats and near-duplicate wording, so the hosted
  // model sees a wider, varied pool instead of one chapter's echoes.
  // Binding guard (Ibrahim): diversity ONLY among genuinely relevant
  // candidates — eligible = top-70 ranked AND score >= 45% of top.
  // Never promote weak/off-theme material for diversity's sake; if
  // fewer than 50 are eligible, pool stays smaller rather than fill
  // with unrelated texts. Penalties mild, top-5 never dropped.
  const wordsOf=t=>new Set(String(t||'').replace(/[\u064b-\u0652]/g,'').split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>2));
  const candWords=candidates.map(x=>wordsOf(x.chunk.text));
  const overlap=(a,b)=>{let n=0;for(const w of a)if(b.has(w))n++;return n/Math.max(1,Math.min(a.size,b.size))};
  const picked=[],pickedIdx=new Set();
  const take=i=>{picked.push(candidates[i]);pickedIdx.add(i)};
  for(let i=0;i<Math.min(5,candidates.length);i++)take(i);
  const topScore=candidates[0]?.score||1;
  while(picked.length<Math.min(50,candidates.length)){
   let best=-1,bestVal=-Infinity;
   for(let i=0;i<Math.min(70,candidates.length);i++){
    if(pickedIdx.has(i))continue;
    if((candidates[i].score||0)<0.45*topScore)continue;
    const c=candidates[i];let pen=0;
    for(const j of pickedIdx){
     const o=candidates[j];
     if(o.chunk.chapter===c.chunk.chapter&&o.chunk.book===c.chunk.book)pen+=0.08;
     else if(o.chunk.book===c.chunk.book)pen+=0.025;
     pen+=0.18*overlap(candWords[i],candWords[j]);
    }
    const val=(c.score/topScore)-pen/Math.max(1,picked.length);
    if(val>bestVal){bestVal=val;best=i}
   }
   if(best<0)break;take(best);
  }
  const pool=picked.map(x=>({id:x.id,book:x.chunk.book,chapter:x.chunk.chapter,text:String(x.chunk.text||'').slice(0,1200)}));
  // XMLHttpRequest, not fetch: the device in-app WebView throws
  // TypeError on fetch to workers.dev consistently (2026-12-25).
  // Simple request (text/plain, no custom headers) avoids CORS
  // preflight; the owner token rides in the JSON body.
  const xhrJSON=(method,url,body,timeout)=>new Promise((resolve,reject)=>{
   const xhr=new XMLHttpRequest();
   xhr.open(method,url,true);
   if(body)xhr.setRequestHeader('Content-Type','text/plain');
   xhr.timeout=timeout;
   const fail=(name,msg)=>{const e=new Error(msg);e.name=name;e.status=xhr.status;e.body=String(xhr.responseText||'').slice(0,120);reject(e)};
   xhr.onload=()=>{try{resolve(JSON.parse(xhr.responseText))}catch(e){fail('ParseError','cascade bad response')}};
   xhr.onerror=()=>fail('NetworkError','cascade network error');
   xhr.ontimeout=()=>fail('TimeoutError','cascade timeout');
   xhr.send(body?JSON.stringify(body):null);
  });
  let owner;try{owner=localStorage.getItem('rafii-owner')||undefined}catch{owner=undefined}
  if(owner&&owner.length>200)owner=undefined; // corrupt-storage guard
  diagOwner=Boolean(owner);
  diagBytes=new Blob([JSON.stringify({query,candidates:pool,owner})]).size;
  // Edge intermittently drops connections even on instant POSTs
  // (measured 2026-12-25: one job answered in 3.2s, the next POST
  // disconnected immediately; same on two phone browsers). So the
  // initial POST gets 5 attempts with 1/2/4/8s backoff.
  const postJob=async()=>{
   let lastErr=null;
   for(let attempt=0;attempt<5;attempt++){
    diagAttempts++;
    try{return await xhrJSON('POST',CASCADE_URL,{query,candidates:pool,owner},30000)}
    catch(e){lastErr=e;if(attempt<4)await new Promise(r=>setTimeout(r,1000*Math.pow(2,attempt)))}
   }
   throw lastErr;
  };
  // Async job: the Worker answers POST immediately with a job id and
  // runs the hosted cascade in the background; poll with short GETs so
  // no single phone connection is held open for the long model call.
  // One failed poll never aborts polling. If a job stays pending past
  // its deadline, re-POST once (new job) and poll another 60s before
  // showing the failure note.
  const pollJob=async(job,ms)=>{
   const deadline=Date.now()+ms;let lastErr=null;
   while(Date.now()<deadline){
    await new Promise(r=>setTimeout(r,2000));
    if(id!==current)return null;
    try{
     const p=await xhrJSON('GET',CASCADE_URL+'?job='+encodeURIComponent(job),null,15000);
     if(!p.pending)return p;
    }catch(e){lastErr=e}
   }
   return {pending:true,lastErr};
  };
  let d=await postJob();
  if(d&&d.pending&&d.job){
   /* keep flipping-pages animation while polling */
   let r=await pollJob(d.job,90000);
   if(r===null)return;
   if(r.pending){
    d=await postJob();
    if(d&&d.pending&&d.job){
     r=await pollJob(d.job,60000);
     if(r===null)return;
     if(r.pending)throw r.lastErr||Object.assign(new Error('cascade poll timeout'),{name:'TimeoutError'});
     d=r;
    }
   }else d=r;
  }
  if(id!==current)return;
  if(!d.ok||!Array.isArray(d.ids)||!d.ids.length){note.textContent=cascadeFailText(d);return}
  // lesson-memory quotations the local top-20 missed arrive verbatim in extra
  for(const p of d.extra||[])if(!rows.has(p.id))rows.set(p.id,{id:p.id,chunk:{book:p.book,chapter:p.chapter,text:p.text}});
  const ids=d.ids.filter(x=>rows.has(x));if(!ids.length){note.textContent=cascadeFailText(d);return}
  cascadeNote=null;note.remove();render(ids);
  const sourceName={gemini:'Gemini',groq:'Groq',gemma:'Gemma',cloudflare:'Cloudflare',openrouter:'OpenRouter',memory:'ذاكرة الدروس','memory-lessons':'ذاكرة الدروس'}[d.source];
  if(showMeaning()&&d.meaning){const info=el('div','nearby','فهم النص: '+d.meaning+(sourceName?'  •  أجاب عبر: '+sourceName:''));$('out').prepend(info)}
  else if(debugMode&&sourceName){const info=el('div','nearby','أجاب عبر: '+sourceName);$('out').prepend(info)}
  $('meta').textContent='من كتب الرافعي';
 }catch(e){if(id===current)note.textContent=debugMode?('تعذّر الاتصال؛ هذه نتائج البحث في المؤلفات. ('+(e?.name||'Error')+' status='+(e?.status??'?')+' attempts='+diagAttempts+' bytes='+diagBytes+' owner='+(diagOwner?'yes':'no')+(e?.body?' body='+e.body:'')+')'):'هذه نتائج البحث في المؤلفات.'}
}
function ask(){const q=$('q').value.trim();if(busy||!q)return;current=++sequence;activeQuery=q;seen=[];setBusy(true);$('out').replaceChildren();cascadeNote=waitingNote();$('out').append(cascadeNote);$('meta').textContent='';status('الرافعي يقلّب أوراقه…');worker.postMessage({kind:'rank',id:current,query:q,debug:debugMode})}
async function prepareOffline(){
 if(!('serviceWorker' in navigator))return;
 try{const reg=await navigator.serviceWorker.register('./service-worker.js');reg.update().catch(()=>{});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(sessionStorage.getItem('rafii-sw-reloaded'))return;sessionStorage.setItem('rafii-sw-reloaded','1');location.reload()});
  const ready=await navigator.serviceWorker.ready;if(ready.active&&debugMode)$('offline-status').textContent='المكتبة محفوظة على هذا الجهاز.'}
 catch{if(debugMode)$('offline-status').textContent='يحتاج فتح الصفحة مجددًا إلى اتصال بالإنترنت.'}
}
// Owner-only visit counter (Ibrahim, 2026-12-25): every visitor load
// counts (repeat opens too); the owner's own opens never count and
// only the owner sees «زيارات: N (اليوم M)». Fire-and-forget XHR.
try{
 let ownerTok=null;try{ownerTok=localStorage.getItem('rafii-owner')}catch{}
 if(ownerTok&&ownerTok.length>200)ownerTok=null;
 const vx=new XMLHttpRequest();
 if(ownerTok){
  vx.open('GET',CASCADE_URL+'?stats=1',true);
  vx.setRequestHeader('X-Owner-Token',ownerTok);
  vx.onload=()=>{try{const d=JSON.parse(vx.responseText);if(d.ok){const v=$('visit-stats');v.textContent='زيارات: '+d.total+' (اليوم '+d.today+')';v.hidden=false}}catch{}};
  vx.send(null);
 }else{
  // Dedupe: SW controllerchange reload / iframe re-entry within 10s
  // must not count one open as two visits (Ibrahim, 2026-12-25).
  const last=Number(sessionStorage.getItem('rafii-visit-at')||0);
  if(Date.now()-last<10000)throw 0;
  sessionStorage.setItem('rafii-visit-at',String(Date.now()));
  vx.open('POST',CASCADE_URL+'?visit=1',true);
  vx.setRequestHeader('Content-Type','text/plain');
  vx.send('{}');
 }
}catch{}
try{const tok=localStorage.getItem('rafii-owner');if(tok&&tok.length<=200){const b=$('visitor-questions-btn');b.hidden=false;b.onclick=()=>{const x=new XMLHttpRequest();x.open('GET',CASCADE_URL+'?questions=1',true);x.setRequestHeader('X-Owner-Token',tok);x.onload=()=>{try{const d=JSON.parse(x.responseText);const box=$('visitor-questions');box.hidden=false;box.textContent='';(d.questions||[]).forEach(q=>{const div=document.createElement('div');div.textContent=(q.at?new Date(q.at).toLocaleString('ar')+' — ':'')+q.query;box.appendChild(div)});if(!(d.questions||[]).length)box.textContent='لا أسئلة بعد'}catch{}};x.send(null)}}}catch{}
$('form').onsubmit=e=>{e.preventDefault();ask()};
worker.postMessage({kind:'init',id:0});
