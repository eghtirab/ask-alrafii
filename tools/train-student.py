"""Distill a compact local Arabic passage encoder from the supplied E5 vectors.
No model download, paid API, or external trainer is required. Requires numpy/scipy.
The held-out test measures retrieval of partial unseen passages, not literary comprehension.
"""
from pathlib import Path
from corpus import load
import json, base64, re, unicodedata, hashlib, time
from collections import Counter
import numpy as np
from scipy import sparse
from scipy.linalg import eigh

ROOT=Path(__file__).resolve().parents[1]
H=8192; D=64; SEED=51
STOP=set('من في علي الي عن مع بين عند حتي بعد قبل منذ خلال تحت فوق هذا هذه ذلك تلك الذي التي الذين اللاتي ما ان كان كانت يكون تكون قد كما كل بعض هو هي هم هن انا انت نحن ثم او ام و ف ب ك ل يا اذا حين هنا هناك له لها لهم فيه فيها منه منها عليه عليها اليه اليها به بها انما اي ايضا لماذا كيف هل ماذا عندما اريد اشعر شعور كثير الكثير ياتري ربما احيانا وقت'.split())
REL=set('لا لم لن ليس ليست غير دون بل لكن ولكن رغم لان كلما لو لولا'.split())

def normalize(s):
 s=unicodedata.normalize('NFKC',s)
 s=re.sub(r'[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200e\u200f\u202a-\u202e\u2066-\u2069]','',s)
 return s.translate(str.maketrans('أإآٱىؤئ','اااايوي'))

def tokens(s):
 out=[]
 for w in re.findall(r'[ء-ي]+',normalize(s)):
  if len(w)<2 or w in STOP:continue
  if w not in {'الام','الاب','الوفي','الله'}:
   w=re.sub(r'^(?:وال|فال|بال|كال|لل|ال)(?=.{2,}$)','',w)
   # Retain short roots and the feminine ending; character features handle variation.
   if len(w)>=5:w=re.sub(r'(?:هما|كم|كن|هم|هن|نا|ها|يه|ات|ون|ين)$','',w)
  if len(w)>=2 and w not in STOP:out.append(w)
 return out[:200]

def fnv(s):
 h=2166136261
 for c in s:h=((h^ord(c))*16777619)&0xffffffff
 return h

def features(ws):
 counts={}
 def add(s,v):
  h=fnv(s);i=h&(H-1);counts[i]=counts.get(i,0)+(v if h&0x80000000==0 else -v)
 prev=None
 for w in ws:
  add('w:'+w,1.7 if w not in REL else .9)
  p='^'+w+'$'
  for n in (3,4):
   for i in range(len(p)-n+1):add('c:'+p[i:i+n],.6 if n==3 else .8)
  if prev:add('b:'+prev+' '+w,.9)
  prev=w
 return counts

def matrix(seqs):
 rows=[];cols=[];vals=[]
 for i,ws in enumerate(seqs):
  for j,v in features(ws).items():
   if abs(v)>1e-6:
    rows.append(i);cols.append(j);vals.append(np.sign(v)*np.log1p(abs(v)))
 return sparse.csr_matrix((np.array(vals,dtype=np.float32),(rows,cols)),shape=(len(seqs),H),dtype=np.float32)

def normalize_rows(x):
 if sparse.issparse(x):
  norms=np.sqrt(np.asarray(x.multiply(x).sum(1)).ravel());return x.multiply((1/np.maximum(norms,1e-6))[:,None]).tocsr()
 return x/np.maximum(np.linalg.norm(x,axis=1,keepdims=True),1e-6)

def fit(ws,Y,ids,epochs=14):
 rng=np.random.default_rng(SEED)
 seq=[];labels=[]
 for i in ids:
  w=ws[i]
  if not w:continue
  seq.append(w);labels.append(i)
  # Queries are much shorter than passages. Train with contiguous spans
  # and content-word dropout; never use unseen evaluation labels.
  if len(w)>=7:
   n=min(len(w),int(rng.integers(5,13)));start=int(rng.integers(0,len(w)-n+1))
   seq.append(w[start:start+n]);labels.append(i)
  if len(w)>=5:
   n=min(len(w),int(rng.integers(3,8)));idx=sorted(rng.choice(len(w),n,replace=False).tolist())
   seq.append([w[j] for j in idx]);labels.append(i)
 X=matrix(seq);del seq
 df=np.bincount(X.indices,minlength=H);idf=np.log1p((X.shape[0]+1)/(df+1)).astype(np.float32)
 # A feature absent from training cannot provide semantic evidence.
 idf[df==0]=0
 X=normalize_rows(X.multiply(idf).tocsr());Z=Y[np.array(labels)]
 print('Training',X.shape,'nnz',X.nnz,'epochs',epochs,flush=True)
 # Fit a regularized linear student with an adaptive mini-batch optimizer.
 W=np.zeros((H,D),np.float32);m=np.zeros_like(W);v=np.zeros_like(W);t=0
 for ep in range(epochs):
  loss=0
  for batch in np.array_split(rng.permutation(X.shape[0]),max(1,int(np.ceil(X.shape[0]/1024)))):
   xb=X[batch];pred=xb@W;err=pred-Z[batch]
   grad=np.asarray(xb.T@err,dtype=np.float32)/len(batch)+np.float32(.00004)*W
   t+=1;m=.9*m+.1*grad;v=.999*v+.001*grad*grad
   lr=.014*(.45+.55*(1-ep/max(1,epochs)))
   W-=lr*(m/(1-.9**t))/(np.sqrt(v/(1-.999**t))+1e-7)
   loss+=float(np.sum(err*err))
  if ep==0 or (ep+1)%4==0 or ep==epochs-1:print(' epoch',ep+1,'MSE',round(loss/(X.shape[0]*D),5),flush=True)
 return W,idf

def quantize(W):
 scale=np.maximum(np.max(np.abs(W),axis=0)/127,1e-8)
 return np.rint(W/scale).clip(-127,127).astype(np.int8),scale

def evaluate(qs,target_ids,W,idf,Y):
 X=normalize_rows(matrix(qs).multiply(idf).tocsr());qW,scale=quantize(W)
 Q=normalize_rows(X@(qW.astype(np.float32)*scale))
 # Quantized document vectors are the actual deployed index.
 doc=np.rint(Y*127).clip(-127,127).astype(np.int8).astype(np.float32)/127
 scores=Q@doc.T;actual=scores[np.arange(len(target_ids)),target_ids]
 ranks=1+np.sum(scores>actual[:,None],axis=1)
 return {'queries':len(ranks),'recall@1':float(np.mean(ranks<=1)),'recall@5':float(np.mean(ranks<=5)),'recall@10':float(np.mean(ranks<=10)),'mrr@10':float(np.mean(np.where(ranks<=10,1/ranks,0))),'median_rank':float(np.median(ranks))}

def main():
 data,corrections_sha=load();valid=np.array([i for i,c in enumerate(data['chunks']) if not c.get('excluded')])
 v=np.frombuffer(base64.b64decode(data['vec']),dtype=np.int8).reshape(len(data['chunks']),data['dim']).astype(np.float32)
 v=normalize_rows(v)
 ws=[tokens(c['text']) for c in data['chunks']]
 # Hold out chapters to prevent training on neighboring passages of the same chapter.
 groups=[c['book']+'\x1f'+c['chapter'] for c in data['chunks']]
 test=np.array([i for i in valid if (int(hashlib.sha256(groups[i].encode()).hexdigest()[:8],16)%10)==0 and len(ws[i])>=10])
 train=np.array([i for i in valid if (int(hashlib.sha256(groups[i].encode()).hexdigest()[:8],16)%10)!=0])
 assert len(test)>200
 # Fit PCA on training chapters only. Centering reduces common-vector effects.
 def project(base):
  center=v[base].mean(0);X=v[base]-center
  eig,U=eigh(X.T@X/(len(base)-1),subset_by_index=[v.shape[1]-D,v.shape[1]-1])
  U=U[:,::-1];eig=eig[::-1]
  out=normalize_rows(((v-center)@U/np.maximum(eig,1e-7)**.15).astype(np.float32));out[[i for i,c in enumerate(data['chunks']) if c.get('excluded')]]=0;return out
 Y=project(train)
 W,idf=fit(ws,Y,train,epochs=12)
 rng=np.random.default_rng(SEED+1)
 ids=np.array(sorted(rng.choice(test,min(400,len(test)),replace=False).tolist()))
 queries=[]
 for i in ids:
  w=ws[i];n=min(len(w),7);start=int(rng.integers(0,len(w)-n+1));queries.append(w[start:start+n])
 metric=evaluate(queries,ids,W,idf,Y);print('HELD OUT',metric,flush=True)
 eval_data={'method':'Chapter-separated holdout; contiguous 7 normalized content words from unseen passages. Exact-document retrieval among all 14,399. Not a paraphrase benchmark. PCA and student fit on training chapters only.','train_passages':len(train),'held_out_eligible':len(test),'student_quantized':metric,'queries':[{'id':int(i),'query':' '.join(q)} for i,q in zip(ids,queries)]}
 (ROOT/'tools'/'student-holdout.json').write_text(json.dumps(eval_data,ensure_ascii=False,indent=2),encoding='utf8')
 # Train final model on every verified or retained passage after evaluation for maximum corpus coverage.
 Y=project(valid);W,idf=fit(ws,Y,valid,epochs=14);qW,scale=quantize(W)
 enc={'version':1,'name':'Rafii Distilled Encoder','features':H,'dimensions':D,'documents':len(ws),'feature_idf':np.round(idf,4).tolist(),'scale':scale.tolist(),'weights':base64.b64encode(qW.tobytes()).decode(),'teacher':'Existing supplied multilingual-E5 corpus vectors; no network inference','corrections_sha256':corrections_sha,'corpus_sha256':hashlib.sha256((ROOT/'library-source.html').read_bytes()).hexdigest()}
 (ROOT/'student-encoder.json').write_text(json.dumps(enc,ensure_ascii=False,separators=(',',':')),encoding='utf8')
 (ROOT/'student-docs.bin').write_bytes(np.rint(Y*127).clip(-127,127).astype(np.int8).tobytes())
 print('Final model files:',(ROOT/'student-encoder.json').stat().st_size,(ROOT/'student-docs.bin').stat().st_size,flush=True)
if __name__=='__main__':main()
