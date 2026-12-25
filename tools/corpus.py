"""Shared training-time verification of the corrected corpus."""
from pathlib import Path
import hashlib,json
ROOT=Path(__file__).resolve().parents[1]
def load():
 source=(ROOT/'library-source.html').read_text()
 data=json.loads(source.split('<script>const DATA=',1)[1].split(';</script>',1)[0])
 raw=(ROOT/'corrections'/'index.json').read_bytes();meta=json.loads(raw)
 seen=set()
 for f in meta['files']:
  p=(ROOT/'corrections'/f['path']).read_bytes()
  assert hashlib.sha256(p).hexdigest()==f['sha256']
  rows=json.loads(p);assert len(rows)==f['count']
  for r in rows:
   i=r['id'];c=data['chunks'][i];assert i not in seen and c['book']==r['original_book'];seen.add(i)
   if r.get('excluded'):c.update(text='',themes=[],excluded=True)
   else:
    assert len(r['text'])==r['end']-r['start']
    c.update(text=r['text'],chapter=r['chapter'],book=r['book'],themes=[])
 assert seen==set(range(meta['first_id'],meta['last_id']+1))
 return data,hashlib.sha256(raw).hexdigest()
