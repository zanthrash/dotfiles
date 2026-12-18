"""reply: post ONE drafted reply to its review thread, as the PR's author (the right gh account, whichever is active).
Run by the board (y + confirm) or by /babysit when every gate is green. Refuses: resolved or gone threads, threads you
already answered, threads with no draft, and true misses unless --commit names a fix commit that is already on the PR
branch on GitHub (push first, then reply). The commit link is added to the reply. Never resolves a thread. Logs each post.
Usage: reply.py <repo path> <pr number> <thread id> [--commit <sha>] [--dry-run]
"""
import json, os, re, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import drafts as D  # noqa: E402

MUTATION = "mutation($id:ID!,$body:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id,body:$body}){comment{url}}}"


def refuse(pkt, draft, fix_live=False):
    """Why this reply must not go out, or None. pkt = the live thread (None when resolved or gone).
    fix_live = the fix commit is on the PR branch on GitHub."""
    if pkt is None or pkt["resolved"]:
        return "thread is resolved or gone"
    if pkt["answered"]:
        return "you already answered this thread"
    if not draft or not (draft.get("reply") or "").strip():
        return "no drafted reply for this thread"
    if draft.get("class") == "true_miss" and not fix_live:
        return "locked: a true miss's reply waits for its fix (--commit <sha>, pushed)"
    return None


def on_branch(repo, pr_url, sha, head):
    """True when sha is in the PR head's history on GitHub (so it was pushed)."""
    m = re.match(r"https://github\.com/([^/]+/[^/]+)/pull/", pr_url or "")
    if not m or not head:
        return False
    rc, st, _ = sh(["gh", "api", f"repos/{m.group(1)}/compare/{sha}...{head}", "--jq", ".status"], repo)
    return rc == 0 and st in ("ahead", "identical")


def log_action(entry):
    p = os.path.join(D.base_dir(), "actions.jsonl")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "a") as fh:
        fh.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **entry}) + "\n")


def sh(args, cwd, env=None):
    r = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=60, env=env)
    return r.returncode, r.stdout.strip(), r.stderr.strip()


def main(argv=None):
    a = list(argv if argv is not None else sys.argv[1:])
    dry = "--dry-run" in a
    a = [x for x in a if x != "--dry-run"]
    sha = None
    if "--commit" in a:
        i = a.index("--commit")
        sha = a[i + 1] if i + 1 < len(a) else ""
        del a[i:i + 2]
        if not re.fullmatch(r"[0-9a-f]{7,40}", sha):
            print("reply: --commit needs a commit sha", file=sys.stderr)
            return 2
    if len(a) != 3:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    repo, number, tid = a[0], int(a[1]), a[2]
    rc, out, err = sh(["gh", "pr", "view", str(number), "--json", "author,url,headRefOid"], repo)
    pr = json.loads(out) if not rc and out else {}
    author = (pr.get("author") or {}).get("login")
    if not author:
        print("reply: cannot read the PR author: " + err, file=sys.stderr)
        return 1
    rc, token, _ = sh(["gh", "auth", "token", "--user", author], repo)
    if rc or not token:
        print("reply: gh has no login for " + author + " (gh auth login)", file=sys.stderr)
        return 1
    pkt = next((p for p in D.fetch_threads(repo, number, author) if p["id"] == tid), None)
    draft = next((d for d in D.load_drafts(number) if d.get("thread") == tid), None)
    fix_live = bool(sha) and on_branch(repo, pr["url"], sha, pr["headRefOid"])
    why = refuse(pkt, draft, fix_live)
    if why:
        print("reply: " + why, file=sys.stderr)
        return 3
    body = draft["reply"] + (f"\n\nFix: {pr['url']}/commits/{sha}" if sha else "")
    if dry:
        print(json.dumps({"would": "post", "as": author, "pr": number, "thread": tid, "path": pkt["path"], "line": pkt["line"], "body": body}))
        return 0
    rc, out, err = sh(["gh", "api", "graphql", "-f", "query=" + MUTATION, "-f", "id=" + tid, "-f", "body=" + body], repo, {**os.environ, "GH_TOKEN": token})
    try:
        url = json.loads(out)["data"]["addPullRequestReviewThreadReply"]["comment"]["url"]
    except (ValueError, KeyError, TypeError):
        print("reply: GitHub refused: " + (err or out)[:300], file=sys.stderr)
        return 1
    log_action({"pr": number, "thread": tid, "act": "reply", "as": author, "url": url, **({"commit": sha} if sha else {})})
    draft["status"] = "answered"
    with open(D.draft_path(number, tid), "w") as fh:
        json.dump(draft, fh)  # one line per file
    print(json.dumps({"posted": url}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
