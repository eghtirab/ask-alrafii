"""Adapt the previous compact encoder to the complete source-range corpus.
No API: learn from old quantized teacher targets transferred by verified text overlap.
Newly recovered passages without teacher overlap are encoded directly rather than
pretending their teacher labels exist. Train only on high-overlap new passages.
Usage: python tools/train-full-student.py ALIGNMENT_DIRECTORY
"""
from pathlib import Path
import json,sys,base64,hashlib,numpy as np
from full_corpus import load as full_load
from corpus import load as old_load
from importlib import import_module
from scipy import sparse
# Existing implementation provides identical tokenizer, features and quantizer.
t=import_module('train-student')
ROOT=Path(__file__).resolve().parents[1];WORK=Path(sys.argv[1])
new,manifest_sha=full_load();old,_=old_load();N=len(new['chunks'])
meta=json.loads((ROOT/'student-encoder.json').read_text())
D=meta['dimensions'];H=meta['features']
prior=np.frombuffer((ROOT/'student-docs.bin').read_bytes(),dtype=np.int8).reshape(len(old['chunks']),D).astype(np.float32)/127
W0=np.frombuffer(base64.b64decode(meta['weights']),dtype=np.int8).reshape(H,D).astype(np.float32)*np.array(meta['scale'],np.float32)
idf=np.array(meta['feature_idf'],np.float32)
map_=json.loads((WORK/'full-mapping.json').read_text());assert len(map_)==N
Y=np.zeros((N,D),np.float32);cov=np.array([m['coverage'] for m in map_],np.float32)
for m in map_:
 if m['old']:
  ids=np.array([x[0] for x in m['old']]);w=np.array([x[1] for x in m['old']],np.float32)
  Y[m['id']]=(prior[ids]*w[:,None]).sum(0)/w.sum()
Y=t.normalize_rows(Y)
ws=[t.tokens(c['text']) for c in new['chunks']]
oldws=[t.tokens(c['text']) for c in old['chunks']]
rng=np.random.default_rng(73)
seq=[];targets=[]
for words,y,c,quality in [(w,prior[i],c,1) for i,(w,c) in enumerate(zip(oldws,old['chunks']))]+[(w,Y[i],c,float(cov[i])) for i,(w,c) in enumerate(zip(ws,new['chunks'])) if cov[i]>=.65]:
 if not words or c.get('excluded'):continue
 seq.append(words);targets.append(y)
 if len(words)>=9:
  n=min(len(words),int(rng.integers(6,12)));start=int(rng.integers(0,len(words)-n+1));seq.append(words[start:start+n]);targets.append(y)
X=t.normalize_rows(t.matrix(seq).multiply(idf).tocsr());Z=np.asarray(targets,np.float32)
print('Fine tuning',X.shape,flush=True)
W=W0.copy();m=np.zeros_like(W);v=np.zeros_like(W);step=0
for ep in range(4):
 total=0
 for batch in np.array_split(rng.permutation(X.shape[0]),max(1,int(np.ceil(X.shape[0]/1024)))):
  xb=X[batch];err=xb@W-Z[batch];grad=np.asarray(xb.T@err,np.float32)/len(batch)+.00012*(W-W0)
  step+=1;m=.9*m+.1*grad;v=.999*v+.001*grad*grad
  W-=.0018*(.8**ep)*(m/(1-.9**step))/(np.sqrt(v/(1-.999**step))+1e-7)
  total+=float((err*err).sum())
 print('epoch',ep+1,'MSE',total/(len(seq)*D),flush=True)
del X,Z,seq,targets
NX=t.normalize_rows(t.matrix(ws).multiply(idf).tocsr())
def build(W,name,suffix=''):
 qW,scale=t.quantize(W);encoded=t.normalize_rows(NX@(qW.astype(np.float32)*scale))
 # Blending proportional to source coverage: exact old semantics help where
 # available; uncovered passages rely only on their full text encoder.
 alpha=(.72*cov)[:,None];docs=t.normalize_rows(alpha*Y+(1-alpha)*encoded)
 for i,c in enumerate(new['chunks']):
  if c.get('excluded'):docs[i]=0
 out={k:v for k,v in meta.items() if k not in {'corrections_sha256','corpus_sha256'}}
 out.update(name=name,documents=N,scale=scale.tolist(),weights=base64.b64encode(qW.tobytes()).decode(),full_corpus_sha256=manifest_sha,teacher='Prior supplied E5-derived vectors aligned by verified exact-source overlap; missing passages encoded locally; no API.')
 doc_bytes=np.rint(docs*127).clip(-127,127).astype(np.int8).tobytes();out['docs_sha256']=hashlib.sha256(doc_bytes).hexdigest()
 (ROOT/('full-student-encoder'+suffix+'.json')).write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')))
 (ROOT/('full-student-docs'+suffix+'.bin')).write_bytes(doc_bytes)
build(W,'Rafii Full-Corpus Adapted Student')
build(W0,'Rafii Full-Corpus Frozen Student','-frozen')
print('FINAL',N,'teacher-overlap',sum(cov>0),'high-overlap',sum(cov>=.65),'no-teacher',sum(cov==0),flush=True)
(ROOT/'tools'/'full-student-report.json').write_text(json.dumps({'documents':N,'overlap_documents':int(sum(cov>0)),'high_overlap_training_documents':int(sum(cov>=.65)),'without_teacher':int(sum(cov==0)),'candidate_training_documents':int(len(oldws)+sum(cov>=.65)),'epochs':4,'method':'fine-tune existing local student on previous teacher labels and high-overlap full passages; new passages with no overlap use direct encoder. No LLM or API.'},indent=2))
