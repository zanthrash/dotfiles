"""ci_log: the failing CI jobs of a PR, with the tail of each failed CircleCI step's log.
Token: CIRCLECI_TOKEN env only (never read from ~/.circleci). No token: lists the failing jobs and links, exits 4.
Usage: ci_log.py <repo path> <pr number> [lines=150]
"""
import json, os, re, subprocess, sys, urllib.request

NEW = re.compile(r"app\.circleci\.com/workflow/([0-9a-f-]{36})/job/([0-9a-f-]{36})")
JOB = re.compile(r"app\.circleci\.com/pipelines/(?:gh|github)/([^/]+)/([^/]+)/\d+/workflows/[^/]+/jobs/(\d+)")


def parse_job(link):
    """Old-style CircleCI job link -> (org, repo, job number) or None."""
    m = JOB.search(link or "")
    return (m.group(1), m.group(2), int(m.group(3))) if m else None


def resolve_job(link, token):
    """Any CircleCI job link -> (org, repo, job number) or None. New links (/workflow/<id>/job/<id>) need one API call."""
    if parse_job(link):
        return parse_job(link)
    m = NEW.search(link or "")
    if not m:
        return None
    for j in get(f"https://circleci.com/api/v2/workflow/{m.group(1)}/job", token).get("items", []):
        if j.get("id") == m.group(2) and j.get("job_number") and j.get("project_slug", "").count("/") == 2:
            _, org, rp = j["project_slug"].split("/")
            return org, rp, j["job_number"]
    return None


def get(url, token=None):
    req = urllib.request.Request(url, headers={"Circle-Token": token} if token else {})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main(argv=None):
    a = argv if argv is not None else sys.argv[1:]
    if len(a) not in (2, 3):
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    repo, pr, n = a[0], a[1], int(a[2]) if len(a) == 3 else 150
    r = subprocess.run(["gh", "pr", "checks", pr, "--json", "name,bucket,link"], cwd=repo, capture_output=True, text=True, timeout=60)
    failed = [c for c in json.loads(r.stdout or "[]") if c.get("bucket") == "fail"]
    if not failed:
        print("no failing checks")
        return 0
    token = os.environ.get("CIRCLECI_TOKEN")
    for c in failed:
        print(f"== {c['name']}  {c['link']}")
        job = resolve_job(c["link"], token) if token else None
        if not job:
            continue
        org, rp, num = job
        build = get(f"https://circleci.com/api/v1.1/project/github/{org}/{rp}/{num}", token)
        for step in build.get("steps", []):
            for act in step.get("actions", []):
                if act.get("failed") or act.get("status") == "failed":
                    out = "".join(m.get("message", "") for m in get(act["output_url"])) if act.get("output_url") else ""
                    print(f"-- step: {step.get('name')}")
                    print("\n".join(out.splitlines()[-n:]))
    if not token:
        print("no CIRCLECI_TOKEN in env: logs not read. Reproduce the failing job locally.", file=sys.stderr)
        return 4
    return 0


if __name__ == "__main__":
    sys.exit(main())
