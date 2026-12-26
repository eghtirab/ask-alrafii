"""Fit nonnegative pairwise ranking weights. No benchmark queries as input."""
import numpy as np, json, sys, hashlib
from pathlib import Path
from scipy.optimize import minimize
rows=np.fromfile(sys.argv[1],dtype='<f4').reshape(-1,10)
ids=rows[:,0].astype(int)
X=rows[:,2:].astype(float)
y=rows[:,1]
val=ids%11==0
pos=np.maximum.accumulate(np.where(y==1,np.arange(len(y)),0))
assert np.all(ids[pos]==ids)
def lift(x):
 s=x[:,::2];d=x[:,1::2]
 return np.column_stack([x,np.minimum(s,d),np.minimum(x[:,2],x[:,4]),np.minimum(x[:,3],x[:,5])])
F=lift(X)
D=(F[pos]-F)[(~val)&(y==0)]
def objective(w):
 z=D@w
 return np.logaddexp(0,-z).mean()+.0001*w@w, -D.T@(1/(1+np.exp(z)))/len(z)+.0002*w
fit=minimize(objective,np.ones(F.shape[1]),jac=True,bounds=[(0,None)]*F.shape[1])
assert fit.success
w=fit.x/fit.x.sum()
scores=F[val]@w
starts=np.where(y[val]==1)[0]
wins=np.sum(np.maximum.reduceat(scores,starts)==scores[starts])
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
model=dict(weights=w.tolist(),corpus=sha('full-corpus/index.json'),index=sha('bridge-v1.bin'))
Path('bridge-v1.json').write_text(json.dumps(model,separators=(',',':')))
metrics=dict(trainQueries=int(y[~val].sum()),trainNegatives=int((1-y[~val]).sum()),validationQueries=len(starts),positiveAtMaxIncludingTies=int(wins),iterations=fit.nit)
print(metrics,w)
Path('tools/bridge-training.json').write_text(json.dumps(metrics,indent=2))
