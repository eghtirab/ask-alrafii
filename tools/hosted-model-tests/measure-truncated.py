import json,urllib.request,time
d=json.load(open("tools/hosted-model-tests/query-ibrahim-2026-12-25.json"))
tok=open("../owner-token.txt").read().strip()
full=json.dumps({"query":d["query"],"candidates":d["candidates"]},ensure_ascii=False).encode()
trunc_c=[{**c,"text":c["text"][:600]} for c in d["candidates"]]
trunc=json.dumps({"query":d["query"],"candidates":trunc_c},ensure_ascii=False).encode()
print(f"payload full={len(full)}B truncated600={len(trunc)}B ratio={len(trunc)/len(full):.2f}")
for i in range(2):
    req=urllib.request.Request("https://ask-rafii-proxy.eghtirab.workers.dev/",data=trunc,headers={"Content-Type":"application/json","Origin":"https://eghtirab.github.io","User-Agent":"Mozilla/5.0","x-owner-token":tok})
    t=time.time()
    try:
        with urllib.request.urlopen(req,timeout=70) as r: out=json.load(r)
        print(i+1,f"{time.time()-t:.1f}s",out.get("ok"),out.get("source"),out.get("ids"),out.get("reason",""))
    except Exception as e: print(i+1,f"{time.time()-t:.1f}s ERR",type(e).__name__,e)
