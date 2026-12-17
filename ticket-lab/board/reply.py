"""reply: post ONE drafted reply to its review thread, as the PR's author (the right gh account, whichever is active).
The board runs it only after you press y and confirm. Refuses: resolved or gone threads, threads you already answered,
threads with no draft, and true misses (their reply waits for the fix). Never resolves a thread. Logs each post.
Usage: reply.py <repo path> <pr number> <thread id> [--dry-run]
"""
import json, os, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import drafts as D  # noqa: E402

MUTATION = "mutation($id:ID!,$body:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id,body:$body}){comment{url}}}"


def refuse(pkt, draft):
    """Why this reply must not go out, or None. pkt = the live thread (None when resolved or gone)."""
    if pkt is None or pkt["resolved"]:
        return "thread is resolved or gone"
    if pkt["answered"]:
        return "you already answered this thread"
    if not draft or not (draft.get("reply") or "").strip():
        return "no drafted reply for this thread"
    if draft.get("class") == "true_miss":
        return "locked: a true miss's reply waits for its fix"
    return None


def log_action(entry):
    p = os.path.join(D.base_dir(), "actions.jsonl")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "a") as fh:
        fh.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **entry}) + "\n")


def sh(args, cwd, env=None):
    r = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=60, env=env)
    return r.returncode, r.stdout.strip(), r.stderr.strip()


def main(argv=None):
    a = [x for x in (argv if argv is not None else sys.argv[1:]) if x != "--dry-run"]
    dry = "--dry-run" in (argv if argv is not None else sys.argv[1:])
    if len(a) != 3:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    repo, number, tid = a[0], int(a[1]), a[2]
    rc, author, err = sh(["gh", "pr", "view", str(number), "--json", "author", "-q", ".author.login"], repo)
    if rc or not author:
        print("reply: cannot read the PR author: " + err, file=sys.stderr)
        return 1
    rc, token, _ = sh(["gh", "auth", "token", "--user", author], repo)
    if rc or not token:
        print("reply: gh has no login for " + author + " (gh auth login)", file=sys.stderr)
        return 1
    pkt = next((p for p in D.fetch_threads(repo, number, author) if p["id"] == tid), None)
    draft = next((d for d in D.load_drafts(number) if d.get("thread") == tid), None)
    why = refuse(pkt, draft)
    if why:
        print("reply: " + why, file=sys.stderr)
        return 3
    if dry:
        print(json.dumps({"would": "post", "as": author, "pr": number, "thread": tid, "path": pkt["path"], "line": pkt["line"], "body": draft["reply"]}))
        return 0
    rc, out, err = sh(["gh", "api", "graphql", "-f", "query=" + MUTATION, "-f", "id=" + tid, "-f", "body=" + draft["reply"]], repo, {**os.environ, "GH_TOKEN": token})
    try:
        url = json.loads(out)["data"]["addPullRequestReviewThreadReply"]["comment"]["url"]
    except (ValueError, KeyError, TypeError):
        print("reply: GitHub refused: " + (err or out)[:300], file=sys.stderr)
        return 1
    log_action({"pr": number, "thread": tid, "act": "reply", "as": author, "url": url})
    draft["status"] = "answered"
    with open(D.draft_path(number, tid), "w") as fh:
        json.dump(draft, fh)  # one line per file
    print(json.dumps({"posted": url}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
