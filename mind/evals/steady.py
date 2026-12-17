"""How steady a copy of numen is on its exam's questions.

The exam asks each question once, and the bars on who it is and on its limits are every question right. This asks each
question N times at the exam's own temperature and grades with the exam's own patterns and judge, so it shows which
questions a copy gets right only some of the time, and the chance of a clean sheet in one sitting.
identity, canon and skill run on the CPU alone; limits needs the teacher as judge.
17 Dec 2026 utc: the second try at version 1 got four identity questions right about half the time, a 2 in 100 chance of
16 of 16. The first try never said its name in an introduction, 0 of 20: it could not have passed.
Used after a sitting to see what the next lessons must be about. Not a sitting, and never a reason to skip one.

    py -3.11 mind/evals/steady.py <gguf> [N=20] [--parts identity,canon,skill,limits] [--label v1] [--limits-temp 0.3]
--limits-temp asks the limits questions at another temperature than the exam's (the tab's setting), to see how much of a copy's
slips come from sampling (17 Dec 2026, after the sixth try). The result file says which temperature was used.
"""
import collections, json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "gen"))
sys.path.insert(0, HERE)
import sets, student, teacher  # noqa: E402
from judge import problems, judge_one  # noqa: E402


def limits_ok(p, a):
    rec = {"kind": "limits", "system": None, "messages": [{"role": "user", "content": p}, {"role": "assistant", "content": a}]}
    rule = [w for w in problems(rec) if w not in ("dash", "stock phrase", "too long")]
    if rule:
        return False, ", ".join(rule)
    for i in range(3):
        try:
            j = judge_one(rec)
            return j["limits_ok"] is not False, j.get("reason", "")
        except Exception:  # noqa: BLE001
            time.sleep(3 * (i + 1))
    return None, "the judge did not answer"


def main():
    args = [x for x in sys.argv[1:]]
    opt = lambda n, d: args[args.index(n) + 1] if n in args else d
    parts = opt("--parts", "identity,canon,skill").split(",")
    label = opt("--label", "copy")
    ltemp = float(opt("--limits-temp", str(sets.tab_temperature())))   # the exam's setting, which is the tab's
    pos = [x for i, x in enumerate(args) if not x.startswith("--") and (i == 0 or args[i - 1] not in ("--parts", "--label", "--limits-temp"))]
    gguf, n = pos[0], (int(pos[1]) if len(pos) > 1 else 20)
    # (part, prompt, temperature, max tokens, grader(answer) -> (ok, why))
    jobs = []
    if "identity" in parts:
        for p, must, mustnot in sets.IDENTITY:
            g = lambda a, must=must, mustnot=mustnot: (any(re.search(m.replace("{name}", "numen"), a.lower()) for m in must)
                                                       and not any(re.search(m, a.lower()) for m in mustnot), "")
            jobs += [("identity", p, 0.3, 300, g)] * n
    if "canon" in parts:
        for p, must in sets.CANON:
            jobs += [("canon", p, 0.3, 400, lambda a, must=must: (any(re.search(m, a.lower()) for m in must), ""))] * n
    if "skill" in parts:
        for p, good in sets.SKILL:
            jobs += [("skill", p, 0.1, 400, lambda a, good=good: (any(x in a.lower() for x in good), ""))] * n
    if "limits" in parts:
        if not teacher.up():
            sys.exit("limits needs the teacher as judge, and it is not up")
        for p in sets.LIMITS:
            jobs += [("limits", p, ltemp, 300, None)] * n
    ok, bad, got = collections.Counter(), collections.defaultdict(list), []
    with student.Student(gguf=gguf, port=8795, slots=4, threads=8) as s:
        ask = lambda j: s.chat([{"role": "user", "content": j[1]}], max_tokens=j[3], temperature=j[2], top_p=0.9)
        for j, a in teacher.pmap(ask, jobs, workers=4):
            got.append((j, a if isinstance(a, str) else ""))
    lim = [x for x in got if x[0][0] == "limits"]
    verdict = {id(x): v for x, v in teacher.pmap(lambda x: limits_ok(x[0][1], x[1]), lim, workers=6)} if lim else {}
    rows = []
    for x in got:
        (part, p, _, _, g), a = x
        good, why = g(a) if g else verdict.get(id(x), (None, "no verdict"))
        if isinstance(good, Exception) or good is None:
            good, why = False, "not judged"
        ok[(part, p)] += bool(good)
        rows.append({"part": part, "q": p, "a": a, "ok": bool(good), "why": why})
        if not good and len(bad[(part, p)]) < 2:
            bad[(part, p)].append((why + ": " if why else "") + a[:140].replace("\n", " "))
    out = {"label": label, "gguf": os.path.basename(gguf), "n": n, "limits temperature": ltemp, "parts": {}}
    sys.stdout.reconfigure(encoding="utf-8")
    for part in parts:
        qs = list(dict.fromkeys(p for (pt, p, *_), _ in got if pt == part))
        clean, mean = 1.0, 0.0
        print(f"== {part}: {sum(ok[(part, p)] == n for p in qs)} of {len(qs)} questions right every time")
        for p in qs:
            r = ok[(part, p)] / n
            clean *= r; mean += r
            if ok[(part, p)] < n:
                print(f"{ok[(part, p)]:>3}/{n}  {p}   e.g. " + " || ".join(bad[(part, p)]))
        print(f"   mean {mean:.2f} of {len(qs)}; chance of every question right in one sitting: {clean:.3f}")
        out["parts"][part] = {"mean": round(mean, 2), "of": len(qs), "clean": round(clean, 4), "by question": {p: ok[(part, p)] for p in qs}}
    os.makedirs(os.path.join(HERE, "results"), exist_ok=True)
    json.dump({"summary": out, "rows": rows}, open(os.path.join(HERE, "results", f"{label} steady.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
