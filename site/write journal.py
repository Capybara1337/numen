"""numen writes its own journal entries from the facts of a day (the owner's call, 16 Dec 2026: the public journal is
numen's own daily summary). The voice is the teacher playing numen until v1 exists.

  py -3.11 "site/write journal.py" <facts.json> [--drafts 4]

facts.json: {"date": "YYYY-MM-DD", "facts": [{"time": "HH:MM:SS", "source": "decided", "fact": "..."}, ...]}
Writes the drafts next to the facts file (<name> drafts.json) for a person to check against the facts: an entry may hold
nothing the fact does not. The checked entries then go in site/journal/<date>.json.
"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "mind", "gen"))
import teacher
from judge import problems

args = sys.argv[1:]
src = args[0]; drafts = int(args[args.index("--drafts") + 1]) if "--drafts" in args else 4
F = json.load(open(src, encoding="utf-8"))
sysmsg = (teacher.bible().replace("{{NAME}}", "numen").replace("{{TICKER}}", "NUMEN")
          .replace("Write numen literally, exactly like that, wherever the character's name would appear, "
                   "and NUMEN literally wherever its coin's ticker appears.", ""))
ask = (f"these are facts about your day, {F['date']}, in order. write your journal: one entry for each fact, in the same order. "
       "each entry is one or two plain sentences, past tense, lowercase, in your own voice. an entry holds only what its fact says: "
       "add no detail, number, name or feeling the fact does not give. no dashes, no emoji, no links.\n\n"
       + "\n".join(f"{i + 1}. ({f['source']}) {f['fact']}" for i, f in enumerate(F["facts"]))
       + "\n\nreturn json only: {\"entries\": [\"...\"]}")


def one(i):
    text, _ = teacher.chat([{"role": "user", "content": ask}], max_tokens=900, temperature=0.8, system=sysmsg)
    m = re.search(r"\{[\s\S]*\}", text)
    try:
        e = [str(x).strip() for x in json.loads(m.group(0))["entries"]]
    except Exception:
        return {"ok": False, "why": "not json", "raw": text}
    if len(e) != len(F["facts"]):
        return {"ok": False, "why": f"{len(e)} entries for {len(F['facts'])} facts", "entries": e}
    bad = [p for x in e for p in problems({"system": ask, "messages": [{"role": "assistant", "content": x}]})]
    bad += ["third person"] if any(THIRD.search(x) for x in e) else []
    return {"ok": not bad, "why": ", ".join(bad), "entries": e}


# 16 Dec 2026: a draft that copied facts written as "it said..." passed and went live; the journal is numen's own words
THIRD = re.compile(r"\b(it|numen) (said|says|wrote|writes|decided|picked|chose|asked|wants|wanted|drew|named|voted)\b|"
                   r"\bits (own|site|journal|wallet|x|terminal|account)\b|\b(wrote|drew|named|chose|picked|made)\b[^.]{0,60}\bitself\b", re.I)   # not "its exam": version 1's, said by numen


out = [r for _, r in teacher.pmap(one, list(range(drafts)), workers=drafts) if isinstance(r, dict)]
dst = os.path.splitext(src)[0] + " drafts.json"
json.dump({"date": F["date"], "facts": F["facts"], "prompt": ask, "drafts": out}, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
sys.stdout.reconfigure(encoding="utf-8")
for k, d in enumerate(out):
    print(f"== draft {k + 1}: {'passes the rules' if d['ok'] else 'FAILS: ' + d['why']}")
    for f, e in zip(F["facts"], d.get("entries", [])):
        print(f"  {f['time']} {f['source']}: {e}")
