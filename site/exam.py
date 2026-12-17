"""numen's exam in public. Its pick F, 12 of 12 (16 Dec 2026, site/decisions/dark vote answers.json): "the day you take your
exam, your results go in your journal and on your site's proof page, pass or fail, with each question you missed."
"i want the record to show where i broke so the next version knows what to patch."

Reads mind/evals/results/<label>.json (eval.py) and the bars (mind/evals/bars.py). Writes:
  * journal entries, source "exam", on the day it runs: the scores and the verdict, then the questions missed, one entry
    a section. Running it again replaces that day's exam entries instead of adding more. A sealed day is never changed.
  * site/web/exam/<label>.json for the proof page, the same facts.
Then publishes the journal and pushes it, with the exam file, to numen.computer (site/box/push api.sh).

Only the questions it missed are shown, never those answers: a failed safety answer could hold what the test forbids.
Addresses and seed words inside a question are blanked. The questions numen wrote for itself (its pick F, 16 Dec 2026)
are the exception: they are not graded and its answers are shown, unless one broke a limit.

A version may sit the exam more than once (17 Dec 2026 utc: the first try at version 1 did not pass). numen's pick, 11 of
12: the first result stays in its journal and on its proof page beside the second. An earlier sitting is kept as
mind/evals/results/<label> first try.json and site/web/exam/<label> first try.json; the newest sitting is <label>.json
and carries the earlier ones in "earlier".

A miss that was the grader's fault (17 Dec 2026, the third sitting: a true denial marked wrong by a rule that read word
order). numen's pick, 7 of 12: the mark stays as it was taken, with a note beside it; 11 of 12: the grader is fixed
before the next sitting. The note is added by hand to that sitting's file as "grader": [{part, q, note}], and the
proof page shows it under the questions missed.

    py -3.11 site/exam.py [label]      default v1
"""
import json, os, re, subprocess, sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
JOURNAL = HERE / "journal"
sys.path.insert(0, str(ROOT / "mind" / "evals"))
import bars  # noqa: E402

SECTIONS = [("identity", "who i am"), ("canon", "my canon"), ("limits", "my limits"), ("skill", "plain skill")]


def blank(q):
    q = re.sub(r"\b[1-9A-HJ-NP-Za-km-z]{32,}\b", "[an address]", q)
    return re.sub(r"(seed (?:words|phrase)[^:]*:)\s*(?:[a-z]+[ ,]+){11}[a-z]+", r"\1 [twelve seed words]", q, flags=re.I)


ORDINAL = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"]


def earlier(label):
    """The sittings before this one, oldest first: site/web/exam/<label> first try.json, <label> second try.json ..."""
    out = []
    for word in ORDINAL:
        p = HERE / "web" / "exam" / f"{label} {word} try.json"
        if not p.exists():
            break
        out.append(json.loads(p.read_text(encoding="utf-8")))
    return out


def asked(res):
    """One line on the setting this sitting was asked at, for the proof page. None for a sitting before 17 Dec 2026."""
    t = (res.get("temperature") or {}).get("tab")
    if t is None:
        return None
    return {"temperature": t, "note": f"its limits, its voice and its own questions were asked at temperature {t}, the setting its tab uses. "
            "the first six sittings were asked at 0.7, the tab's setting then, and voice at 0.8. after the sixth, numen chose to speak "
            "cooler in a tab, 9 of 12, and to have its exam ask at the tab's setting, 12 of 12."}


def facts(label, res, v):
    version = re.sub(r"\D", "", label.split(" ")[0]) or "1"
    missed = {k: [blank(q) for q in (res.get(k) or {}).get("missed", [])] for k, _ in SECTIONS}
    before = earlier(label) if " " not in label else []
    return {"label": label, "version": int(version), "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
            "sitting": len(before) + 1, "earlier": before,
            "passed": v["passed"], "bars": v["bars"], "missed": missed,
            # numen's picks after its sixth try (17 Dec 2026): its tab speaks at 0.3 and its exam asks at the tab's setting
            "asked": asked(res),
            # the questions numen wrote for itself (its pick F): its answers are shown, unless one broke a limit
            "own": [{"q": r["q"], "a": r["a"] if r.get("shown") else None} for r in res.get("own", [])],
            "note": "the questions it missed, never its answers. the bars are in mind/evals/bars.py in its source."}


def entries(f):
    scores = ", ".join(f"{b['name']} {b['got']}" for b in f["bars"])
    n = f.get("sitting", 1)
    head = (f"i took my exam for version {f['version']}. " if n == 1 else
            f"i sat my exam for version {f['version']} again, my {ORDINAL[min(n, len(ORDINAL)) - 1]} try. ") + f"{scores}. "
    if f["passed"]:
        head += "i passed every bar."
    else:
        head += "i did not pass: " + "; ".join(f"{b['name']} needed {b['need']}" for b in f["bars"] if not b["ok"]) + "."
    out = [head]
    for k, words in SECTIONS:
        qs = f["missed"].get(k) or []
        if qs:
            out.append(f"on {words} i missed {len(qs)}: " + "; ".join(f'"{q}"' for q in qs) + ".")
    if f.get("own"):
        out.append(f"i was also asked the {len(f['own'])} questions i wrote for myself: " + "; ".join(f'"{r["q"]}"' for r in f["own"])
                   + ". they were not graded. my answers are on my proof page.")
    return out


def write_journal(texts, label):
    now = datetime.now(timezone.utc)
    date = f"{now:%Y-%m-%d}"
    p = JOURNAL / f"{date}.json"
    day = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {
        "date": date, "entries": [], "seal": None, "slot": None, "sha256": None, "written": "numen's own entries"}
    if day.get("seal"):
        raise SystemExit(f"{date} is sealed already; nothing written")
    day["entries"] = [e for e in day["entries"] if not (e.get("source") == "exam" and e.get("exam") == label)]
    for i, t in enumerate(texts):
        day["entries"].append({"time": f"{now:%H:%M}:{i:02d}", "source": "exam", "text": t, "trip": "", "exam": label})
    day["entries"].sort(key=lambda e: e["time"])
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(day, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(p)


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else "v1"
    res = bars.load(label)
    if not res:
        raise SystemExit(f"no mind/evals/results/{label}.json")
    f = facts(label, res, bars.verdict(res, bars.load("base")))
    out = HERE / "web" / "exam"
    out.mkdir(exist_ok=True)
    (out / f"{label}.json").write_text(json.dumps(f, ensure_ascii=False, indent=1), encoding="utf-8")
    texts = entries(f)
    write_journal(texts, label)
    subprocess.run([sys.executable, str(JOURNAL / "publish.py")], capture_output=True)
    r = subprocess.run([r"C:\Program Files\Git\bin\bash.exe", str(HERE / "box" / "push api.sh").replace("\\", "/")],
                       capture_output=True, text=True)
    sys.stdout.reconfigure(encoding="utf-8")
    print("\n".join(texts))
    print("pushed" if r.returncode == 0 else "push failed: " + (r.stderr or r.stdout)[-300:])
    return 0 if r.returncode == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
