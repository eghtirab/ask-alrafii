"""Compare every original row to the corresponding public-domain Hindawi EPUB.
Usage: python tools/audit-all-books.py DIRECTORY BOOKKEY
The directory must contain the publisher EPUBs named per SOURCES below.
"""
from pathlib import Path
from lxml import etree
from bisect import bisect_right
import collections,difflib,hashlib,json,re,sys,unicodedata,zipfile
ROOT=Path(__file__).resolve().parents[1]
SOURCES={
'ward':(0,993,'أوراق الورد','19618179',2012,4,None),
'wahy1':(993,4177,'وحي القلم — الجزء 1','61379142',2014,6,None),
'wahy2':(4177,7324,'وحي القلم — الجزء 2','61379142',2014,6,None),
'masakin':(7324,8393,'كتاب المساكين','80383953',2014,6,None),
'qamar':(8393,8910,'حديث القمر','62581958',2012,4,None),
'ahzan':(8910,9407,'رسائل الأحزان','42928303',2012,4,None),
'raya':(9407,10904,'تحت راية القرآن','60724057',2014,4,None),
'sahab':(10904,11460,'السحاب الأحمر','64285973',2012,4,None),
}
T=str.maketrans('أإآٱىؤئة','اااايويه')
def compact(s):
 out=[];loc=[]
 for j,c in enumerate(s):
  for ch in unicodedata.normalize('NFKC',c).translate(T):
   if 'ء'<=ch<='ي' and ch!='ـ':out.append(ch);loc.append(j)
 return ''.join(out),loc
def remove_node(e):
 p=e.getparent()
 if p is None:return
 tail=e.tail or '';prev=e.getprevious()
 if prev is not None:prev.tail=(prev.tail or '')+tail
 else:p.text=(p.text or '')+tail
 p.remove(e)
def read_chapters(epub,i,j):
 z=zipfile.ZipFile(epub);p=etree.fromstring(z.read('EPUB/package.opf'))
 m={e.get('id'):e.get('href') for e in p.xpath('//*[local-name()="manifest"]/*')}
 sp=[m[e.get('idref')] for e in p.xpath('//*[local-name()="spine"]/*')];out=[]
 for path in sp[i:j]:
  if 'part-' in path:continue
  x=etree.fromstring(z.read('EPUB/'+path));body=x.xpath('//*[local-name()="body"]')[0]
  for e in list(body.xpath('.//*[local-name()="sup" or contains(concat(" ",normalize-space(@class)," ")," footnote ") or contains(concat(" ",normalize-space(@class)," ")," footnotes ") or @id="footnotes"]')):remove_node(e)
  hs=body.xpath('.//*[local-name()="h1"]');title=' '.join(''.join(hs[0].itertext()).split()) if hs else 'تمهيد'
  # Remove publisher title/subtitle and byline from the searchable body.
  for e in list(body.xpath('.//*[local-name()="h1" or contains(concat(" ",normalize-space(@class)," ")," subtitle ")]')):remove_node(e)
  txt=' '.join(' '.join(body.itertext()).split())
  txt=re.sub(r'^بقلم\s+مصطفى\s+صادق\s+الرافعي\s+','',txt)
  n,loc=compact(txt)
  if n:out.append((path,title,txt,n,loc))
 return out
def main():
 work=Path(sys.argv[1]);key=sys.argv[2];lo,hi,book,bid,edition,i,j=SOURCES[key]
 epub=work/(('wahy' if key.startswith('wahy') else key)+'.epub')
 data=json.loads((ROOT/'library-source.html').read_text().split('<script>const DATA=',1)[1].split(';</script>',1)[0])
 chs=read_chapters(epub,i,j);ref='';starts=[]
 for h,title,txt,n,loc in chs:starts.append(len(ref));ref+=n+'!'
 K=8;index=collections.defaultdict(list)
 for i in range(len(ref)-K+1):
  s=ref[i:i+K]
  if '!' not in s:index[s].append(i)
 prev=0;rows=[];exact=0;fuzzy=0;unresolved=0;altered=0;letter_changes=0;chapter_changes=0
 for ix in range(lo,hi):
  c=data['chunks'][ix];q,_=compact(c['text']);best=None
  if len(q)>=20:
   x=ref.find(q)
   if x>=0:
    opts=[x];other=ref.find(q,x+1)
    while other>=0 and len(opts)<10:opts.append(other);other=ref.find(q,other+1)
    x=min(opts,key=lambda y:abs(y-prev));ci=bisect_right(starts,x)-1
    best=(1.,x,x+len(q),ci);exact+=1
   else:
    votes=collections.Counter()
    for k in range(0,len(q)-K+1,3):
     pp=index.get(q[k:k+K],())
     if len(pp)>35:continue
     for p in pp:votes[(p-k)//24]+=1
    opts=[]
    for off,n in votes.most_common(4):
     if n<2:continue
     center=off*24+len(q)//2;ci=bisect_right(starts,max(0,center))-1
     x=max(starts[ci],off*24-70);y=min(starts[ci]+len(chs[ci][3]),off*24+len(q)+90)
     if y<=x:continue
     sm=difflib.SequenceMatcher(None,q,ref[x:y],autojunk=False)
     blocks=[(u,v,n) for u,v,n in sm.get_matching_blocks() if n>=5]
     if not blocks:continue
     m=sum(n for u,v,n in blocks);real=[b for b in blocks if b[2]>=9] or blocks
     l=max(starts[ci],x+real[0][1]-min(real[0][0],18));r=min(starts[ci]+len(chs[ci][3]),x+real[-1][1]+real[-1][2]+min(len(q)-real[-1][0]-real[-1][2],18))
     if r-l<20:continue
     sub=ref[l:r];sh={q[k:k+K] for k in range(len(q)-K+1)};sh2={sub[k:k+K] for k in range(len(sub)-K+1)}
     quality=.60*m/max(len(q),1)+.40*len(sh&sh2)/max(len(sh),1)
     if abs(l-prev)>30000 and ix>lo+2:quality-=.05
     opts.append((quality,l,r,ci))
    if opts:
     best=max(opts)
     if best[0]>=.64:fuzzy+=1
  if not best or best[0]<.64:
   rows.append({'id':ix,'excluded':True,'reason':'unresolved-against-reference','book':book});unresolved+=1;continue
  quality,l,r,ci=best;h,title,txt,n,loc=chs[ci];prev=l;loff=l-starts[ci];roff=r-starts[ci]
  l=loc[loff];r=loc[roff-1]+1
  while l>0 and not txt[l-1].isspace():l-=1
  while r<len(txt) and not txt[r].isspace():r+=1
  # Remove a leading or trailing accidental unmatched word only by preserving the source substring.
  t=txt[l:r];assert t and not re.search('[\u202a-\u202e\u2066-\u2069]',t)
  # An exact compact match may still need restoration of whitespace or diacritics.
  chapter_changes+=title!=c['chapter'];altered+=t!=c['text'];letter_changes+=compact(t)[0]!=q
  actual_book=book
  if key.startswith('wahy'):
   n=int(re.search(r'-(\d+)\.xhtml$',h).group(1));actual_book='وحي القلم — الجزء '+str(1 if n<50 else 2 if n<107 else 3)
  rows.append({'id':ix,'chapter':title,'path':h,'start':l,'end':r,'alignment':round(quality,3),'text':t,'book':actual_book,'original_book':book})
  if ix%500==0:print(key,ix,'exact',exact,'fuzzy',fuzzy,'unresolved',unresolved,flush=True)
 count=sum(not r.get('excluded') for r in rows)
 # Preserve all original IDs and do not invent missing source words.
 assert len(rows)==hi-lo
 out={'source':{'title':book,'publisher':'هنداوي / صفحات','url':f'https://www.safahat.org/books/{bid}/','edition':str(edition),'epub_sha256':hashlib.sha256(epub.read_bytes()).hexdigest(),'rights':'Public domain text'},'first_id':lo,'last_id':hi-1,'reviewed':hi-lo,'corrected':count,'excluded':hi-lo-count,'exact_normalized':exact,'fuzzy_aligned':fuzzy,'display_changed':altered,'letters_or_extent_changed':letter_changes,'chapter_changed':chapter_changes,'chapters':len(chs),'rows':rows}
 (work/(key+'-audit.json')).write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')))
 print(key,'DONE', {k:v for k,v in out.items() if isinstance(v,int)},flush=True)
if __name__=='__main__':main()
