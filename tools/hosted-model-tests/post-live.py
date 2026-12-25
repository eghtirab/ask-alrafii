import json,sys,time,urllib.request
item=json.load(open(sys.argv[1]))
for i in range(2):
    body=json.dumps({"query":item["query"],"candidates":item["candidates"][:30]}).encode()
    req=urllib.request.Request("https://ask-rafii-proxy.eghtirab.workers.dev/",data=body,headers={"Content-Type":"application/json","Origin":"https://eghtirab.github.io","User-Agent":"Mozilla/5.0"})
    t=time.time()
    try:
        with urllib.request.urlopen(req,timeout=120) as r:
            d=json.load(r); print(f"try{i+1} {time.time()-t:.1f}s status={r.status} acao={r.headers.get('Access-Control-Allow-Origin')}")
            print(json.dumps(d,ensure_ascii=False)[:600])
    except Exception as e:
        print(f"try{i+1} {time.time()-t:.1f}s ERR {type(e).__name__} {e}")
# CORS preflight
req=urllib.request.Request("https://ask-rafii-proxy.eghtirab.workers.dev/",method="OPTIONS",headers={"Origin":"https://eghtirab.github.io","Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type"})
try:
    with urllib.request.urlopen(req,timeout=30) as r:
        print("OPTIONS",r.status,dict((k,v) for k,v in r.headers.items() if k.lower().startswith("access-control")))
except Exception as e: print("OPTIONS ERR",e)
