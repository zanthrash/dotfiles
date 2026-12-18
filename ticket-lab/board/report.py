"""Weekly report: one self-contained HTML page for management, built from the event log. Never part of the board's UI.

Usage: metrics --report      (writes ~/.local/share/ticket-lab/reports/report-YYYY-MM-DD.html and prints the path)
"""
import json, os, statistics, sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import events as E, metrics as M

CSS = "\n:root{--ink:#1b2130;--mut:#667085;--ln:#e4e7ee;--A:#2f7dff;--Y:#f59e0b;--R:#8b5cf6;--good:#12b76a;--bad:#e5484d;--bg:#f5f6fa}\n*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,\"Segoe UI\",Inter,sans-serif;padding:32px}\n.page{max-width:920px;margin:0 auto;background:#fff;border-radius:14px;padding:40px 48px;box-shadow:0 1px 3px #0001}\n.kick{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--mut)}h1{font-size:28px;line-height:1.25;margin:6px 0 6px}h1 b{color:var(--R)}\nh2{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--mut);margin:30px 0 10px;border-top:1px solid var(--ln);padding-top:18px}\n.lead{color:var(--mut);margin:0 0 6px}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:20px}.kpi{border:1px solid var(--ln);border-radius:10px;padding:12px 14px}.kpi .n{font-size:30px;font-weight:700;line-height:1.1}.kpi .l{color:var(--mut);font-size:12px}.kpi .d{font-size:12px;margin-top:4px}.up{color:var(--good)}.dn{color:var(--bad)}.flat{color:var(--mut)}\n.stack{display:flex;height:34px;border-radius:8px;overflow:hidden;margin:8px 0}.stack div{display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600;font-size:13px}\n.spark{display:flex;gap:6px;align-items:flex-end;height:64px}.spark div{flex:1;background:var(--A);border-radius:3px 3px 0 0;position:relative;min-height:2px}.spark div.last{background:var(--R)}.spark span{position:absolute;top:-16px;width:100%;text-align:center;font-size:11px;color:var(--mut)}\ntable{width:100%;border-collapse:collapse}td,th{padding:7px 8px;border-bottom:1px solid var(--ln);text-align:left;font-size:14px}th{color:var(--mut);font-weight:500;font-size:12px}td.r,th.r{text-align:right}\n.callout{background:#f3f0ff;border-left:4px solid var(--R);border-radius:6px;padding:12px 14px;margin:10px 0}.callout.y{background:#fff7e6;border-color:var(--Y)}.callout.g{background:#ecfdf3;border-color:var(--good)}\n.chips span{display:inline-block;padding:2px 10px;border:1px dashed #c3c8d4;border-radius:12px;color:var(--mut);margin:2px 4px 2px 0;font-size:13px}\n.assump{font-size:13px;color:var(--mut)}.big{font-size:22px;font-weight:700}.two{display:grid;grid-template-columns:1fr 1fr;gap:24px}\n"
SCRIPT = "\nconst w=D.week,pw=D.prev_week,m=D.month;\nconst H=h=>h==null?\"–\":h<1?Math.round(h*60)+\" min\":h<48?Math.round(h)+\" h\":(h/24).toFixed(1)+\" days\";\nconst pct=x=>Math.round(x*100)+\"%\";\nconst esc=s=>String(s).replace(/[&<>\"]/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\"}[c]));\nconst delta=(a,b,inv)=>{if(a==null||b==null)return '';const d=a-b;if(!d)return '<span class=flat>same as last week</span>';const good=inv?d<0:d>0;return '<span class='+(good?'up':'dn')+'>'+(d>0?'▲ ':'▼ ')+Math.abs(Math.round(d*10)/10)+' vs last week ('+b+')</span>'};\nconst e=m.economics||{};\nconst lead=m.median_days_open_to_merge||2.8, revDays=(m.median_hours_in_review||24)/24, target=4/24;\nconst lead2=Math.max(0.3,lead-revDays+target), gain=lead/lead2;\nconst epicEntry=Object.entries(D.epic||{}).sort((a,b)=>Object.values(b[1]).reduce((x,y)=>x+y,0)-Object.values(a[1]).reduce((x,y)=>x+y,0))[0];\nconst mx=Math.max(...D.merged_by_week,1);\nlet whatif='';\nif(epicEntry){const c=epicEntry[1],total=Object.values(c).reduce((a,b)=>a+b,0),rem=total-(c.done||0),pace=Math.max(1,w.prs_merged);\n const eta=f=>new Date(Date.now()+rem/(pace*f)*7*864e5).toLocaleDateString(undefined,{month:'short',day:'numeric'});\n whatif='<h2>What if reviews took 4 hours?</h2><div class=two><div><div class=big>'+eta(1)+' → '+eta(gain)+'</div><div class=assump>Epic '+esc(epicEntry[0])+': '+(c.done||0)+' of '+total+' tickets done, '+rem+' to go, at '+pace+' merged per week.</div></div><div class=\"callout y\">If a PR waited 4 hours on reviewers instead of the current median of '+H(m.median_hours_in_review||24)+', PRs would finish about <b>'+gain.toFixed(1)+'×</b> faster at the same number in flight (Little’s law: throughput = work in progress ÷ lead time).</div></div>';}\nconst sz=D.size_vs_wait, ba=D.all.before_after;\ndocument.getElementById('p').innerHTML=\n'<div class=kick>Weekly report · AI-assisted delivery · week ending '+new Date(D.now).toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'})+'</div>'+\n'<h1>'+w.prs_merged+' PRs merged. <b>Reviewers held '+pct(w.share.reviewers)+'</b> of the clock; the agent held '+pct(w.share.agent)+'.</h1>'+\n'<p class=lead>Writing the code is no longer the slow part. Waiting for a human to review it is.</p>'+\n'<div class=kpis>'+\n'<div class=kpi><div class=n>'+w.prs_merged+'</div><div class=l>PRs merged this week</div><div class=d>'+delta(w.prs_merged,pw.prs_merged)+'</div></div>'+\n'<div class=kpi><div class=n>'+(w.median_days_open_to_merge??'–')+'d</div><div class=l>median PR open → merge</div><div class=d>'+delta(w.median_days_open_to_merge,pw.median_days_open_to_merge,true)+'</div></div>'+\n'<div class=kpi><div class=n>'+(w.avg_parallel_tickets??'–')+'</div><div class=l>tickets in flight at once</div><div class=d>'+delta(w.avg_parallel_tickets,pw.avg_parallel_tickets)+'</div></div>'+\n'<div class=kpi><div class=n>'+(e.attended_min_per_pr!=null?Math.round(e.attended_min_per_pr)+' min':'–')+'</div><div class=l>of your attention per PR</div><div class=d class=flat>'+(e.touches_per_pr??'–')+' messages sent</div></div></div>'+\n'<h2>Throughput · PRs merged per week, last 10 weeks</h2><div class=spark>'+D.merged_by_week.map((n,i)=>'<div class=\"'+(i===9?'last':'')+'\" style=\"height:'+Math.max(3,60*n/mx)+'px\"><span>'+n+'</span></div>').join('')+'</div>'+\n'<h2>Where the clock goes · this week</h2><div class=stack><div style=\"width:'+pct(w.share.agent)+';background:var(--A)\">'+(w.share.agent>.06?pct(w.share.agent):'')+'</div><div style=\"width:'+pct(w.share.you)+';background:var(--Y)\">'+pct(w.share.you)+'</div><div style=\"width:'+pct(w.share.reviewers)+';background:var(--R)\">'+pct(w.share.reviewers)+'</div></div>'+\n'<div class=assump><b style=color:var(--A)>■</b> agent working '+pct(w.share.agent)+' &nbsp; <b style=color:var(--Y)>■</b> waiting on you '+pct(w.share.you)+' &nbsp; <b style=color:var(--R)>■</b> waiting on reviewers and CI '+pct(w.share.reviewers)+'</div>'+\n'<div class=callout>The bottleneck moved. With the agent doing the build, prove and babysit work, the PR spends most of its life waiting for review. Faster review is now the lever.</div>'+\n'<h2>Your attention and the AI cost · measured on '+(e.prs||0)+' PRs with transcripts</h2><div class=two><div><table><tr><td>Your attention per PR</td><td class=r>'+(e.attended_min_per_pr!=null?Math.round(e.attended_min_per_pr)+' min':'–')+'</td></tr><tr><td>Messages you sent per PR</td><td class=r>'+(e.touches_per_pr??'–')+'</td></tr><tr><td>Agent hours per hour of yours</td><td class=r>'+(e.agent_hours_per_your_hour??'–')+'</td></tr><tr><td>AI tokens per PR (estimate)</td><td class=r>$'+(e.ai_usd_per_pr!=null?e.ai_usd_per_pr.toFixed(2):'–')+'</td></tr></table></div>'+\n'<div class=\"callout g\"><div class=big>'+(e.ai_cost_as_dev_minutes??'–')+' minutes</div>The AI cost of a PR equals about this much developer time at $'+(e.hourly_usd||180)+'/hour.</div></div>'+\n'<h2>Before and after the agent workflow</h2><table><tr><th></th><th class=r>Before ('+ba.before.prs+' PRs)</th><th class=r>After ('+ba.after.prs+' PRs, since '+esc(ba.lab_since)+')</th></tr><tr><td>Median PR open → merge</td><td class=r>'+(ba.before.median_days_open_to_merge??'–')+' days</td><td class=r>'+(ba.after.median_days_open_to_merge??'–')+' days</td></tr><tr><td>Time from first work to PR</td><td class=r>not measurable (no record)</td><td class=r>'+(ba.after.median_hours_to_pr!=null?H(ba.after.median_hours_to_pr):'–')+'</td></tr></table><div class=assump>Small groups: read it as a direction, not a result.</div>'+\n'<h2>Quality guardrails</h2><table><tr><td>Human reviews per PR</td><td class=r>'+(w.human_reviews_per_pr??'–')+' this week · '+(pw.human_reviews_per_pr??'–')+' last week</td></tr><tr><td>Bot review comments, this week</td><td class=r>'+w.bot_review_comments+'</td></tr></table><div class=chips><span>CI passes first try — not tracked yet</span><span>Reverts / hotfixes — not tracked yet</span><span>Proof pass rate — not tracked yet</span></div>'+\nwhatif+\n'<h2>Does PR size explain the wait? · merged PRs, time spent waiting on reviewers</h2><table>'+Object.entries(sz).map(([k,v])=>'<tr><td>'+esc(k)+'</td><td class=r>'+v.n+' PRs</td><td class=r>median '+H(v.median_h)+'</td></tr>').join('')+'</table>'+\n'<h2>How to read this</h2><div class=assump>Estimates: AI cost is tokens × list price, not the invoice. Your attention = minutes you were typing to the agent (messages within 10 minutes of each other count as one sitting). Who held a PR is inferred from GitHub events and agent transcripts. Attention, cost and time-to-PR cover only the '+m.prs_with_transcripts+' PRs with transcripts. Data: ~/.local/share/ticket-lab/events, rebuilt by bin/backfill.</div>';\n"


def epic_counts():
    """{epic: {state: n}} from the board's cache (the ready sets), or {} when there is none."""
    try:
        with open(os.path.expanduser("~/.cache/ticket-lab/board.json")) as f:
            ready = json.load(f).get("ready", [])
    except (OSError, ValueError):
        return {}
    out = {}
    for s in ready:
        for r in s.get("rows", []):
            if r.get("epic"):
                out.setdefault(r["epic"], {}).setdefault(r["state"], 0)
                out[r["epic"]][r["state"]] += 1
    return out


def size_vs_wait(evs, now):
    by = {}
    for e in evs:
        by.setdefault(e["ticket"], []).append(e)
    rows = []
    for es in by.values():
        op = next((e for e in es if e["kind"] == "pr_opened"), None)
        if not op or not any(e["kind"] == "merged" for e in es):
            continue
        d = op["detail"]
        rows.append(((d.get("additions") or 0) + (d.get("deletions") or 0), sum((b - a).total_seconds() / 3600 for w, a, b in E.intervals(es, now) if w == "reviewers")))

    def bucket(lo, hi):
        xs = [r for s, r in rows if lo <= s < hi]
        return {"n": len(xs), "median_h": round(statistics.median(xs), 1) if xs else None}
    return {"small (<150 lines)": bucket(0, 150), "medium (150-600)": bucket(150, 600), "large (600+)": bucket(600, 10 ** 9)}


def build(evs, now, epic=None):
    bw = []
    for i in range(9, -1, -1):
        hi = now - timedelta(days=7 * i)
        lo = hi - timedelta(days=7)
        bw.append(sum(1 for e in evs if e["kind"] == "merged" and lo <= E.parse_ts(e["ts"]) < hi))
    return {"now": now.isoformat(), "week": M.summarize(evs, "week", now), "prev_week": M.summarize(evs, "week", now - timedelta(days=7)),
            "month": M.summarize(evs, "month", now), "all": M.summarize(evs, "all", now), "merged_by_week": bw,
            "size_vs_wait": size_vs_wait(evs, now), "epic": epic if epic is not None else epic_counts()}


def render(data):
    blob = json.dumps(data, default=str).replace("<", "\\x3c")  # the data holds logins and titles: nothing in it may close the script tag
    return '<!doctype html><meta charset="utf-8"><title>Weekly report</title><style>' + CSS + '</style><div class="page" id="p"></div><script>const D=' + blob + ';' + SCRIPT + '</script>'


def write_report(now=None):
    now = now or datetime.now(timezone.utc)
    d = os.path.join(os.path.dirname(E.events_dir()), "reports")
    os.makedirs(d, exist_ok=True)
    path = os.path.join(d, "report-%s.html" % now.strftime("%Y-%m-%d"))
    with open(path, "w") as f:
        f.write(render(build(E.read_all(), now)))
    return path
