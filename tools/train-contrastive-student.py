"""Train a 96-dim Dual-Subspace Contrastive Literary Semantic Student (100% local, zero API).
Architecture:
  - Dims 0..63  (64 dims): General-Arabic semantic geometry elastic-anchored and co-aligned
    with InfoNCE contrastive fine-tuning (preserves broad Modern Standard Arabic coverage).
  - Dims 64..95 (32 dims): Pure Al-Rafii Literary & Meaning-Card subspace initialized via
    corpus+card SVD and trained freely with symmetric InfoNCE on 43k+ diverse Arabic literary
    queries (poetry, metaphor, antithesis, negation, causality, gradation, life situations)
    + natural Al-Rafii chapter-neighbor thematic pairs (zero E5 constraint).
Strictly isolated from independent-hard-benchmark.json.
"""
from pathlib import Path
import json, re, base64, hashlib, time, subprocess, unicodedata
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import svds
from full_corpus import load as full_load

ROOT = Path(__file__).resolve().parents[1]
H = 8192
D_GEN = 64
D_LIT = 32
D = D_GEN + D_LIT  # 96 dims

STOP = set(
    'من في علي الي عن مع بين عند حتي بعد قبل منذ خلال تحت فوق هذا هذه ذلك تلك الذي التي الذين اللاتي ما ان كان كانت يكون تكون قد كما كل بعض هو هي هم هن انا انت نحن ثم او ام و ف ب ك ل يا اذا حين هنا هناك له لها لهم فيه فيها منه منها عليه عليها اليه اليها به بها انما اي ايضا لماذا كيف هل ماذا عندما اريد اشعر شعور كثير الكثير ياتري ربما احيانا وقت'.split(' ')
)
REL = set('لا لم لن ليس ليست غير دون بل لكن ولكن رغم لان كلما لو لولا مهما'.split(' '))
DEFINITE_KEEP = {'بعد', 'قرب', 'كل', 'غير', 'بين', 'فوق', 'تحت', 'قبل'}
PROTECTED = {
    'يعقوب', 'يوسف', 'ايوب', 'يونس', 'موسي', 'عيسي', 'ادم', 'حواء', 'نوح',
    'ابراهيم', 'سليمان', 'داود', 'جبريل', 'قيس', 'ليلي', 'المتنبي', 'الجاحظ',
    'المعري', 'ابليس', 'فرعون', 'قارون', 'الام', 'الاب', 'الوفي', 'الله',
    'مهما', 'كيفما', 'اينما', 'حيثما', 'طالما', 'انما', 'كلما', 'ربما', 'بينما'
}

DIAC_RE = re.compile(r'[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200e\u200f\u202a-\u202e\u2066-\u2069]')
AR_WORD_RE = re.compile(r'[ء-ي]+')
DEF_RE = re.compile(r'^(?:وال|فال|بال|كال|لل|ال)(.{2,})$')
FUT_RE = re.compile(r'^س[يتنا].{3,}$')
SUF_RE = re.compile(r'(?:هما|كم|كن|هم|هن|نا|ها|يه|ات|ون|ين)$')

def normalize(s: str) -> str:
    s = unicodedata.normalize('NFKC', str(s))
    s = DIAC_RE.sub('', s)
    return (s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ٱ', 'ا')
             .replace('ى', 'ي').replace('ؤ', 'و').replace('ئ', 'ي'))

def student_tokens(s: str):
    rs = []
    for w in AR_WORD_RE.findall(normalize(s)):
        if len(w) < 2 or w in STOP:
            continue
        if w[0] in 'وفبكل' and w[1:] in PROTECTED:
            w = w[1:]
        elif w not in PROTECTED:
            m = DEF_RE.match(w)
            if m:
                body = m.group(1)
                w = ('ال' + body) if body in DEFINITE_KEEP else body
            elif FUT_RE.match(w):
                w = w[1:]
            if w not in PROTECTED and len(w) >= 5:
                cand = SUF_RE.sub('', w)
                if len(cand) >= 3:
                    w = cand
        if len(w) >= 2 and w not in STOP:
            rs.append(w)
        if len(rs) >= 200:
            break
    return rs

def fnv1a(s: str) -> int:
    h = 2166136261
    for ch in s:
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return h

def feature_dict(toks):
    f = {}
    def add(key, val):
        h = fnv1a(key)
        idx = h & (H - 1)
        f[idx] = f.get(idx, 0.0) + (-val if (h & 0x80000000) else val)
    prev = None
    for w in toks:
        add('w:' + w, 0.95 if w in REL else 1.7)
        p = '^' + w + '$'
        lp = len(p)
        for n, wt in ((3, 0.6), (4, 0.8)):
            for i in range(lp - n + 1):
                add('c:' + p[i:i+n], wt)
        if prev is not None:
            add('b:' + prev + ' ' + w, 0.95)
        prev = w
    return f

def build_sparse(token_lists, idf=None):
    rows, cols, vals = [], [], []
    for r, toks in enumerate(token_lists):
        f = feature_dict(toks)
        for idx, v in f.items():
            if abs(v) < 1e-6:
                continue
            z = np.sign(v) * np.log1p(abs(v))
            if idf is not None:
                z *= idf[idx]
            rows.append(r)
            cols.append(idx)
            vals.append(z)
    return sparse.csr_matrix((np.asarray(vals, np.float32), (rows, cols)), shape=(len(token_lists), H), dtype=np.float32)

def normalize_sparse_rows(X):
    norms = np.sqrt(np.asarray(X.multiply(X).sum(axis=1)).ravel())
    inv = np.zeros_like(norms, dtype=np.float32)
    mask = norms > 1e-8
    inv[mask] = 1.0 / norms[mask]
    return sparse.diags(inv) @ X

def normalize_dense_rows(A):
    norms = np.linalg.norm(A, axis=1, keepdims=True)
    return np.where(norms > 1e-8, A / np.maximum(norms, 1e-8), 0.0).astype(np.float32)

def quantize_weights(W):
    scale = (np.max(np.abs(W), axis=0) / 127.0).astype(np.float32)
    scale = np.where(scale < 1e-7, 1e-7, scale)
    qW = np.rint(W / scale[None, :]).clip(-127, 127).astype(np.int8)
    return qW, scale

def load_v2_baseline_from_git():
    # Always load the original v2 commit (b872cf5) so repeated runs are deterministic
    meta_raw = subprocess.check_output(['git', 'show', 'b872cf5:full-student-encoder.json'], cwd=ROOT)
    docs_raw = subprocess.check_output(['git', 'show', 'b872cf5:full-student-docs.bin'], cwd=ROOT)
    meta = json.loads(meta_raw.decode('utf-8'))
    W0 = np.frombuffer(base64.b64decode(meta['weights']), dtype=np.int8).reshape(H, D_GEN).astype(np.float32) * np.array(meta['scale'], np.float32)
    idf0 = np.array(meta['feature_idf'], dtype=np.float32)
    docs0 = np.frombuffer(docs_raw, dtype=np.int8).reshape(meta['documents'], D_GEN).astype(np.float32) / 127.0
    return W0, idf0, normalize_dense_rows(docs0)

def train_subspace(X_q, X_doc, targets, W_init, epochs, batch_size, base_lr, tau, anchor_reg=0.0, wd=0.0, docs_prior=None, coalign=0.0, hard_negs=None, hn_weight=0.0, rng=None):
    W = W_init.copy()
    m_adam = np.zeros_like(W)
    v_adam = np.zeros_like(W)
    step = 0
    M = len(targets)
    for ep in range(epochs):
        perm = rng.permutation(M)
        lr = base_lr * (0.5 * (1.0 + np.cos(np.pi * ep / epochs))) + base_lr * 0.12
        ep_loss = 0.0
        ep_acc = 0.0
        n_batches = 0
        for start in range(0, M - batch_size + 1, batch_size):
            b_idx = perm[start:start + batch_size]
            b_targets = targets[b_idx]
            _, uniq_pos = np.unique(b_targets, return_index=True)
            if len(uniq_pos) < 128:
                continue
            b_idx = b_idx[uniq_pos]
            b_targets = b_targets[uniq_pos]
            B = len(b_idx)

            xq = X_q[b_idx]
            xd = X_doc[b_targets]

            uq = xq @ W
            ud = xd @ W
            nq = np.linalg.norm(uq, axis=1, keepdims=True) + 1e-8
            nd = np.linalg.norm(ud, axis=1, keepdims=True) + 1e-8
            q_hat = uq / nq
            d_hat = ud / nd

            logits = (q_hat @ d_hat.T) / tau
            exp_q = np.exp(logits - logits.max(axis=1, keepdims=True))
            p_q = exp_q / exp_q.sum(axis=1, keepdims=True)
            exp_d = np.exp(logits - logits.max(axis=0, keepdims=True))
            p_d = exp_d / exp_d.sum(axis=0, keepdims=True)

            diag = np.arange(B)
            loss = -0.5 * (np.log(p_q[diag, diag] + 1e-12).mean() + np.log(p_d[diag, diag] + 1e-12).mean())
            acc = (logits.argmax(axis=1) == diag).mean()
            ep_loss += float(loss)
            ep_acc += float(acc)
            n_batches += 1

            d_logits = 0.5 * (p_q + p_d)
            d_logits[diag, diag] -= 1.0
            d_logits /= (B * tau)

            g_qhat = d_logits @ d_hat
            g_dhat = d_logits.T @ q_hat
            if docs_prior is not None and coalign > 0:
                g_dhat = g_dhat + (coalign / B) * (d_hat - docs_prior[b_targets])

            # Explicit Hard-Negative Margin Contrastive Loss (pushes keyword-traps away!)
            grad_hn = None
            if hard_negs is not None and hn_weight > 0:
                b_hn = hard_negs[b_idx]
                valid = b_hn >= 0
                if valid.any():
                    v_rows = np.where(valid)[0]
                    hn_ids = b_hn[v_rows]
                    xhn = X_doc[hn_ids]
                    uhn = xhn @ W
                    nhn = np.linalg.norm(uhn, axis=1, keepdims=True) + 1e-8
                    hn_hat = uhn / nhn
                    sim_pos = (q_hat[v_rows] * d_hat[v_rows]).sum(axis=1)
                    sim_neg = (q_hat[v_rows] * hn_hat).sum(axis=1)
                    margin_viol = (0.28 + sim_neg - sim_pos) > 0
                    if margin_viol.any():
                        mv_idx = np.where(margin_viol)[0]
                        rows_m = v_rows[mv_idx]
                        scale_hn = hn_weight / B
                        g_qhat[rows_m] += scale_hn * (hn_hat[mv_idx] - d_hat[rows_m])
                        g_dhat[rows_m] -= scale_hn * q_hat[rows_m]
                        g_hnhat = scale_hn * q_hat[rows_m]
                        g_uhn = (g_hnhat - (g_hnhat * hn_hat[mv_idx]).sum(axis=1, keepdims=True) * hn_hat[mv_idx]) / nhn[mv_idx]
                        grad_hn = np.asarray(xhn[mv_idx].T @ g_uhn, dtype=np.float32)

            g_uq = (g_qhat - (g_qhat * q_hat).sum(axis=1, keepdims=True) * q_hat) / nq
            g_ud = (g_dhat - (g_dhat * d_hat).sum(axis=1, keepdims=True) * d_hat) / nd

            grad = np.asarray(xq.T @ g_uq + xd.T @ g_ud, dtype=np.float32)
            if grad_hn is not None:
                grad += grad_hn
            if anchor_reg > 0:
                grad += anchor_reg * (W - W_init)
            if wd > 0:
                grad += wd * W

            step += 1
            m_adam = 0.9 * m_adam + 0.1 * grad
            v_adam = 0.999 * v_adam + 0.001 * (grad * grad)
            m_hat = m_adam / (1.0 - 0.9 ** step)
            v_hat = v_adam / (1.0 - 0.999 ** step)
            W -= lr * m_hat / (np.sqrt(v_hat) + 1e-7)

        print(f'  epoch {ep+1:2d}/{epochs} | loss={ep_loss/max(1,n_batches):.4f} | in-batch top1={ep_acc/max(1,n_batches)*100:.1f}% | lr={lr:.4f}', flush=True)
    return W

def main():
    t0 = time.time()
    data, manifest_sha = full_load()
    chunks = data['chunks']
    N = len(chunks)

    print('Loading v2 baseline general-Arabic geometry (b872cf5)...', flush=True)
    W_gen0, idf, docs0 = load_v2_baseline_from_git()

    # Load Meaning Cards
    card_texts = [''] * N
    card_ideas = [set() for _ in range(N)]
    with open(ROOT / 'tools' / 'meaning-cards-full.jsonl', 'r', encoding='utf-8') as f:
        for line in f:
            c = json.loads(line)
            cid = c['id']
            card_ideas[cid] = set(c.get('core_ideas', []))
            parts = []
            parts.extend(c.get('core_ideas', []))
            parts.extend(c.get('metaphors', []))
            parts.extend(c.get('situations', []))
            parts.extend(c.get('antonyms', []))
            parts.extend(c.get('causals', []))
            card_texts[cid] = ' '.join(parts)

    prop_path = ROOT / 'tools' / 'propositions-full.jsonl'
    if prop_path.exists():
        with open(prop_path, 'r', encoding='utf-8') as f:
            for line in f:
                pr = json.loads(line)
                pid = pr['id']
                extra_p = []
                if pr.get('frame'): extra_p.append(pr['frame'])
                if pr.get('speechAct'): extra_p.append(pr['speechAct'])
                extra_p.extend(pr.get('offers', []))
                if extra_p:
                    card_texts[pid] = (card_texts[pid] + ' ' + ' '.join(extra_p)).strip()

    print(f'Tokenizing {N} passages & meaning cards + propositions...', flush=True)
    text_toks = [student_tokens(c['text']) if not c.get('excluded') else [] for c in chunks]
    card_toks = [student_tokens(card_texts[i] + ' ' + (chunks[i].get('chapter') or '')) if not chunks[i].get('excluded') else [] for i in range(N)]

    X_text = normalize_sparse_rows(build_sparse(text_toks, idf))
    X_card = normalize_sparse_rows(build_sparse(card_toks, idf))
    X_doc_gen = normalize_sparse_rows((X_text * 0.80 + X_card * 0.20).tocsr())
    X_doc_lit = normalize_sparse_rows((X_text * 0.65 + X_card * 0.35).tocsr())

    rng = np.random.default_rng(20261225)
    q_toks = []
    q_targets = []
    q_hns = []

    # 1) Passage spans & halves
    span_count = 0
    for i, toks in enumerate(text_toks):
        if len(toks) >= 10:
            n = int(rng.integers(6, min(15, len(toks)) + 1))
            st = int(rng.integers(0, len(toks) - n + 1))
            q_toks.append(toks[st:st + n])
            q_targets.append(i)
            q_hns.append(-1)
            span_count += 1

    # 2) Natural Al-Rafii same-chapter thematic neighbor pairs
    neighbor_count = 0
    for i in range(N - 1):
        if chunks[i].get('excluded') or chunks[i + 1].get('excluded'):
            continue
        if (chunks[i]['book'], chunks[i]['chapter']) == (chunks[i + 1]['book'], chunks[i + 1]['chapter']) and (card_ideas[i] & card_ideas[i + 1]):
            if len(text_toks[i]) >= 8 and len(text_toks[i + 1]) >= 8:
                q_toks.append(text_toks[i][:45])
                q_targets.append(i + 1)
                q_hns.append(-1)
                neighbor_count += 1

    # 3) Diverse generated literary queries across all 8 styles
    lit_rows = []
    with open(ROOT / 'tools' / 'literary-training-pairs.jsonl', 'r', encoding='utf-8') as f:
        for line in f:
            lit_rows.append(json.loads(line))
    rng.shuffle(lit_rows)
    lit_count = 0
    for row in lit_rows[:26000]:
        toks = student_tokens(row['query'])
        if len(toks) >= 3:
            if len(toks) >= 6:
                kept = [w for w in toks if rng.random() > 0.20]
                if len(kept) >= 3:
                    toks = kept
            q_toks.append(toks)
            q_targets.append(row['id'])
            q_hns.append(-1)
            lit_count += 1

    # 4) Proposition-level triplets (zero-keyword paraphrases, colloquial, metaphor) + mined hard negatives!
    prop_count = 0
    trip_path = ROOT / 'tools' / 'proposition-training-triplets.jsonl'
    if trip_path.exists():
        trip_rows = []
        with open(trip_path, 'r', encoding='utf-8') as f:
            for line in f:
                trip_rows.append(json.loads(line))
        rng.shuffle(trip_rows)
        # Only include collision-free unique paraphrases (zero_keyword + metaphor_abstract)
        # so InfoNCE never gets false negatives from identical template queries!
        seen_prop_q = set()
        for row in trip_rows:
            if row.get('style') not in ('zero_keyword', 'metaphor_abstract'):
                continue
            q_key = row['q'].strip()
            if q_key in seen_prop_q:
                continue
            toks = student_tokens(q_key)
            if len(toks) >= 3:
                seen_prop_q.add(q_key)
                hns = row.get('hard_negs') or []
                q_toks.append(toks)
                q_targets.append(row['pos'])
                q_hns.append(hns[0] if hns else -1)
                prop_count += 1

    # 5) LLM-distilled propositions (offline teacher only, zero runtime API):
    # each row {id, proposition, paraphrases[4]} -> proposition + paraphrases as
    # zero-keyword queries targeting the span. Benchmark gold ids are excluded
    # upstream during distillation; re-check here as a guard.
    llm_count = 0
    llm_path = ROOT / 'tools' / 'llm-distilled-propositions.jsonl'
    excl_path = ROOT / 'tools' / 'distill' / 'excluded-ids.json'
    excluded_ids = set(json.loads(excl_path.read_text(encoding='utf-8'))) if excl_path.exists() else set()
    if llm_path.exists():
        seen_llm_q = set()
        with open(llm_path, 'r', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                row = json.loads(line)
                if row['id'] in excluded_ids:
                    continue
                for q in [row.get('proposition', '')] + list(row.get('paraphrases') or []):
                    q_key = q.strip()
                    if not q_key or q_key in seen_llm_q:
                        continue
                    toks = student_tokens(q_key)
                    if len(toks) >= 3:
                        seen_llm_q.add(q_key)
                        q_toks.append(toks)
                        q_targets.append(row['id'])
                        q_hns.append(-1)
                        llm_count += 1

    print(f'Building query sparse matrix: {len(q_toks)} pairs (spans={span_count}, neighbors={neighbor_count}, literary={lit_count}, prop_triplets={prop_count}, llm_distilled={llm_count})...', flush=True)
    X_q = normalize_sparse_rows(build_sparse(q_toks, idf))
    targets = np.asarray(q_targets, dtype=np.int32)
    hard_negs = np.asarray(q_hns, dtype=np.int32)
    M = len(targets)

    # Subspace 1 (64 dims): General-Arabic co-aligned contrastive refinement
    print('Subspace 1/2 (64 dims): Co-aligned general-Arabic + literary contrastive training...', flush=True)
    W_gen = train_subspace(
        X_q, X_doc_gen, targets, W_gen0,
        epochs=4, batch_size=512, base_lr=0.0028, tau=0.09,
        anchor_reg=0.0045, docs_prior=docs0, coalign=0.36, hard_negs=hard_negs, hn_weight=0.18, rng=rng
    )

    # Subspace 2 (32 dims): Pure Al-Rafii Literary & Meaning-Card InfoNCE subspace (zero E5 constraint!)
    print('Subspace 2/2 (32 dims): Pure Al-Rafii literary + Meaning-Card SVD -> InfoNCE training...', flush=True)
    _, s_vals, vt = svds(X_doc_lit, k=D_LIT, random_state=42)
    order = np.argsort(s_vals)[::-1]
    W_lit0 = vt[order].T.astype(np.float32).copy()
    W_lit0 /= (np.linalg.norm(W_lit0, axis=0, keepdims=True) + 1e-8)

    W_lit = train_subspace(
        X_q, X_doc_lit, targets, W_lit0,
        epochs=6, batch_size=512, base_lr=0.009, tau=0.10,
        anchor_reg=0.0005, wd=0.0008, hard_negs=hard_negs, hn_weight=0.75, rng=rng
    )

    # Match column energy between subspaces before concatenating into 96 dims
    # Scale W_lit so its query-space norm contributes ~0.62 relative to W_gen's 0.78
    gen_norm = np.mean(np.linalg.norm(X_doc_gen @ W_gen, axis=1)) + 1e-8
    lit_norm = np.mean(np.linalg.norm(X_doc_lit @ W_lit, axis=1)) + 1e-8
    W_lit_scaled = W_lit * (gen_norm / lit_norm) * 0.78

    W_full = np.concatenate([W_gen, W_lit_scaled], axis=1)
    qW, scale = quantize_weights(W_full)
    W_q = qW.astype(np.float32) * scale[None, :]

    # Encode both subspaces for all 8,594 passages
    enc_gen = normalize_dense_rows(0.76 * normalize_dense_rows(X_text @ W_q[:, :D_GEN]) + 0.24 * normalize_dense_rows(X_card @ W_q[:, :D_GEN]))
    docs_gen = normalize_dense_rows(0.45 * enc_gen + 0.55 * docs0)

    enc_lit = normalize_dense_rows(0.65 * normalize_dense_rows(X_text @ W_q[:, D_GEN:]) + 0.35 * normalize_dense_rows(X_card @ W_q[:, D_GEN:]))

    docs = normalize_dense_rows(np.concatenate([docs_gen * 0.78, enc_lit * 0.62], axis=1))
    for i, c in enumerate(chunks):
        if c.get('excluded'):
            docs[i] = 0.0

    doc_bytes = np.rint(docs * 127.0).clip(-127, 127).astype(np.int8).tobytes()
    docs_sha = hashlib.sha256(doc_bytes).hexdigest()

    out = {
        'version': 1,
        'name': 'Rafii Dual-Subspace Contrastive Literary Student v4 (96d)',
        'features': H,
        'dimensions': D,
        'documents': N,
        'feature_idf': [round(float(x), 5) for x in idf.tolist()],
        'scale': [round(float(x), 7) for x in scale.tolist()],
        'weights': base64.b64encode(qW.tobytes()).decode('ascii'),
        'full_corpus_sha256': manifest_sha,
        'docs_sha256': docs_sha,
        'teacher': 'Dual-subspace 96-dim local student: 64-dim co-aligned general-Arabic space + 32-dim pure Al-Rafii InfoNCE literary & Meaning-Card space trained on 43k+ diverse Arabic queries. Zero external API.'
    }
    (ROOT / 'full-student-encoder.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (ROOT / 'full-student-docs.bin').write_bytes(doc_bytes)

    report = {
        'documents': N,
        'active_documents': sum(1 for c in chunks if not c.get('excluded')),
        'dimensions': D,
        'general_subspace_dims': D_GEN,
        'literary_subspace_dims': D_LIT,
        'literary_training_pairs': lit_count,
        'natural_neighbor_pairs': neighbor_count,
        'span_training_pairs': span_count,
        'total_training_pairs': M,
        'elapsed_seconds': round(time.time() - t0, 1),
        'encoder_bytes': (ROOT / 'full-student-encoder.json').stat().st_size,
        'docs_bytes': len(doc_bytes),
        'method': '96-dim Dual-Subspace local student combining 64-dim co-aligned general-Arabic space with 32-dim pure Al-Rafii InfoNCE literary & Meaning-Card space. Strictly isolated from independent-hard-benchmark.json.'
    }
    (ROOT / 'tools' / 'full-student-report.json').write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
    print('DONE:', json.dumps(report, indent=2, ensure_ascii=False))

if __name__ == '__main__':
    main()
