#!/usr/bin/env python3
"""Read-only GitHub evidence reconciler. Never writes to GitHub."""
import argparse, datetime as dt, hashlib, json, os, re, sys, urllib.error, urllib.request
from pathlib import Path

API = "https://api.github.com"
HEADERS = {"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"HeavenzFire-W4-1-Evidence-Reconciler"}

def request_json(url, token=None):
    headers=dict(HEADERS)
    if token: headers["Authorization"]="Bearer "+token
    req=urllib.request.Request(url,headers=headers)
    try:
        with urllib.request.urlopen(req,timeout=30) as response:
            return json.loads(response.read().decode("utf-8")),response.headers.get("Link","")
    except urllib.error.HTTPError as exc:
        body=exc.read().decode("utf-8","replace")
        raise RuntimeError(f"GitHub API {exc.code} for {url}: {body[:500]}") from exc

def pages(path,getter=request_json,token=None):
    url=API+path; out=[]
    while url:
        data,link=getter(url,token=token)
        if not isinstance(data,list): raise RuntimeError(f"Expected list from {url}")
        out.extend(data)
        match=re.search(r'<([^>]+)>; rel="next"',link or "")
        url=match.group(1) if match else None
    return out

def get_one(path,getter=request_json,token=None):
    data,_=getter(API+path,token=token)
    return data

def reconcile(repo,output,getter=request_json,token=None):
    owner,name=repo.split("/",1); prefix=f"/repos/{owner}/{name}"
    branches=pages(prefix+"/branches?per_page=100",getter,token)
    prs=pages(prefix+"/pulls?state=all&per_page=100",getter,token)
    branch_rows=[]; seen=set(); commit_rows={}
    for b in branches:
        sha=b["commit"]["sha"]; seen.add(sha)
        branch_rows.append({"name":b["name"],"head_sha":sha,"protected":b.get("protected",False),"commit_url":b["commit"].get("url")})
    pr_rows=[]
    for pr in prs:
        sha=pr["head"]["sha"]; seen.add(sha); number=pr["number"]
        files=pages(f"{prefix}/pulls/{number}/files?per_page=100",getter,token)
        commits=pages(f"{prefix}/pulls/{number}/commits?per_page=100",getter,token)
        for c in commits:
            csha=c["sha"]; seen.add(csha)
            commit_rows[csha]={"sha":csha,"message":c.get("commit",{}).get("message","").splitlines()[0],"author":(c.get("author") or {}).get("login"),"html_url":c.get("html_url")}
        checks=get_one(f"{prefix}/commits/{sha}/check-runs?per_page=100",getter,token)
        status=get_one(f"{prefix}/commits/{sha}/status",getter,token)
        runs=[{"name":x.get("name"),"status":x.get("status"),"conclusion":x.get("conclusion"),"id":x.get("id"),"details_url":x.get("details_url"),"html_url":x.get("html_url")} for x in checks.get("check_runs",[])]
        pr_rows.append({
            "number":number,"title":pr["title"],"state":pr["state"],"draft":pr.get("draft",False),
            "merged":bool(pr.get("merged_at")),"base_ref":pr["base"]["ref"],"head_ref":pr["head"]["ref"],
            "head_sha":sha,"html_url":pr.get("html_url"),"updated_at":pr.get("updated_at"),
            "files":[{"path":f["filename"],"status":f.get("status"),"additions":f.get("additions",0),"deletions":f.get("deletions",0),"changes":f.get("changes",0),"blob_sha":f.get("sha")} for f in files],
            "commits":[c["sha"] for c in commits],"checks":runs,"commit_status":status.get("state","unknown"),
            "check_summary":{"total":len(runs),"completed":sum(x["status"]=="completed" for x in runs),"failed":sum(x["conclusion"] in ("failure","timed_out","action_required") for x in runs),"pending":sum(x["status"]!="completed" for x in runs)},
            "acceptance":{"muse":"UNVERIFIED","zach":"UNVERIFIED","merge_gate":"HOLD"}
        })
    commit_checks={}
    for sha in sorted(seen):
        try:
            checks=get_one(f"{prefix}/commits/{sha}/check-runs?per_page=100",getter,token)
            status=get_one(f"{prefix}/commits/{sha}/status",getter,token)
            commit_checks[sha]={"checks":[{"name":x.get("name"),"status":x.get("status"),"conclusion":x.get("conclusion"),"id":x.get("id"),"details_url":x.get("details_url"),"html_url":x.get("html_url")} for x in checks.get("check_runs",[])],"status":status.get("state","unknown")}
        except RuntimeError as exc:
            commit_checks[sha]={"error":str(exc),"checks":[],"status":"UNVERIFIED"}
    snapshot={"schema":"heavenzfire.evidence-reconciliation.v1","repository":repo,"generated_at":dt.datetime.now(dt.timezone.utc).isoformat(),"source":"GitHub REST API; read-only; pagination enabled","branch_count":len(branch_rows),"pull_request_count":len(pr_rows),"branches":sorted(branch_rows,key=lambda x:x["name"]),"pull_requests":sorted(pr_rows,key=lambda x:x["number"]),"commits":sorted(commit_rows.values(),key=lambda x:x["sha"]),"commit_checks":commit_checks,"policy":{"main_mutated":False,"merge_authorized":False,"merge_rule":"HOLD unless exact-head tests pass AND Muse independently verifies AND Zach explicitly approves","limitations":["GitHub metadata does not prove local runtime or physical-device behavior.","Muse and Zach acceptance are never inferred from CI, labels, comments, or branch names.","API errors are recorded as unverified, never as PASS."]}}
    canonical=json.dumps(snapshot,sort_keys=True,separators=(",",":")).encode()
    snapshot["integrity"]={"algorithm":"sha256","digest":hashlib.sha256(canonical).hexdigest()}
    out=Path(output); out.mkdir(parents=True,exist_ok=True)
    (out/"reconciliation.json").write_text(json.dumps(snapshot,indent=2)+"\n",encoding="utf-8")
    lines=["# W4-1 Evidence Reconciliation","",f"- Repository: {repo}",f"- Generated: {snapshot['generated_at']}",f"- Branches observed: {len(branch_rows)}",f"- Pull requests observed: {len(pr_rows)}",f"- Distinct commit heads checked: {len(commit_checks)}","- Main mutated: NO","- Merge authorization: HOLD","","## Pull request CI summary","","| PR | Branch | Head SHA | Files | Commits | Checks | Failed | Pending |","|---:|---|---|---:|---:|---:|---:|---:|"]
    for p in snapshot["pull_requests"]:
        s=p["check_summary"]; lines.append(f"| #{p['number']} | {p['head_ref']} | {p['head_sha'][:12]} | {len(p['files'])} | {len(p['commits'])} | {s['total']} | {s['failed']} | {s['pending']} |")
    lines += ["","## Acceptance policy","","Every PR remains HOLD until exact-head tests pass, Muse independently verifies the same SHA, and Zach explicitly approves that SHA. This tool does not merge, approve, push, or modify repository state.","","## Evidence integrity","",f"- SHA-256: {snapshot['integrity']['digest']}","- Machine-readable source: reconciliation.json",""]
    (out/"AUDIT-INDEX.md").write_text("\n".join(lines),encoding="utf-8")
    return snapshot

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo",default="HeavenzFire/HeavenzFire")
    parser.add_argument("--output",default="evidence/W4-1")
    args=parser.parse_args(argv); token=os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    try: result=reconcile(args.repo,args.output,token=token)
    except Exception as exc:
        print(f"RECONCILIATION_FAILED: {exc}",file=sys.stderr); return 2
    print(json.dumps({"repository":args.repo,"branches":result["branch_count"],"pull_requests":result["pull_request_count"],"commit_heads_checked":len(result["commit_checks"]),"output":args.output,"merge_authorized":False},indent=2))
    return 0

if __name__=="__main__": raise SystemExit(main())
