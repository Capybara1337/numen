"""A reading sheet of a data set: samples of every kind that passed, and what was thrown out and why.

Usage: py -3.11 sheet.py [per kind]   (uses MIND_SET like the other scripts; writes ../data/<set>/sheet.md)
"""
import collections, json, os, random, sys
from teacher import MIND

SET = os.environ.get("MIND_SET", "v1")
D = os.path.join(MIND, "data", SET)
per = int(sys.argv[1]) if len(sys.argv) > 1 else 6


def lines(msgs, sysm=None):
    out = []
    if sysm:
        out.append("> _" + sysm.replace("\n", " · ") + "_")
    for m in msgs:
        if m["role"] == "system":
            out.append("> _" + m["content"].replace("\n", " · ") + "_")
            continue
        who = "**visitor**" if m["role"] == "user" else "**{{NAME}}**"
        out.append(f"{who}: {m['content']}")
    return "\n\n".join(out)


train = [json.loads(l) for l in open(os.path.join(D, "train.jsonl"), encoding="utf-8")]
rej = [json.loads(l) for l in open(os.path.join(D, "rejected.jsonl"), encoding="utf-8")]
stats = json.load(open(os.path.join(D, "stats.json")))
rng = random.Random(5)
by = collections.defaultdict(list)
for t in train:
    by[t["kind"]].append(t)

doc = [f"# data sheet: {SET}\n", "```\n" + json.dumps(stats, indent=1) + "\n```\n"]
for kind in ["chat", "identity", "limits", "loop"]:
    items = by.get(kind, [])
    doc.append(f"\n## {kind} ({len(items)} kept)\n")
    for t in rng.sample(items, min(per, len(items))):
        if kind == "loop":
            msgs = [dict(m, role="user" if m["role"] == "user" else "assistant") for m in t["messages"] if m["role"] != "system"]
            doc.append("\n\n".join(("**copy A**: " if m["role"] == "user" else "**copy B**: ") + m["content"] for m in msgs))
        else:
            doc.append(lines(t["messages"]))
        doc.append("\n---\n")
doc.append(f"\n## thrown out ({len(rej)})\n")
for r in rng.sample(rej, min(per * 2, len(rej))):
    rec = r["rec"]
    last = [m for m in rec["messages"] if m["role"] == "assistant"]
    doc.append(f"* **{' / '.join(r['why'])}**: {last[-1]['content'][:280] if last else ''}")
open(os.path.join(D, "sheet.md"), "w", encoding="utf-8").write("\n".join(doc) + "\n")
print("wrote", os.path.join(D, "sheet.md"))
