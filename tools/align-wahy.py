import json,re,zipfile,sys,unicodedata,collections,difflib,hashlib
from pathlib import Path
from lxml import etree
ROOT=Path(__file__).resolve().parents[1]
if len(sys.argv)!=3:raise SystemExit('Usage: python tools/align-wahy.py wahi.epub work-directory')
work=Path(sys.argv[2]);work.mkdir(parents=True,exist_ok=True)
z=zipfile.ZipFile(sys.argv[1])
p=etree.fromstring(z.read('EPUB/package.opf'));m={e.get('id'):e.get('href') for e in p.xpath('//*[local-name()="manifest"]/*')}
sp=[m[e.get('idref')] for e in p.xpath('//*[local-name()="spine"]/*')]
data=json.loads((ROOT/'library-source.html').read_text().split('<script>const DATA=',1)[1].split(';</script>',1)[0])
translation=str.maketrans('أإآٱىؤئة','اااايويه')
def compact(s):
 out=[];loc=[]
 for j,c in enumerate(s):
  for ch in unicodedata.normalize('NFKC',c).translate(translation):
   if 'ء'<=ch<='ي' and ch!='ـ':out.append(ch);loc.append(j)
 return ''.join(out),loc
def clean_chapter(h):
 x=etree.fromstring(z.read('EPUB/'+h))
 title=' '.join(''.join(x.xpath('//*[local-name()="h1"]')[0].itertext()).split())
 body=x.xpath('//*[local-name()="body"]')[0]
 # Remove publisher notes and numeric note references, retaining their tails.
 for e in body.xpath('.//*[local-name()="sup" or contains(concat(" ",normalize-space(@class)," ")," footnote ") or contains(concat(" ",normalize-space(@class)," ")," footnotes ") or @id="footnotes"]'):
  if e.getparent() is not None:
   tail=e.tail or '';prev=e.getprevious()
   if prev is not None:prev.tail=(prev.tail or '')+tail
   else:e.getparent().text=(e.getparent().text or '')+tail
   e.getparent().remove(e)
 text=' '.join(' '.join(body.itertext()).split())
 # Source headings are kept for matching but never returned as stand-alone quote.
 norm,loc=compact(text)
 return title,text,norm,loc
chs=[];ref='';starts=[]
for h in sp[111:]:
 title,txt,norm,loc=clean_chapter(h);starts.append(len(ref));chs.append((h,title,txt,norm,loc));ref+=norm+'!'
print('chapters',len(chs),'clean chars',len(ref),flush=True)
from bisect import bisect_right
K=8
index=collections.defaultdict(list)
for i in range(len(ref)-K+1):
 s=ref[i:i+K]
 if '!' not in s:index[s].append(i)
out=[];scores=[];prev=0
for i,c in enumerate(data['chunks'][11460:],11460):
 q,_=compact(c['text'])
 votes=collections.Counter()
 for j in range(0,len(q)-K+1,2):
  positions=index.get(q[j:j+K],())
  if len(positions)>40:continue
  for p in positions:votes[(p-j)//24]+=1
 opts=[]
 for off,n in votes.most_common(14):
  if n<2:continue
  a=max(0,off*24-80);b=min(len(ref),off*24+len(q)+110)
  # Restrict to chapter at likely offset, avoid matching adjacent chapters
  ci=bisect_right(starts,max(0,off*24+len(q)//2))-1
  a=max(a,starts[ci]);b=min(b,starts[ci]+len(chs[ci][3]))
  if b<=a:continue
  sm=difflib.SequenceMatcher(None,q,ref[a:b],autojunk=False)
  blocks=[(u,v,n) for u,v,n in sm.get_matching_blocks() if n>=5]
  if not blocks:continue
  matched=sum(n for u,v,n in blocks)
  # Allow local line reordering and headers; use first/last substantive anchors.
  substantial=[k for k in blocks if k[2]>=9] or blocks
  left=max(starts[ci],a+substantial[0][1]-min(substantial[0][0],22))
  right=min(starts[ci]+len(chs[ci][3]),a+substantial[-1][1]+substantial[-1][2]+min(len(q)-sum((substantial[-1][0],substantial[-1][2])),22))
  if right-left<15:continue
  # A line/order swap can lower sequential score; unique matching shingles are a second check.
  sub=ref[left:right];sh=set(q[j:j+K] for j in range(len(q)-K+1));sh2=set(sub[j:j+K] for j in range(len(sub)-K+1))
  shscore=len(sh&sh2)/max(1,len(sh))
  quality=.60*(matched/max(1,len(q)))+.40*shscore
  if abs(left-prev)>18000 and i>11462:quality-=.12
  opts.append((quality,left,right,ci,matched/max(1,len(q)),shscore,n))
 if not opts:
  out.append(None);scores.append(0);continue
 qual,left,right,ci,seq,sh,n=max(opts)
 if qual>=.35:prev=left
 scores.append(qual)
 if qual<.40 or n<3:
  out.append(None);continue
 h,title,txt,norm,loc=chs[ci];s=left-starts[ci];e=right-starts[ci]
 x=loc[s];y=loc[e-1]+1
 # Expand to word boundaries, include trailing diacritics and punctuation.
 while x>0 and not txt[x-1].isspace():x-=1
 while y<len(txt) and not txt[y].isspace():y+=1
 snippet=txt[x:y].strip()
 out.append([i,title,snippet,h,x,y,round(qual,3),round(seq,3),round(sh,3)])
 if i%250==0:print(i,round(qual,2),title,flush=True)
print('matched',sum(x is not None for x in out),'quantiles',[(t,sum(v>=t for v in scores)) for t in [.3,.4,.5,.6,.7,.8,.9]],flush=True)
(work/'alignment.json').write_text(json.dumps(out,ensure_ascii=False))
(work/'chapters.json').write_text(json.dumps([{'path':h,'title':t,'text':txt} for h,t,txt,_,_ in chs],ensure_ascii=False))
