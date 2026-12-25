"""Load and verify the new source-range corpus for offline training."""
from pathlib import Path
import json,hashlib
ROOT=Path(__file__).resolve().parents[1]
def load():
 raw=(ROOT/'full-corpus'/'index.json').read_bytes();m=json.loads(raw);chunks=[]
 for f in m['files']:
  b=(ROOT/'full-corpus'/f['path']).read_bytes();assert hashlib.sha256(b).hexdigest()==f['sha256']
  for ch in json.loads(b):
   assert ch['first_id']==len(chunks)
   for l,r,kind,boundary in ch['ranges']:
    chunks.append({'id':len(chunks),'text':ch['text'][l:r],'book':ch['book'],'chapter':ch['chapter'],'kind':kind,'excluded':bool(ch.get('external_author')) or kind=='heading'})
 assert len(chunks)==m['documents']
 return {'chunks':chunks},hashlib.sha256(raw).hexdigest()
