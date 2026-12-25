const $=id=>document.getElementById(id);
const worker=new Worker('./worker.mjs',{type:'module'});
let current=0,sequence=0,busy=true,rows=new Map(),selection=[],seen=[],quotePanels=new Map(),chapterPanels=new Map(),mode='',activeQuery='',hasModel=false;
const status=s=>$('status').textContent=s;
const setBusy=b=>{busy=b;$('go').disabled=b;document.querySelectorAll('.refine').forEach(e=>e.disabled=b||!hasModel)};
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
const modeName=m=>({'student-hybrid':'محرك الرافعي الخاص • بحث على جهازك','latent-hybrid':'المحرك المحلي الاحتياطي','empty':'لم نجد ما يكفي من الشواهد للبحث'})[m]||'البحث المحلي';
function render(ids){
 selection=ids;$('out').replaceChildren();quotePanels=new Map();chapterPanels=new Map();seen=[...new Set([...seen,...ids])].slice(-50);
 if(!ids.length){status('لم نجد اقتباسًا مناسبًا بما يكفي. جرّب إعادة صياغة السؤال.');return}
 status('من كتب الرافعي:');
 for(const id of ids){const row=rows.get(id);if(!row)continue;const c=row.chunk,card=el('article','card');card.append(el('p','','«'+c.text+'»'));const src=el('div','src');if(c.kind==='quoted')src.append(el('span','edition','نص منقول ضمن الكتاب'));src.append(el('span','',c.book+' — «'+c.chapter+'»'));if(c.source){const a=el('a','edition','النص المرجعي');a.href=c.source.url;a.target='_blank';a.rel='noopener noreferrer';a.title=c.source.name;src.append(a)}const actions=el('div','actions'),copy=el('button','copy','نسخ'),context=el('button','context','السياق'),refine=el('button','context refine','المزيد من هذا المعنى'),chapter=el('button','context','الفصل كاملًا');copy.type=context.type=refine.type=chapter.type='button';
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(c.text+'\n— ورد في كتاب '+c.book+'، '+c.chapter);copy.textContent='نُسخ ✓'}catch{copy.textContent='تعذر النسخ'}};
  context.onclick=()=>{if(quotePanels.has(id)){const p=quotePanels.get(id);p.hidden=!p.hidden;context.setAttribute('aria-expanded',String(!p.hidden));return}const p=el('div','nearby','جارٍ جلب سياق المقطع…');card.append(p);quotePanels.set(id,p);context.setAttribute('aria-expanded','true');worker.postMessage({kind:'context',id:current,quoteId:id})};
  refine.onclick=()=>{if(busy||!hasModel)return;current=++sequence;setBusy(true);status('جارٍ البحث عن مقاطع أخرى في هذا المعنى…');worker.postMessage({kind:'refine',id:current,query:activeQuery,anchor:id,exclude:seen})};
  refine.disabled=!hasModel;context.setAttribute('aria-expanded','false');chapter.onclick=()=>{if(chapterPanels.has(id)){const p=chapterPanels.get(id);p.hidden=!p.hidden;return}const p=el('div','nearby chapter-reader','جارٍ فتح الفصل…');card.append(p);chapterPanels.set(id,p);worker.postMessage({kind:'chapter',id:current,quoteId:id})};actions.append(context,chapter,copy,refine);src.append(actions);card.append(src);$('out').append(card);
 }
}
worker.onmessage=({data:m})=>{
 if(m.id!==current)return;
 if(m.kind==='ready'){hasModel=m.student;status('المكتبة جاهزة — '+m.documents.toLocaleString('ar')+' اقتباسًا متاحًا');$('meta').textContent=m.student?'محرك الرافعي الخاص جاهز دون خدمات خارجية':'البحث المحلي الاحتياطي جاهز';setBusy(false);prepareOffline()}
 if(m.kind==='progress')status(m.message);
 if(m.kind==='results'){rows=new Map(m.candidates.map(x=>[x.id,x]));mode=m.mode;render(m.selected);$('meta').textContent=modeName(mode)+(m.refined?' • استكشاف المعنى المختار':'');setBusy(false)}
 if(m.kind==='context'){const p=quotePanels.get(m.quoteId);if(!p)return;p.replaceChildren(el('div','','المقاطع المجاورة في الفصل، كما وردت في الفهرس:'));for(const c of m.context)p.append(el('p',c.id===m.quoteId?'current':'',c.text))}
 if(m.kind==='chapter'){const p=chapterPanels.get(m.quoteId);if(!p)return;p.replaceChildren(el('h3','',m.chapter.title));const body=el('p','chapter-text');body.append(document.createTextNode(m.chapter.text.slice(0,m.start)),el('mark','chapter-highlight',m.chapter.text.slice(m.start,m.end)),document.createTextNode(m.chapter.text.slice(m.end)));p.append(body);const mark=p.querySelector('mark');if(mark)mark.scrollIntoView({block:'nearest'});}
 if(m.kind==='error'){status('تعذر إتمام البحث. '+(current===0?'أعد تحميل الصفحة.':'جرّب مرة أخرى.'));setBusy(current===0);console.warn(m.message)}
};
worker.onerror=()=>{status('تعذر تشغيل محرك البحث. أعد تحميل الصفحة.');setBusy(true)};
function ask(){const q=$('q').value.trim();if(busy||!q)return;current=++sequence;activeQuery=q;seen=[];setBusy(true);$('out').replaceChildren();$('meta').textContent='';status('جارٍ فهم النص والبحث في المؤلفات…');worker.postMessage({kind:'rank',id:current,query:q})}
async function prepareOffline(){
 if(!('serviceWorker' in navigator))return;
 try{await navigator.serviceWorker.register('./service-worker.js');const reg=await navigator.serviceWorker.ready;if(reg.active)$('offline-status').textContent='المكتبة محفوظة على هذا الجهاز للعمل دون إنترنت.'}
 catch{$('offline-status').textContent='يحتاج فتح الصفحة مجددًا إلى اتصال بالإنترنت.'}
}
$('form').onsubmit=e=>{e.preventDefault();ask()};
document.querySelectorAll('.chip').forEach(c=>c.onclick=()=>{if(busy)return;$('q').value=c.textContent;ask()});
worker.postMessage({kind:'init',id:0});
