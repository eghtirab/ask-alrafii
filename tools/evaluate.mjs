import fs from 'node:fs';
import assert from 'node:assert/strict';
import {RafiiEngine,analyze,trainTokens} from './baseline-v2.mjs';
const h=fs.readFileSync(new URL('../library-source.html',import.meta.url),'utf8'),data=JSON.parse(h.split('<script>const DATA=')[1].split(';</script>')[0]);
const latent=JSON.parse(fs.readFileSync(new URL('../latent.json',import.meta.url),'utf8'));
console.time('index');const engine=new RafiiEngine(data,latent);console.timeEnd('index');
assert.equal(engine.N,14399);assert.ok(engine.latent);
assert.deepEqual(trainTokens('والكلماتِ في الحياةِ مع أحبّتي'),['كلم','حيا','احبتي']); // training tokenizer parity
const qs=[
 'الفراق بين المحبين لا ينهي المودة، وكلما امتد الزمن تزداد المحبة ويزداد الشوق اتقادًا',
 'لماذا أشعر بالوحدة رغم وجود الكثير من الناس حولي؟',
 'أخشى الأقدار حين أخافها مع أن الرجاء يجعلها بعيدة عني',
 'أريد أن أتعلم الصبر والرضا بقضاء الله عندما أفقد ما أحب',
 'العلم والجهل وأثرهما في تقدم الأمة',
 'رغم حبها لا أريد أن أذل نفسي في سبيلها',
 'الأم التي فقدت ولدها تعيش في الحزن والذكرى',
 'كيف يختلف الصديق الوفي عن الصديق الذي يخون في وقت الشدة؟',
 'لماذا يتعاظم أثر الكلمة أحيانا أكثر من الفعل؟',
 'مستحيل الوصول إلى من أحب ومع ذلك لا أتوقف عن التعلق به'
];
for(const q of qs){console.time('rank');const result=engine.rank(q),selected=engine.select(result);console.timeEnd('rank');assert.equal(result.mode,'latent');assert.ok(selected.length);assert.equal(new Set(selected.map(x=>x.id)).size,selected.length);assert.ok(selected.every(x=>data.chunks[x.id]&&Number.isFinite(x.score)));console.log('\n'+q+'\n'+selected.slice(0,3).map(x=>`${x.score.toFixed(3)} [${data.chunks[x.id].book}] ${data.chunks[x.id].text}`).join('\n'))}
assert.equal(engine.select(engine.rank('%%%')).length,0);
assert.ok(analyze(qs[0]).clauses.length>=2);
const q=qs[0],first=engine.rank(q).candidates[0],v=Array.from(engine.v.slice(first.id*engine.D,(first.id+1)*engine.D),x=>x/127);const hybrid=engine.rank(q,{vectors:[v]});assert.equal(hybrid.mode,'e5');assert.ok(hybrid.candidates.some(x=>x.id===first.id));
assert.equal(engine.select(hybrid,{preferred:[-1,999999,first.id,first.id]}).filter(x=>x.id===first.id).length,1);
console.log('\nStructural tests passed. Synthetic vector verifies fusion plumbing only; not a model-quality benchmark.');
