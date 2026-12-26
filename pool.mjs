// Local multi-source nomination and selection (v6.34).
const CHANNELS = ['bridge','semantic', 'distilled', 'phrase', 'lexical', 'card', 'concept'];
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
      .filter(i => (candidates[i].channels?.[ch] || 0) >= (ch==='bridge'?.26:.55) * chanMax[ch])
      .sort((a, b) => (candidates[b].channels[ch] || 0) - (candidates[a].channels[ch] || 0))
      .slice(0, ch==='bridge'?20:12);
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
  for(let i=0;i<candidates.length&&picked.length<size;i++)if(candidates[i].rescue&&!pickedIdx.has(i))take(i);
  // A compact consensus reserve includes highly ranked witnesses before diversity.
  const takeNew=i=>{if(picked.length<size&&!pickedIdx.has(i))take(i)};
  const indices=candidates.map((_,i)=>i);
  const byAgreement=indices.filter(i=>!candidates[i].blocked&&candidates[i].agree>0).sort((a,b)=>candidates[b].agree-candidates[a].agree);
  for(const key of ['distilled','phrase']){
    const ordered=indices.filter(i=>!candidates[i].blocked&&candidates[i].channels?.[key]>0).sort((i,j)=>candidates[j].channels[key]-candidates[i].channels[key]);
    for(const i of ordered.slice(0,4))if(candidates[i].score>=.25*topScore)takeNew(i)
  }
  const alternative=indices.filter(i=>candidates[i].alternative&&!candidates[i].blocked)
    .sort((i,j)=>candidates[j].alternative-candidates[i].alternative);
  // Protect witnesses shared by several sources, then alternate with the fused head.
  for(const i of byAgreement.slice(0,16))takeNew(i);
  // When the best blend lacks consensus, budget more places for alternative readings.
  const weakConsensus=alternative.length>0 && (candidates[0].agree||0)<2;
  const protectedCount=Math.floor((weakConsensus ? .5 : .8)*size);
  for(const i of indices.slice(0,protectedCount))if(eligible.has(i)&&!candidates[i].blocked)takeNew(i);
  for(const i of alternative.slice(0,16))takeNew(i);
  // Give unused seats back to the eligible head before opportunistic channels.
  for(const i of indices.slice(protectedCount,Math.floor(.8*size)))if(eligible.has(i)&&!candidates[i].blocked)takeNew(i);
  // Reserve independent nominations before MMR. Require real support and respect penalties.
  for (const ch of ['distilled','bridge','phrase','semantic','lexical','card','concept']) {
    if(!chanMax[ch])continue;
    const best=[...champions].filter(i=>!candidates[i].blocked && (candidates[i].channels?.[ch]||0)>=(ch==='bridge'?.24:ch==='distilled'?.38:.65)*chanMax[ch] && candidates[i].score>=(ch==='bridge'?.13:.28)*topScore)
      .sort((i,j)=>candidates[j].channels[ch]-candidates[i].channels[ch]||i-j);
    for(const i of best.slice(0, ch==='bridge'?12:ch==='distilled'||ch==='phrase'?6:3)){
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
