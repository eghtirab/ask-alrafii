// Multi-source candidate union (Ibrahim 2026-12-25): the blended local
// score alone can bury a passage that one channel (student/proposition,
// distilled paraphrases, lexical, meaning-cards, concepts) ranks first.
// Union = blended-relevant set + each channel's champions, deduped,
// then MMR-diversified to 50. Diversity only among relevant material:
// blended candidates need >=45% of top score; channel champions need
// >=55% of their channel's best. Top-5 blended never dropped.
const CHANNELS = ['semantic', 'distilled', 'phrase', 'lexical', 'card', 'concept'];
export function selectPool(candidates, size = 50) {
  if (!candidates.length || size<=0) return [];
  const topScore = candidates[0].score || 1;
  const chanMax = {}, chanNorm = candidates.map(() => 0);
  for (const ch of CHANNELS) {
    chanMax[ch] = Math.max(0, ...candidates.map(c => c.channels?.[ch] || 0));
  }
  candidates.forEach((c, i) => {
    for (const ch of CHANNELS) {
      if (chanMax[ch] > 0) chanNorm[i] = Math.max(chanNorm[i], (c.channels?.[ch] || 0) / chanMax[ch]);
    }
  });
  const eligible = new Set(), champions = new Set();
  candidates.forEach((c, i) => { if (i < 70 && (c.score || 0) >= 0.45 * topScore) eligible.add(i); });
  for (const ch of CHANNELS) {
    if (!chanMax[ch]) continue;
    const order = candidates.map((c, i) => i)
      .filter(i => (candidates[i].channels?.[ch] || 0) >= 0.55 * chanMax[ch])
      .sort((a, b) => (candidates[b].channels[ch] || 0) - (candidates[a].channels[ch] || 0))
      .slice(0, 12);
    for (const i of order) champions.add(i);
  }
  const wordsOf = t => new Set(String(t || '').replace(/[ً-ْ]/g, '').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2));
  const candWords = candidates.map(x => wordsOf(x.chunk?.text));
  const overlap = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.max(1, Math.min(a.size, b.size)); };
  const picked = [], pickedIdx = new Set();
  const penalties=new Float64Array(candidates.length), evaluated=new Uint16Array(candidates.length);
  const pickedIdxOrder=[];
  const take = i => { pickedIdxOrder.push(i); picked.push(candidates[i]); pickedIdx.add(i); };
  for (let i = 0; i < Math.min(5,size, candidates.length); i++) take(i);
  // Reserve independent nominations before MMR. Require real support and respect penalties.
  for (const ch of ['distilled','phrase','semantic','lexical','card','concept']) {
    if(!chanMax[ch])continue;
    const best=[...champions].filter(i=>!candidates[i].blocked && (candidates[i].channels?.[ch]||0)>=.65*chanMax[ch] && candidates[i].score>=.28*topScore)
      .sort((i,j)=>candidates[j].channels[ch]-candidates[i].channels[ch]||i-j);
    for(const i of best.slice(0, ch==='distilled'||ch==='phrase'?6:3)){
      if(picked.length<size&&!pickedIdx.has(i))take(i);
    }
  }
  const phaseA = Math.min(size - 8, candidates.length);
  while (picked.length < Math.min(size, candidates.length)) {
    const active = picked.length < phaseA ? eligible : champions;
    let best = -1, bestVal = -Infinity;
    for (const i of active) {
      if (pickedIdx.has(i) || (candidates[i].blocked && !eligible.has(i))) continue;
      const c = candidates[i]; let pen = penalties[i];
      while(evaluated[i]<picked.length){
        const j=pickedIdxOrder[evaluated[i]++];
        const o = candidates[j];
        if (o.chunk?.chapter === c.chunk?.chapter && o.chunk?.book === c.chunk?.book) pen += 0.08;
        else if (o.chunk?.book === c.chunk?.book) pen += 0.025;
        pen += 0.18 * overlap(candWords[i], candWords[j]);
      }
      penalties[i]=pen;
      const val = 0.85 * ((c.score || 0) / topScore) + 0.15 * chanNorm[i] - pen / Math.max(1, picked.length);
      if (val > bestVal) { bestVal = val; best = i; }
    }
    if (best < 0) {
      let added = false;
      candidates.forEach((c, i) => { if (!added && i < 100 && !pickedIdx.has(i) && (c.score || 0) >= 0.30 * topScore) { eligible.add(i); champions.add(i); added = true; } });
      if (!added) break; continue;
    }
    take(best);
  }
  return picked;
}
