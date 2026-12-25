import json, sys, time, urllib.request, urllib.error
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

data = json.load(open("/tmp/cands.json"))
model = sys.argv[1] if len(sys.argv) > 1 else "gemma-4-31b-it"
out = []
for item in data:
    cands = item["candidates"][:10]
    listing = "\n".join(f"{c['n']}. [{c['book']} / {c['chapter']}] {c['text'][:280]}" for c in cands)
    prompt = f"""أنت محكّم أدبي. كتب زائر هذا النص: «{item['query']}»
حلّل معناه ودلالته واتجاهه في سطر واحد، ثم اختر من المقاطع التالية للرافعي أفضل ثلاثة تعلّق فعلاً على معنى الزائر ودلالته، لا مجرد تشاركه كلمة. إن لم يوجد مناسب فقل ذلك صراحة.
المقاطع:
{listing}
أعد JSON فقط: {{"meaning":"...","best":[أرقام],"why":"سبب قصير"}}"""
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}],
                       "generationConfig": {"temperature": 0.2, "maxOutputTokens": 700}}).encode()
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=body, headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"})
    add_surrogate_to_request(req, "custom.gemini", allowed_hosts=["generativelanguage.googleapis.com"])
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            d = read_json_response(r)
        txt = "".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
        print(f"Q: {item['query'][:60]}  ({time.time()-t0:.1f}s)")
        print(txt[:700]); print("---")
        out.append({"query": item["query"], "answer": txt, "seconds": round(time.time()-t0, 1)})
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, e.read().decode()[:500])
        out.append({"query": item["query"], "error": e.code})
    time.sleep(3)
json.dump(out, open(f"/tmp/{model}-test.json", "w"), ensure_ascii=False, indent=1)
print("done", model)
