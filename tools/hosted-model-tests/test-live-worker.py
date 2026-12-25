import json,urllib.request
data=json.load(open("tools/hosted-model-tests/cands-2026-12-25.json"))
for item in data[:3]:
    body=json.dumps({"query":item["query"],"candidates":item["candidates"][:30]}).encode()
    req=urllib.request.Request("https://ask-rafii-proxy.eghtirab.workers.dev/",data=body,headers={"Content-Type":"application/json","Origin":"https://eghtirab.github.io","User-Agent":"Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req,timeout=120) as r: d=json.load(r)
    except Exception as e:
        print(item["query"][:40],"ERR",e); continue
    print("Q:",item["query"][:60]); print(json.dumps(d,ensure_ascii=False)[:700]); print("---")
