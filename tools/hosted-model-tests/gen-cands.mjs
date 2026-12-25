import fs from 'node:fs';
const repo = process.env.HOME + '/workspace/ightirab/ask-rafii-v2/repo/';
const { RafiiEngine } = await import(repo + 'engine.mjs');
const { RafiiStudent } = await import(repo + 'student.mjs');
const { OfflineRetriever } = await import(repo + 'retrieval-v3.mjs');
const { applyFullCorpus } = await import(repo + 'full-corpus.mjs');
const read = p => fs.readFileSync(repo + p);
const json = p => JSON.parse(read(p));
const buf = p => { const b = read(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

const m = json('full-corpus/index.json');
const data = applyFullCorpus(m, m.files.map(f => json('full-corpus/' + f.path)));
const latent = json('full-latent.json');
const student = new RafiiStudent(json('full-student-encoder.json'), buf('full-student-docs.bin'));
data.dim = student.D; data.vec = student.docs;
const cards = { meta: json('full-meaning-cards.json'), bytes: buf('full-meaning-cards.bin') };
const props = { meta: json('full-propositions.json'), bytes: buf('full-propositions.bin') };
const distilled = { meta: json('full-distilled.json'), bytes: buf('full-distilled.bin') };
const engine = new RafiiEngine(data, latent);
const retriever = new OfflineRetriever(engine, student, cards, props, distilled);

const queries = [
  'لا بدّ لنا أن نعتصم بإيماننا ويقيننا عند عواصف الشك',
  'ومهما تناءينا فحتماً سنلتقي كيعقوب وافاه من البعد يوسفه',
  'إن كنت لا تبحث عن أحبابك إلا حين يرحلون فأنت غير جدير بهم',
  'سلامٌ لا يعقبه التفات',
  'فلا بليت بمكروه',
  'ما عدت أعاتب من خذلني، صار سكوتي عنه أبلغ من كل كلامي',
  'كلما ازددت علماً ازددت يقيناً أني لا أعرف شيئاً',
  'تعبت من الناس اللي ما بتفتكرك إلا وقت مصلحتها',
];
const out = queries.map(q => {
  const ranked = retriever.rank(q, { limit: 70 });
  const candidates = ranked.candidates.slice(0, 10).map((c, i) => {
    const ch = data.chunks[c.id];
    return { n: i + 1, id: c.id, book: ch.book, chapter: ch.chapter, text: ch.text };
  });
  console.log(q, '=>', candidates.slice(0, 3).map(c => c.book + '/' + c.chapter).join(' | '));
  return { query: q, candidates };
});
fs.writeFileSync('/tmp/cands.json', JSON.stringify(out, null, 1));
console.log('wrote /tmp/cands.json');
