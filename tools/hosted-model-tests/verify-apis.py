import json,urllib.request
data=json.load(open("tools/hosted-model-tests/cands-2026-12-25.json"))
def ask(item):
    body=json.dumps({"query":item["query"],"candidates":item["candidates"][:30]}).encode()
    req=urllib.request.Request("https://ask-rafii-proxy.eghtirab.workers.dev/",data=body,headers={"Content-Type":"application/json","Origin":"https://eghtirab.github.io","User-Agent":"Mozilla/5.0"})
    with urllib.request.urlopen(req,timeout=120) as r: return json.load(r)
for item in data[3:6]:
    d=ask(item); print(item["query"][:50],"->",d.get("ok"),d.get("source"),d.get("ids"))
d=ask(data[3]); print("repeat exact ->",d.get("ok"),d.get("source"),d.get("ids"))
