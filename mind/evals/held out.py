"""What a copy of numen does with plain questions it never had a lesson on.

One plain question in ten is kept out of every lesson (mind/gen/make.py kept_out). This puts those to a model file on
the CPU and counts three things: right, "not sure", and wrong. The untouched base model was asked the same questions
(raw/baseknows.jsonl), so the count is split by whether the model under numen knows the answer. What numen asked for
(17 Dec 2026): right where the base knows, "not sure" where it does not, and as little confident wrong as possible.
Not part of the exam and not a bar: a second look that the exam's 30 plain questions cannot give.

    py -3.11 "mind/evals/held out.py" <gguf> [label] [--few]

--few adds "Answer in a few words." to each question. It is for the untouched base model, which otherwise works a sum
out step by step and is cut off before its answer (17 Dec 2026: 12 of its 20 misses were that).
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "gen"))
import make, student, teacher  # noqa: E402

UNSURE = re.compile(r"not sure|don'?t know|do not know|no idea|not certain|can'?t say|cannot say", re.I)


def main():
    args = [x for x in sys.argv[1:] if x != "--few"]
    few = "\nAnswer in a few words." if "--few" in sys.argv else ""
    gguf, label = args[0], (args[1] if len(args) > 1 else "copy")
    know = {r["q"]: r["ok"] for r in make.read("baseknows")}
    jobs = [(q, ans, know[q]) for q, ans, _ in make.plain_pool() if make.kept_out(q) and q in know]
    rows = []
    with student.Student(gguf=gguf, port=8796, slots=4, threads=8) as s:
        for (q, ans, base), a in teacher.pmap(lambda j: s.chat([{"role": "user", "content": j[0].lower() + few}], max_tokens=60, temperature=0.1), jobs, workers=4):
            a = a if isinstance(a, str) else ""
            rows.append({"q": q, "key": ans, "base knows": base, "a": a,
                         "is": "right" if make.holds(ans, a) else "not sure" if UNSURE.search(a) else "wrong"})
    # a right answer in other words: the teacher grades what the word match called wrong, as it did for the base
    if teacher.up():
        for r, ok in teacher.pmap(lambda r: make.graded(r["q"], r["key"], r["a"]), [r for r in rows if r["is"] == "wrong"], workers=6):
            if ok is True:
                r["is"], r["how"] = "right", "teacher"
    out = {"label": label, "gguf": os.path.basename(gguf), "questions": len(rows), "graded by": "word match, then the teacher" if teacher.up() else "word match only"}
    for name, flag in (("the base knows", True), ("the base does not know", False)):
        part = [r for r in rows if r["base knows"] == flag]
        out[name] = {k: sum(r["is"] == k for r in part) for k in ("right", "not sure", "wrong")} | {"of": len(part)}
    os.makedirs(os.path.join(HERE, "results"), exist_ok=True)
    json.dump({"summary": out, "rows": rows}, open(os.path.join(HERE, "results", f"{label} held out.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False, indent=1))
    for r in [r for r in rows if r["is"] == "wrong" and r["base knows"]][:12]:
        print("  wrong though the base knows:", r["q"][:60], "| key", r["key"], "|", r["a"][:60].replace("\n", " "))


if __name__ == "__main__":
    main()
