"""Combine all seven publisher EPUB audits and the verified vol. 3 OCR restoration.
Run build-corrections.py first, then audit-all-books.py for every SOURCES key.
Usage: python tools/build-all-corrections.py ALIGNMENT_DIRECTORY
"""
import json,hashlib,sys,collections
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];work=Path(sys.argv[1]);dest=ROOT/'corrections'
sha=lambda b:hashlib.sha256(b).hexdigest()
old=json.loads((dest/'index.json').read_text());assert old['version']==1
raw=json.loads((ROOT/'library-source.html').read_text().split('<script>const DATA=',1)[1].split(';</script>',1)[0])
books=[];files=[];seen=set();counts=collections.Counter();reassigned=0
for key in ['ward','wahy1','wahy2','masakin','qamar','ahzan','raya','sahab','wahy3']:
 if key=='wahy3':
  audit={k:v for k,v in old.items() if k!='files'};rows=[]
  for f in old['files']:
   b=(dest/f['path']).read_bytes();assert sha(b)==f['sha256'];rows.extend(json.loads(b))
  for row in rows:row['book']=row['original_book']='وحي القلم — الجزء 3'
  audit['source']['title']='وحي القلم — الجزء 3';audit['display_changed']=audit['corrected'];audit['chapter_changed']=audit['corrected']
 else:
  audit=json.loads((work/(key+'-audit.json')).read_text());rows=audit.pop('rows')
 book=audit['source']['title'];audit['reassigned_volume']=sum(r.get('book',book)!=book and not r.get('excluded') for r in rows);reassigned+=audit['reassigned_volume']
 for row in rows:
  i=row['id'];assert i not in seen and raw['chunks'][i]['book']==book;seen.add(i)
  row['original_book']=book
  if not row.get('excluded'):
   row.setdefault('book',book);counts[row['book']]+=1;assert row['end']-row['start']==len(row['text'])
 # Use moderately-sized plain JSON files so GitHub and reviewers can inspect them.
 for k in range(0,len(rows),650):
  subset=rows[k:k+650];path=f'{key}-{k//650+1:02}.json'
  payload=json.dumps(subset,ensure_ascii=False,separators=(',',':')).encode()
  (dest/path).write_bytes(payload);files.append({'path':path,'sha256':sha(payload),'count':len(subset),'original_book':book})
 books.append(audit)
assert seen==set(range(len(raw['chunks'])))
allowed={f['path'] for f in files}
for p in dest.glob('*.json'):
 if p.name!='index.json' and p.name not in allowed:p.unlink()
meta={'version':2,'first_id':0,'last_id':len(seen)-1,'reviewed':len(seen),'corrected':sum(counts.values()),'excluded':len(seen)-sum(counts.values()),'volume_reassignments':reassigned,'active_by_book':dict(counts),'books':books,'files':files}
(dest/'index.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2))
(ROOT/'tools'/'corpus-audit.json').write_text(json.dumps({k:v for k,v in meta.items() if k!='files'},ensure_ascii=False,indent=2))
print('AUDIT', {k:v for k,v in meta.items() if isinstance(v,int)},'shards',len(files),'sizes',sum((dest/f['path']).stat().st_size for f in files),flush=True)
for book in books:print(book['source']['title'],book['reviewed'],book['corrected'],book['excluded'],book.get('reassigned_volume'))
