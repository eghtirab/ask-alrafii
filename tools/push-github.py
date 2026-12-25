#!/usr/bin/env python3
"""Push local HEAD tree changes to eghtirab/ask-alrafii via GitHub API.
Uses custom.github surrogate credential; never reads/prints the token.
Uploads files changed since the given base commit, builds a tree on top
of remote main, commits, and fast-forwards main + cascade-v6.
Usage: python3 tools/push-github.py <base-local-commit> "<message>"
"""
import base64, json, subprocess, sys, urllib.request, urllib.error
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

REPO = "eghtirab/ask-alrafii"
API = f"https://api.github.com/repos/{REPO}"

def call(method, path, body=None):
    req = urllib.request.Request(API + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Accept": "application/vnd.github+json", "User-Agent": "Mozilla/5.0",
                 "Content-Type": "application/json"})
    add_surrogate_to_request(req, "custom.github", allowed_hosts=["api.github.com"])
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return read_json_response(r)
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, path, e.read().decode()[:500]); raise SystemExit(1)

base, message = sys.argv[1], sys.argv[2]
files = subprocess.check_output(["git", "diff", "--name-only", base, "HEAD"], text=True).split()
print("files:", files)
main = call("GET", "/git/ref/heads/main")
main_sha = main["object"]["sha"]
base_tree = call("GET", f"/git/commits/{main_sha}")["tree"]["sha"]
tree = []
for f in files:
    content = open(f, "rb").read()
    blob = call("POST", "/git/blobs", {"content": base64.b64encode(content).decode(), "encoding": "base64"})
    tree.append({"path": f, "mode": "100644", "type": "blob", "sha": blob["sha"]})
new_tree = call("POST", "/git/trees", {"base_tree": base_tree, "tree": tree})
commit = call("POST", "/git/commits", {"message": message, "tree": new_tree["sha"], "parents": [main_sha]})
for branch in ["main", "cascade-v6"]:
    try:
        call("PATCH", f"/git/refs/heads/{branch}", {"sha": commit["sha"], "force": False})
    except SystemExit:
        call("POST", "/git/refs", {"ref": f"refs/heads/{branch}", "sha": commit["sha"]})
    print(branch, "->", commit["sha"])
