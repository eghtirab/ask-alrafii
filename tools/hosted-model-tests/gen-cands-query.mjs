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
const student = new RafiiStudent(json('full-student-encoder.json'), buf('full-student-docs.bin'));
data.dim = student.D; data.vec = student.docs;
const engine = new RafiiEngine(data, json('full-latent.json'));
const retriever = new OfflineRetriever(engine, student,
  { meta: json('full-meaning-cards.json'), bytes: buf('full-meaning-cards.bin') },
  { meta: json('full-propositions.json'), bytes: buf('full-propositions.bin') },
  { meta: json('full-distilled.json'), bytes: buf('full-distilled.bin') });
const query = process.argv[2];
const ranked = retriever.rank(query, { limit: 70 });
const candidates = ranked.candidates.slice(0, 30).map(c => {
  const ch = data.chunks[c.id];
  return { id: c.id, book: ch.book, chapter: ch.chapter, text: ch.text };
});
const out = { query, selected: ranked.candidates.slice(0, 5).map(c => c.id), candidates };
fs.writeFileSync(repo + 'tools/hosted-model-tests/query-ibrahim-2026-12-25.json', JSON.stringify(out, null, 1));
console.log('top5 local ids', out.selected, 'pool', candidates.length);
console.log(candidates.slice(0,5).map(c=>c.id+' '+c.book+'/'+c.chapter).join('\n'));
