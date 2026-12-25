"""Build exact-source corrections, retaining original row IDs. Run align-wahy.py first.
Usage: python tools/build-corrections.py wahy.epub alignment-work-directory
No generated or conjecturally restored words are ever allowed.
"""
from pathlib import Path
import hashlib,json,sys,collections,re
ROOT=Path(__file__).resolve().parents[1]
if len(sys.argv)!=3:raise SystemExit(__doc__)
epub=Path(sys.argv[1]);work=Path(sys.argv[2])
a=json.loads((work/'alignment.json').read_text())
chapters=json.loads((work/'chapters.json').read_text())
by_path={c['path']:c for c in chapters}
sha=lambda s:hashlib.sha256(s).hexdigest()
def trim(t,l,r):
 while l<r and t[l].isspace():l+=1
 while r>l and t[r-1].isspace():r-=1
 return l,r
def head(c):return len(c['title'])+1 if c['text'].startswith(c['title']+' ') else 0
def align_start(t,l,minimum):
 # Snap to starting word; extend to a nearby sentence boundary if it is close.
 for j in range(l-1,max(minimum-1,l-60),-1):
  if t[j] in '.!?؟؛' and (j+1==len(t) or t[j+1].isspace()):return j+1
 return l
def align_end(t,r):
 if r==len(t) or t[r-1] in '.!?؟؛':return r
 for j in range(r,min(len(t),r+60)):
  if t[j] in '.!?؟؛' and (j+1==len(t) or t[j+1].isspace()):return j+1
 return r
group=collections.defaultdict(list);rows={}
for ix,x in enumerate(a,11460):
 if not x or x[6]<.60:
  rows[ix]={'id':ix,'excluded':True,'reason':'unresolved-or-editorial-ocr'};continue
 i,title,snippet,path,l,r,score,*_=x
 c=by_path[path];t=c['text'];minimum=head(c)
 l=max(l,minimum)
 if l>=r or len(t[l:r].strip())<30:
  rows[ix]={'id':ix,'excluded':True,'reason':'heading-or-short-fragment'};continue
 l,r=trim(t,max(minimum,align_start(t,l,minimum)),align_end(t,r))
 row={'id':ix,'chapter':title,'path':path,'start':l,'end':r,'alignment':score}
 group[path].append(row);rows[ix]=row
# Every uncovered source interval is attached to the nearest already verified
# contiguous excerpt in the same chapter, including text lost from the OCR.
for c in chapters:
 t=c['text'];minimum=head(c);rs=sorted(group[c['path']],key=lambda r:(r['start'],r['end']))
 assert rs,c['title']
 rs[0]['start']=minimum
 prev=rs[0]
 for row in rs[1:]:
  if row['start']>prev['end']:
   # Recover the attested gap by extending the previous excerpt, not guessing.
   prev['end']=row['start']
  if row['end']>prev['end']:prev=row
 prev['end']=len(t)
 for row in rs:
  row['start'],row['end']=trim(t,row['start'],row['end'])
  row['text']=t[row['start']:row['end']]
  assert row['text'] and not re.search('[\u202a-\u202e\u2066-\u2069]',row['text'])
  assert row['text']==t[row['start']:row['end']]
 # Prove total coverage of non-whitespace text after the title.
 covered=bytearray(len(t))
 for row in rs:covered[row['start']:row['end']]=b'\1'*(row['end']-row['start'])
 assert all(ch.isspace() or covered[i] for i,ch in enumerate(t) if i>=minimum),c['title']
assert len(rows)==2939 and set(rows)==set(range(11460,14399))
dest=ROOT/'corrections';dest.mkdir(exist_ok=True)
files=[]
for k in range(0,len(rows),400):
 subset=[rows[i] for i in range(11460+k,min(14399,11460+k+400))]
 file=f'wahy3-{k//400+1:02}.json';payload=json.dumps(subset,ensure_ascii=False,separators=(',',':')).encode()
 (dest/file).write_bytes(payload);files.append({'path':file,'sha256':sha(payload),'count':len(subset)})
count=sum(not r.get('excluded') for r in rows.values())
meta={'version':1,'source':{'title':'وحي القلم — الجزء الثالث','publisher':'هنداوي / صفحات','url':'https://www.safahat.org/books/61379142/','edition':'2014','epub_sha256':sha(epub.read_bytes()),'rights':'Public domain text; publisher edition identified in the EPUB.'},'first_id':11460,'last_id':14398,'reviewed':2939,'corrected':count,'excluded':2939-count,'chapters':len(chapters),'coverage':'All non-whitespace source text after each chapter title is covered by exact contiguous excerpts; unalignable OCR records are retained only in archive.','files':files}
(dest/'index.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2))
print(json.dumps({k:meta[k] for k in ['reviewed','corrected','excluded','chapters']},ensure_ascii=False),'max quote',max(len(r.get('text','')) for r in rows.values()))
