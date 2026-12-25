"""Create a complete citation corpus from the seven identified publisher EPUBs.
Usage: python tools/build-full-corpus.py DIRECTORY
Keeps body paragraphs, text, chapter order, and exact character ranges; excludes
publisher metadata, titles (stored separately), explanatory footnotes, and note labels.
This is mechanical source extraction, not human literary editing.
"""
from pathlib import Path
from lxml import etree
from collections import Counter,defaultdict
from bisect import bisect_left
import hashlib,json,re,sys,zipfile,unicodedata,statistics,importlib.util
ROOT=Path(__file__).resolve().parents[1];WORK=Path(sys.argv[1]);DEST=ROOT/'full-corpus';DEST.mkdir(exist_ok=True)
spec=importlib.util.spec_from_file_location('audit',ROOT/'tools'/'audit-all-books.py');a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
BOOKS=[('ward','أوراق الورد','19618179',2012,4),('wahy','وحي القلم','61379142',2014,5),('masakin','كتاب المساكين','80383953',2014,4),('qamar','حديث القمر','62581958',2012,4),('ahzan','رسائل الأحزان','42928303',2012,4),('raya','تحت راية القرآن','60724057',2014,4),('sahab','السحاب الأحمر','64285973',2012,4)]
KEY={b:k for k,b,*_ in BOOKS}
def bookkey(b):return 'wahy' if b.startswith('وحي القلم') else KEY[b]
def sha(b):return hashlib.sha256(b).hexdigest()
def cls(e):return set((e.get('class') or '').split())
def local(e):return etree.QName(e).localname if isinstance(e.tag,str) else ''
def pars(body):
 pieces=[];current=[];kind='prose'
 def flush():
  nonlocal current,kind
  t=' '.join(' '.join(current).split());current=[]
  if t:pieces.append((t,kind))
  kind='prose'
 def walk(e,poetry=False,quoted=False):
  nonlocal kind
  tag=local(e)
  if not tag:return
  cs=cls(e);poem=poetry or 'poetry_container' in cs;quote=quoted or 'blockquote' in cs or tag=='blockquote'
  boundary=tag in {'p','li','h2','h3','h4','h5','br'} or tag=='div' and bool(cs&{'paragraph-block','dialogue','blockquote','poetry_container','attribution','bridge_head_center','part_number','title','para_flushleft'})
  # Nested verse lines remain together in a poem. Paragraphs stay separate.
  if boundary and not poetry:flush()
  if quote:kind='quoted'
  if poem:kind='poetry'
  if tag.startswith('h') and tag[1:].isdigit() or cs&{'part_number','title','attribution','bridge_head_center'}:kind='heading'
  if e.text:current.append(e.text)
  for child in e:
   walk(child,poem,quote)
   if child.tail:current.append(child.tail)
  if boundary and not poetry:flush()
 walk(body);flush()
 return pieces
def source_chapters(key,bid,edition,start):
 epub=WORK/(key+'.epub');z=zipfile.ZipFile(epub)
 p=etree.fromstring(z.read('EPUB/package.opf'));m={e.get('id'):e.get('href') for e in p.xpath('//*[local-name()="manifest"]/*')}
 sp=[m[e.get('idref')] for e in p.xpath('//*[local-name()="spine"]/*')]
 old={x[0]:x for x in a.read_chapters(epub,start,None)}
 for path in sp[start:]:
  if 'part-' in path:continue
  x=etree.fromstring(z.read('EPUB/'+path));body=x.xpath('//*[local-name()="body"]')[0]
  for e in list(body.xpath('.//*[local-name()="sup" or contains(concat(" ",normalize-space(@class)," ")," footnote ") or contains(concat(" ",normalize-space(@class)," ")," footnotes ") or @id="footnotes"]')):a.remove_node(e)
  hs=body.xpath('.//*[local-name()="h1"]');title=' '.join(''.join(hs[0].itertext()).split()) if hs else 'تمهيد'
  for e in list(body.xpath('.//*[local-name()="h1" or contains(concat(" ",normalize-space(@class)," ")," subtitle ")]')):a.remove_node(e)
  # Explicit residual publisher footnote headings, not the substantive word in prose.
  for e in list(body.xpath('.//*[local-name()="h2" or local-name()="h3" or local-name()="h4"]')):
   if ' '.join(''.join(e.itertext()).split())=='هوامش':a.remove_node(e)
  ps=pars(body)
  # The edition's author's byline is metadata, not quoted prose.
  if ps:
   t,k=ps[0];t=re.sub(r'^بقلم\s+مصطفى\s+صادق\s+الرافعي(?:\s+|$)','',t);ps[0]=(t,k)
  ps=[(t,k) for t,k in ps if t]
  text='\n\n'.join(t for t,k in ps)
  if not a.compact(text)[0]:continue
  # Verify no Arabic content was lost relative to the independently used audit extractor
  # other than its retained explicit "هوامش" section header.
  audit_text=old[path][2];audit_norm=a.compact(audit_text)[0];norm,loc=a.compact(text)
  if audit_norm!=norm:
   assert audit_norm==norm+'هوامش' or audit_norm.replace('هوامش','')==norm.replace('هوامش',''),(key,path,title,len(audit_norm),len(norm),audit_text[:120],text[:120])
  assert not re.search('[\u202a-\u202e\u2066-\u2069]',text),(key,path)
  # Record disposition of entire sections clearly authored by others.
  external=(key=='wahy' and path=='Content/preface-1-2.xhtml') or (key=='masakin' and path in {'Content/preface-1-1.xhtml','Content/dedication-1-2.xhtml'})
  attribution='محمد عبده' if external and key=='wahy' else ('محمد سعيد العريان' if external and 'preface' in path else 'أحمد زكي باشا' if external else None)
  book=next(b for k,b,*_ in BOOKS if k==key)
  if key=='wahy':
   n=int(re.search(r'-(\d+)\.xhtml$',path).group(1));book='وحي القلم — الجزء '+str(1 if n<50 else 2 if n<107 else 3)
  yield {'key':key+':'+path,'book':book,'chapter':title,'path':path,'text':text,'external_author':attribution,'paragraphs':ps}
def sent_ranges(t):
 # Do not break within quotes/brackets, decimals or ellipses.
 ranges=[];start=0;depth=0;closers='»”’)]}';opens='«“‘([{'
 for i,c in enumerate(t):
  if c in opens:depth+=1
  if c in closers:depth=max(0,depth-1)
  if c not in '.!?؟':continue
  if c=='.' and (i+1<len(t) and t[i+1]=='.' or i>0 and t[i-1]=='.'):continue
  j=i+1;d=depth
  while j<len(t) and t[j] in closers:
   d=max(0,d-1);j+=1
  if d or (j<len(t) and not t[j].isspace()):continue
  if j-start<30:continue
  ranges.append((start,j));start=j
 if start<len(t):ranges.append((start,len(t)))
 return ranges or [(0,len(t))]
def segment(ch):
 text=ch['text'];ps=ch.pop('paragraphs');out=[];off=0
 for t,kind in ps:
  s=off;e=s+len(t);off=e+2
  if not a.compact(t)[0]:continue # Unicode ornament: retained in source text, not a quote.
  # Whole paragraph first. Only use strong sentence breaks in long prose.
  if len(t)<=670 or kind!='prose':out.append([s,e,kind,'paragraph']);continue
  rs=sent_ranges(t);group=[];l=None;r=None
  for x,y in rs:
   if l is not None and y-l>690 and r-l>=115:group.append((l,r));l=None
   if l is None:l=x
   r=y
  if l is not None:
   if group and r-l<100:group[-1]=(group[-1][0],r)
   else:group.append((l,r))
  for x,y in group:
   while x<y and t[x].isspace():x+=1
   while y>x and t[y-1].isspace():y-=1
   if x<y:out.append([s+x,s+y,kind,'sentence' if len(group)>1 else 'paragraph'])
 # Merge thin prose blocks with adjacent same-type blocks only, without crossing
 # ornamental section breaks, heading metadata, verse, or other speaker markers.
 merged=[]
 for r in out:
  if merged and r[2]==merged[-1][2]=='prose' and ('•••' not in text[merged[-1][1]:r[0]]) and (not text[merged[-1][1]:r[0]].strip()) and (r[1]-merged[-1][0]<=530) and (r[1]-r[0]<100 or merged[-1][1]-merged[-1][0]<100):
   merged[-1][1]=r[1];merged[-1][3]='paragraphs'
  else:merged.append(r)
 # Every normalized Arabic letter is covered exactly once; heading/attribution
 # body records are retained but excluded from answer selection.
 n,loc=a.compact(text);covered=bytearray(len(n));previous=0
 for l,r,kind,boundary in merged:
  assert l>=previous and r>l;previous=r
  x=bisect_left(loc,l);y=bisect_left(loc,r);assert all(v==0 for v in covered[x:y]);covered[x:y]=b'\1'*(y-x)
 assert all(covered),(ch['key'],sum(covered),len(covered))
 ch['ranges']=merged
 return ch
all_ch=[];sources={};per=defaultdict(Counter);new_id=0
for key,book,bid,edition,start in BOOKS:
 epub=WORK/(key+'.epub');sources[key]={'name':'هنداوي / صفحات','title':book,'url':f'https://www.safahat.org/books/{bid}/','edition':edition,'epub_sha256':sha(epub.read_bytes())}
 for ch in source_chapters(key,bid,edition,start):
  ch=segment(ch);ch['first_id']=new_id;new_id+=len(ch['ranges']);all_ch.append(ch)
  stats=per[key];stats['chapters']+=1;stats['arabic_letters']+=len(a.compact(ch['text'])[0]);stats['passages']+=len(ch['ranges'])
  for l,r,kind,b in ch['ranges']:
   stats['excluded_context']+=bool(ch['external_author']) or kind=='heading'
   stats['over_1000']+=r-l>1000;stats['under_80']+=r-l<80;stats['sentence_segments']+=b=='sentence'
# Use readable chapter-based shards with small individual blobs; text stored once.
files=[];batch=[];size=0
def write_batch():
 if not batch:return
 path=f'chapters-{len(files)+1:02}.json';b=json.dumps(batch,ensure_ascii=False,separators=(',',':')).encode();(DEST/path).write_bytes(b)
 files.append({'path':path,'sha256':sha(b),'chapters':len(batch),'passages':sum(len(c['ranges']) for c in batch)})
for ch in all_ch:
 s=len(json.dumps(ch,ensure_ascii=False,separators=(',',':')).encode())
 if batch and size+s>370000:write_batch();batch=[];size=0
 batch.append(ch);size+=s
write_batch()
meta={'version':4,'method':'All seven public-domain editions in publisher spine order; source text with exact nonoverlapping paragraph/sentence offsets; footnote and heading metadata omitted from quoted body; external author and heading ranges retained but not suggested.','documents':new_id,'searchable':new_id-sum(x['excluded_context'] for x in per.values()),'chapters':len(all_ch),'arabic_letters':sum(x['arabic_letters'] for x in per.values()),'sources':sources,'books':{k:dict(v) for k,v in per.items()},'files':files}
(DEST/'index.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2))
# Machine-readable old-to-new overlap map (not deployed to the browser).
oldmeta=json.loads((ROOT/'corrections'/'index.json').read_text());oldrows=[r for f in oldmeta['files'] for r in json.loads((ROOT/'corrections'/f['path']).read_text()) if not r.get('excluded')]
old_by=defaultdict(list)
for r in oldrows:old_by[bookkey(r['book'])+':'+r['path']].append(r)
mapping=[];old_to_new=defaultdict(list);mapped_old=set()
for ch in all_ch:
 n,loc=a.compact(ch['text']);olds=[]
 for old in old_by[ch['key']]:
  q,_=a.compact(old['text']);pos=n.find(q)
  if pos<0:continue
  # On repeated exact text use the source offset as a tie-breaker.
  options=[pos];p=n.find(q,pos+1)
  while p>=0 and len(options)<8:options.append(p);p=n.find(q,p+1)
  pos=min(options,key=lambda p:abs(loc[p]-old['start']));olds.append((pos,pos+len(q),old['id'],old['alignment']));mapped_old.add(old['id'])
 for idx,(l,r,kind,b) in enumerate(ch['ranges']):
  i=ch['first_id']+idx;x=bisect_left(loc,l);y=bisect_left(loc,r);over=[];cov=bytearray(y-x)
  for u,v,oid,q in olds:
   common=max(0,min(y,v)-max(x,u))
   if common<15:continue
   cov[max(x,u)-x:min(y,v)-x]=b'\1'*common
   # Prefer old rows that are largely inside the new passage.
   w=common*q*min(1,common/max(1,v-u)+.25);over.append([oid,round(w,4),common])
   old_to_new[oid].append([i,round(common/max(1,v-u),4)])
  mapping.append({'id':i,'coverage':round(sum(cov)/max(1,y-x),5),'old':over})
assert len(mapping)==new_id
(WORK/'full-mapping.json').write_text(json.dumps(mapping,separators=(',',':')))
(ROOT/'tools'/'full-id-map.json').write_text(json.dumps({k:sorted(v,key=lambda x:-x[1])[:3] for k,v in old_to_new.items()},separators=(',',':')))
lens=[r-l for ch in all_ch for l,r,*_ in ch['ranges']]
hidden=sum(len(a.compact(ch['text'][l:r])[0]) for ch in all_ch for l,r,k,b in ch['ranges'] if ch['external_author'] or k=='heading')
report={'searchable_arabic_letters':meta['arabic_letters']-hidden,'context_only_arabic_letters':hidden,'searchable_coverage_percent':round(100*(meta['arabic_letters']-hidden)/meta['arabic_letters'],6),'method':meta['method'],'documents':new_id,'searchable':meta['searchable'],'chapters':len(all_ch),'arabic_letters':meta['arabic_letters'],'books':meta['books'],'coverage_of_indexed_body':'100% of extracted Arabic letters; range union verified without overlaps','source_reference':'Publisher body; explanatory footnotes, title/byline metadata not treated as author prose. Known external-authored sections are retained but not suggested.','median_chars':statistics.median(lens),'max_chars':max(lens),'over_1000':sum(x>1000 for x in lens),'under_80':sum(x<80 for x in lens),'mapped_prior_rows':len(mapped_old),'new_without_prior_overlap':sum(not m['old'] for m in mapping),'new_at_least_half_prior_coverage':sum(m['coverage']>=.5 for m in mapping)}
(ROOT/'tools'/'full-corpus-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps(report,ensure_ascii=False,indent=2));print('FILES',len(files),'BYTES',sum((DEST/f['path']).stat().st_size for f in files))
