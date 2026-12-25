"""Validate LLM-distilled propositions: JSON shape, ids, zero-keyword overlap.
Usage: python3 tools/distill/validate.py <out.jsonl> [spans.jsonl]
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STOP = set('من في على إلى عن مع بين عند حتى بعد قبل منذ خلال تحت فوق هذا هذه ذلك تلك الذي التي ما إن كان كانت يكون قد كما كل بعض هو هي هم أنا أنت نحن ثم أو أم و ف ب ك ل يا إذا حين هنا هناك له لها لهم فيه فيها منه منها عليه عليها به بها إنما أي أيضا لماذا كيف هل ماذا عندما لا لم لن ليس غير دون بل لكن رغم لأن كلما لو مهما'.split())
DIAC = re.compile(r'[\u0610-\u061a\u064b-\u065f\u0670\u0640]')
WORD = re.compile(r'[ء-ي]+')

def norm(s):
    s = DIAC.sub('', s)
    return (s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا')
             .replace('ى', 'ي').replace('ة', 'ه').replace('ؤ', 'و').replace('ئ', 'ي'))

def content(s):
    out = set()
    for w in WORD.findall(norm(s)):
        if len(w) < 3 or w in STOP:
            continue
        for p in ('وال', 'فال', 'بال', 'كال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل'):
            if w.startswith(p) and len(w) - len(p) >= 3:
                w = w[len(p):]
                break
        out.add(w)
    return out

def main():
    out_path = Path(sys.argv[1])
    spans_path = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / 'tools/distill/spans.jsonl'
    spans = {}
    for line in spans_path.open(encoding='utf-8'):
        r = json.loads(line)
        spans[r['id']] = r
    rows, bad = [], 0
    for i, line in enumerate(out_path.open(encoding='utf-8'), 1):
        line = line.strip()
        if not line:
            continue
        try:
            r = json.loads(line)
            assert isinstance(r['id'], int) and r['id'] in spans
            assert isinstance(r['proposition'], str) and len(r['proposition']) >= 15
            assert isinstance(r['paraphrases'], list) and len(r['paraphrases']) == 4
            assert all(isinstance(p, str) and len(p) >= 10 for p in r['paraphrases'])
            rows.append(r)
        except Exception as e:
            bad += 1
            print(f'line {i}: INVALID {e}')
    ids = [r['id'] for r in rows]
    print(f'rows={len(rows)} invalid={bad} unique_ids={len(set(ids))}')
    total_p = clean_p = 0
    worst = []
    for r in rows:
        span_words = content(spans[r['id']]['text'])
        for p in r['paraphrases']:
            total_p += 1
            overlap = content(p) & span_words
            if not overlap:
                clean_p += 1
            else:
                worst.append((len(overlap), r['id'], sorted(overlap)[:6], p[:90]))
    print(f'paraphrases={total_p} zero_overlap={clean_p} ({100*clean_p/max(total_p,1):.1f}%)')
    for n, i, ov, p in sorted(worst, reverse=True)[:10]:
        print(f'  id={i} overlap={n} {ov} :: {p}')

if __name__ == '__main__':
    main()
