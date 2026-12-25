"""Train a small, corpus-specific, non-generative latent semantic model."""
from pathlib import Path
from full_corpus import load
import base64, json, re, unicodedata
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD

ROOT=Path(__file__).resolve().parents[1]
DATA,CORRECTIONS_SHA=load()
STOP=set('من في على الى عن مع بين عند حتى بعد قبل منذ خلال تحت فوق دون هذا هذه ذلك تلك الذي التي الذين اللاتي ما لا لم لن ليس غير ان كان كانت يكون تكون قد كما كل بعض هو هي هم هن انا انت نحن ثم او ام بل و ف ب ك ل يا اذا حين هنا هناك له لها لهم فيه فيها منه منها عليه عليها اليه اليها به بها في انما اي ايضا'.split())

def norm(s):
    s=unicodedata.normalize('NFKC',s)
    s=re.sub(r'[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200e\u200f\u202a-\u202e\u2066-\u2069]','',s)
    return s.translate(str.maketrans('أإآٱىؤئ','اااايوي'))
def tokens(s):
    result=[]
    for w in re.findall(r'[ء-ي]+',norm(s)):
        if w in STOP or len(w)<2: continue
        w=re.sub(r'^(?:وال|فال|بال|كال|لل|ال)(?=.{3,}$)','',w)
        if len(w)>=5: w=re.sub(r'(?:هما|كم|كن|هم|هن|نا|ها|يه|ات)$','',w)
        if len(w)>=4: w=re.sub(r'ة$','',w)
        if w not in STOP and len(w)>=2: result.append(w)
    return result
vec=TfidfVectorizer(analyzer=tokens,min_df=3,max_df=.3,max_features=3500,sublinear_tf=True,norm=None,dtype=np.float32)
matrix=vec.fit_transform([c['text'] for c in DATA['chunks']])
model=TruncatedSVD(n_components=48,n_iter=8,random_state=42).fit(matrix)
projection=model.components_.T
scales=np.maximum(abs(projection).max(axis=0)/127,1e-8)
q=np.rint(projection/scales).clip(-127,127).astype(np.int8)
out={'version':1,'full_corpus_sha256':CORRECTIONS_SHA,'dimensions':48,'documents':len(DATA['chunks']),'terms':vec.get_feature_names_out().tolist(),'idf':np.round(vec.idf_,4).tolist(),'scale':scales.tolist(),'projection':base64.b64encode(q.tobytes()).decode()}
(ROOT/'full-latent.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
print(f"Trained {len(out['terms'])} terms × 48 dimensions over {out['documents']} passages; explained variance {model.explained_variance_ratio_.sum():.3f}")
