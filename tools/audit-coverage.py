"""Measure source coverage and boundary quality, using the seven publisher EPUBs.
Usage: python tools/audit-coverage.py DIRECTORY
Arabic-letter coverage excludes publisher metadata, headings and footnotes; it
includes prefaces, dedications and quoted passages in the edition.
The boundary heuristic identifies likely fragments, not literary quality.
"""
import json,sys,collections,re,statistics,hashlib
from bisect import bisect_left
from pathlib import Path
import importlib.util
ROOT=Path(__file__).resolve().parents[1];work=Path(sys.argv[1])
spec=importlib.util.spec_from_file_location('audit',ROOT/'tools'/'audit-all-books.py');a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
meta=json.loads((ROOT/'corrections'/'index.json').read_text());rows=[r for f in meta['files'] for r in json.loads((ROOT/'corrections'/f['path']).read_text())]
d=json.loads((ROOT/'library-source.html').read_text().split('<script>const DATA=',1)[1].split(';</script>',1)[0])
# Seven books; Wahi includes all three volumes and the introductory letter.
specs=[('ward','أوراق الورد',4),('wahy','وحي القلم',5),('masakin','كتاب المساكين',4),('qamar','حديث القمر',4),('ahzan','رسائل الأحزان',4),('raya','تحت راية القرآن',4),('sahab','السحاب الأحمر',4)]
def owner(book):return 'وحي القلم' if book.startswith('وحي القلم') else book
original_spans={x[0]:x for x in json.loads((work/'alignment.json').read_text()) if x and x[6]>=.60}
# Original coverage for volume 3 is measured before gap extensions.
out=[];gap_rows=[];fragment_examples=[];unmapped=[]
terminal=set('.!?؟…')
for key,book,first in specs:
 chs=a.read_chapters(work/(key+'.epub'),first,None)
 by={h:(title,txt,n,loc) for h,title,txt,n,loc in chs}
 ori={h:bytearray(len(n)) for h,_,_,n,_ in chs}
 corrected={h:bytearray(len(n)) for h,_,_,n,_ in chs}
 active=[r for r in rows if not r.get('excluded') and owner(r['book'])==book]
 metrics=collections.Counter();spans=collections.defaultdict(list);norms=set()
 for r in active:
  h=r['path'];i=r['id'];title,t,n,loc=by[h];q,_=a.compact(r['text'])
  # Each row is a verbatim span of its source; for vols 1/2 the offset
  # is exact. For vol 3 its earlier extractor retained the chapter title.
  if i<11460:
   start=bisect_left(loc,r['start']);end=start+len(q)
   if n[start:end]!=q:start=n.find(q);end=start+len(q)
  else:
   start=n.find(q);end=start+len(q)
  if start<0:
   # Vol.3 extractor retained headings; find a long contiguous substring.
   start=n.find(q[20:]);end=start+len(q)-20
   if start<0:unmapped.append(i);continue
  corrected[h][start:end]=b'\1'*(end-start)
  if i>=11460:
   raw=original_spans.get(i)
   if raw:
    rawq,_=a.compact(raw[2]);l=n.find(rawq)
    if l<0:l=n.find(rawq[20:]);rawq=rawq[20:]
    if l>=0:ori[h][l:l+len(rawq)]=b'\1'*len(rawq)
  else:ori[h][start:end]=b'\1'*(end-start)
  x=loc[start];y=loc[end-1]+1
  while x>0 and not t[x-1].isspace():x-=1
  while y<len(t) and not t[y].isspace():y+=1
  prev=t[:x].rstrip();frag=t[x:y].strip();next_=t[y:].lstrip()
  def ending(s):return s.rstrip('»”")]} ').endswith(tuple(terminal))
  starts_mid=bool(prev) and not ending(prev)
  ends_mid=bool(next_) and not ending(frag)
  metrics['mapped']+=1;metrics['starts_mid']+=starts_mid;metrics['ends_mid']+=ends_mid;metrics['both_mid']+=starts_mid and ends_mid;metrics['either_mid']+=starts_mid or ends_mid
  # Obvious split-word case in raw source text vs known source boundaries.
  old=d['chunks'][i]['text']
  metrics['original_no_terminal']+=not ending(old)
  if q in norms:metrics['exact_duplicate']+=1
  norms.add(q);spans[h].append((start,end,i))
  if starts_mid and ends_mid and len(fragment_examples)<20:
   fragment_examples.append({'id':i,'book':r['book'],'chapter':title,'before':t[max(0,x-50):x],'excerpt':frag[:160],'after':t[y:y+50]})
 # Count mostly-overlapping records within the same source chapter.
 for hh,ss in spans.items():
  prior=[]
  for l,r,i in sorted(ss):
   prior=[p for p in prior if p[1]>l]
   if any((min(r,z)-max(l,y))>=.8*(r-l) and (min(r,z)-max(l,y))>=.8*(z-y) for y,z,_ in prior):metrics['near_duplicate']+=1
   prior.append((l,r,i))
 total=sum(len(x) for x in ori.values());oc=sum(sum(x) for x in ori.values());cc=sum(sum(x) for x in corrected.values())
 chapters=[]
 for h,title,t,n,loc in chs:
  v=ori[h];w=corrected[h];missing=len(v)-sum(v)
  if missing:
   for m in re.finditer(b'\x00+',bytes(v)):
    l,r=m.span()
    if r-l>=100:
     gap_rows.append({'book':book,'chapter':title,'path':h,'missing_arabic_letters':r-l,'sample':t[loc[l]:min(len(t),loc[l]+130)]})
  chapters.append({'chapter':title,'path':h,'letters':len(v),'original_covered':sum(v),'corrected_covered':sum(w)})
 out.append({'book':book,'active_passages':len(active),'source_chapters':len(chs),'source_arabic_letters':total,'original_covered_letters_estimate':oc,'corrected_covered_letters':cc,'original_coverage_percent':round(100*oc/total,3),'corrected_coverage_percent':round(100*cc/total,3),'original_missing_letters_estimate':total-oc,'wholly_unrepresented_chapters':[x['chapter'] for x in chapters if not x['original_covered']],'boundary':dict(metrics),'chapters':chapters})
 print(book,len(active),round(100*oc/total,2),round(100*cc/total,2),'missing',total-oc,'unrepresented',len(out[-1]['wholly_unrepresented_chapters']),'mid',metrics['either_mid'], 'both',metrics['both_mid'],'duplicates',metrics['near_duplicate'])
result={'method':'Coverage of normalized Arabic letters against the actual public-domain publisher EPUBs, by union of matched source intervals. Excludes publisher metadata, headings and explanatory footnotes. Original coverage is an estimate: fuzzy alignment can expand a few letters; vol.3 uses alignments before recovered gap extension. The boundary heuristic does not establish semantic completeness; punctuation conventions, poetry and dialogue can produce false positives.','books':out,'largest_gaps':sorted(gap_rows,key=lambda x:-x['missing_arabic_letters'])[:40],'boundary_examples':fragment_examples,'unmapped_corrected_ids':unmapped,'summary':{'source_letters':sum(b['source_arabic_letters'] for b in out),'original_covered_letters_estimate':sum(b['original_covered_letters_estimate'] for b in out),'corrected_covered_letters':sum(b['corrected_covered_letters'] for b in out),'boundary':dict(sum((collections.Counter(b['boundary']) for b in out),collections.Counter()))}}
(ROOT/'tools'/'coverage-audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
print('SUMMARY',result['summary'],'unmapped',len(unmapped),'GAPS',len(gap_rows))
