"""Map existing short teacher embeddings to complete, source-verified excerpts.
The anchor is a retrieval-only signal. It is never shown as an abridged quote.
"""
from pathlib import Path
import json,struct,hashlib
from full_corpus import load
ROOT=Path(__file__).resolve().parents[1];data,digest=load();mapping=json.loads((ROOT/'tools'/'full-id-map.json').read_text());raw=(ROOT/'student-docs.bin').read_bytes();D=64
buf=bytearray();n=0
for old,items in mapping.items():
 old=int(old)
 # Only a strong literal overlap permits this transferred signal.
 for i,frac in items[:2]:
  if frac<.48 or data['chunks'][i]['excluded']:continue
  v=raw[old*D:(old+1)*D];assert len(v)==D
  buf.extend(struct.pack('<HB',i,round(frac*255)));buf.extend(v);n+=1
(ROOT/'full-anchors.bin').write_bytes(buf)
(ROOT/'full-anchors.json').write_text(json.dumps({'version':1,'dimensions':D,'documents':len(data['chunks']),'anchors':n,'record_bytes':D+3,'sha256':hashlib.sha256(buf).hexdigest(),'full_corpus_sha256':digest,'method':'Verified overlap of earlier short source excerpts; never rendered.'},indent=2))
print('Anchors',n,'bytes',len(buf))
