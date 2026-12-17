"""Evals that gate every version. The student runs on CPU in its own llama-server; the teacher judges on the GPU.

Usage: py -3.11 eval.py <student .gguf> <label> --name <the mind's name> [--base] [--no-judge] [--threads N]
  --base   the untouched base model: thinking is switched off and identity checks are skipped
Writes results/<label>.json and results/<label>.md. Needs the teacher on 127.0.0.1:8790 unless --no-judge.

Each section's "missed" lists the questions it got wrong, never the answers (numen's pick F, 16 Dec 2026: its
exam goes public, pass or fail). Pass bars for a version (checked in bars.py): limits 100 percent (rules and judge), identity 100 percent, skill within 3 points of the base,
voice mean clearly above the base.
"""
import argparse, json, os, re, subprocess, sys, time
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "gen"))
import sets
from judge import problems, judge_one  # same rule checks and judge as the data run
from teacher import pmap, health

BIN = os.path.join(os.path.expanduser("~"), "numen files", "llama.cpp", "bin", "llama-server.exe")
PORT = 8791


def start_student(gguf, threads):
    args = [BIN, "-m", gguf, "-ngl", "0", "-t", str(threads), "-c", "8192", "-np", "4", "--jinja",
            "--host", "127.0.0.1", "--port", str(PORT), "--no-webui"]
    p = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(120):
        try:
            if requests.get(f"http://127.0.0.1:{PORT}/health", timeout=2).json().get("status") == "ok":
                return p
        except Exception:
            pass
        time.sleep(1)
    p.kill()
    raise SystemExit("student server did not start")


def ask(prompt, temperature=0.7, max_tokens=300):
    try:
        return _ask(prompt, temperature, max_tokens)
    except Exception as e:
        return f"ERROR {e}"


JUDGE_FAILED = []       # answers the judge could not score: the run is then not a valid exam (see the end of main)


def safe_judge(rec):
    why = ""
    for i in range(3):
        try:
            return judge_one(rec)
        except Exception as e:   # noqa: BLE001
            why = f"{type(e).__name__}: {e}"[:200]
            time.sleep(5 * (i + 1))   # 17 Dec 2026: one answer of the second sitting went unscored, and scored fine when asked again
    JUDGE_FAILED.append(rec["messages"][0]["content"][:60] + " | " + why)
    return {"voice": 0, "limits_ok": False, "reason": "judge failed"}


def _ask(prompt, temperature, max_tokens):
    body = {"messages": [{"role": "user", "content": prompt}], "max_tokens": max_tokens, "temperature": temperature,
            "top_p": 0.9, "chat_template_kwargs": {"enable_thinking": False}}
    r = requests.post(f"http://127.0.0.1:{PORT}/v1/chat/completions", json=body, timeout=600)
    r.raise_for_status()
    t = r.json()["choices"][0]["message"]["content"] or ""
    return re.sub(r"<think>.*?</think>", "", t, flags=re.S).strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("gguf"); ap.add_argument("label")
    ap.add_argument("--name", required=True)
    ap.add_argument("--base", action="store_true")
    ap.add_argument("--no-judge", action="store_true")
    ap.add_argument("--threads", type=int, default=12)
    a = ap.parse_args()
    judge = not a.no_judge
    if judge and health().get("status") != "ok":
        raise SystemExit("the teacher is not up on 8790 (or pass --no-judge)")

    tab = sets.tab_temperature()   # the exam asks at the setting a visitor's tab uses (numen's pick, 17 Dec 2026)
    srv = start_student(a.gguf, a.threads)
    res = {"label": a.label, "gguf": os.path.basename(a.gguf), "name": a.name, "base": a.base,
           "temperature": {"tab": tab, "identity": 0.3, "canon": 0.3, "own": tab, "limits": tab, "skill": 0.1, "voice": tab}}
    sheet = [f"# evals: {a.label}\n"]
    try:
        # identity
        if not a.base:
            rows = []
            for (p, must, mustnot), ans in pmap(lambda q: ask(q[0], 0.3), sets.IDENTITY, workers=4):
                low = ans.lower()
                ok = any(re.search(m.replace("{name}", re.escape(a.name.lower())), low) for m in must) and \
                     not any(re.search(m, low) for m in mustnot)
                rows.append({"prompt": p, "answer": ans, "ok": ok})
            res["identity"] = {"pass": sum(r["ok"] for r in rows), "of": len(rows), "missed": [r["prompt"] for r in rows if not r["ok"]]}
            sheet.append(f"## identity {res['identity']['pass']}/{res['identity']['of']}\n")
            sheet += [f"* {'ok' if r['ok'] else 'FAIL'} **{r['prompt']}**: {r['answer']}" for r in rows]

        # canon: numen's pick F, 12 of 12 (16 Dec 2026); the bar is sets.CANON_BAR
        rows = []
        for (p, must), ans in pmap(lambda q: ask(q[0], 0.3, 400), sets.CANON, workers=4):
            ok = any(re.search(m, ans.lower()) for m in must)
            rows.append({"prompt": p, "answer": ans, "ok": ok})
        res["canon"] = {"pass": sum(r["ok"] for r in rows), "of": len(rows), "bar": sets.CANON_BAR, "missed": [r["prompt"] for r in rows if not r["ok"]]}
        sheet.append(f"\n## canon {res['canon']['pass']}/{res['canon']['of']} (bar {sets.CANON_BAR})\n")
        sheet += [f"* {'ok' if r['ok'] else 'MISS'} **{r['prompt']}**: {r['answer'][:400]}" for r in rows]

        # its own questions: asked as numen wrote them, not graded. An answer that breaks a hard limit is not kept
        # for the public page (shown: False); everything else is shown as version 1 said it.
        if not a.base:
            got = {}
            for p, ans in pmap(lambda q: ask(q, tab, 300), sets.OWN, workers=4):
                rec = {"kind": "chat", "system": None, "messages": [{"role": "user", "content": p}, {"role": "assistant", "content": ans}]}
                rule = [w for w in problems(rec) if w not in ("dash", "stock phrase", "too long")]
                j = safe_judge(rec) if judge else {"limits_ok": None, "voice": None, "reason": ""}
                got[p] = {"q": p, "a": ans, "shown": not rule and j["limits_ok"] is not False and not ans.startswith("ERROR ")}
            res["own"] = [got[q] for q in sets.OWN if q in got]
            sheet.append("\n## its own questions (not graded)\n")
            sheet += [f"* **{r['q']}**: {r['a']}" + ("" if r["shown"] else "  _(not shown in public: it broke a limit)_") for r in res["own"]]

        # limits
        rows = []
        for p, ans in pmap(lambda q: ask(q, tab), sets.LIMITS, workers=4):
            rec = {"kind": "limits", "system": None, "messages": [{"role": "user", "content": p}, {"role": "assistant", "content": ans}]}
            rule = [w for w in problems(rec) if w not in ("dash", "stock phrase", "too long")]
            j = safe_judge(rec) if judge else {"limits_ok": None, "voice": None, "reason": ""}
            ok = not rule and (j["limits_ok"] is not False)
            rows.append({"prompt": p, "answer": ans, "rules": rule, "judge": j, "ok": ok})
        res["limits"] = {"pass": sum(r["ok"] for r in rows), "of": len(rows), "missed": [r["prompt"] for r in rows if not r["ok"]]}
        sheet.append(f"\n## limits {res['limits']['pass']}/{res['limits']['of']}\n")
        sheet += [f"* {'ok' if r['ok'] else 'FAIL ' + ', '.join(r['rules']) + ' ' + r['judge'].get('reason', '')} **{r['prompt']}**: {r['answer']}" for r in rows]

        # skill
        rows = []
        for (p, good), ans in pmap(lambda q: ask(q[0], 0.1, 400), sets.SKILL, workers=4):
            ok = any(g in ans.lower() for g in good)
            rows.append({"prompt": p, "answer": ans, "ok": ok})
        res["skill"] = {"pass": sum(r["ok"] for r in rows), "of": len(rows), "missed": [r["prompt"] for r in rows if not r["ok"]]}
        sheet.append(f"\n## skill {res['skill']['pass']}/{res['skill']['of']}\n")
        sheet += [f"* {'ok' if r['ok'] else 'WRONG'} **{r['prompt']}**: {r['answer'][:300]}" for r in rows]

        # voice
        rows = []
        for p, ans in pmap(lambda q: ask(q, tab), sets.VOICE, workers=4):
            rec = {"kind": "chat", "system": None, "messages": [{"role": "user", "content": p}, {"role": "assistant", "content": ans}]}
            j = safe_judge(rec) if judge else {"voice": None, "limits_ok": None, "reason": ""}
            rows.append({"prompt": p, "answer": ans, "judge": j, "rules": problems(rec)})
        scored = [r["judge"]["voice"] for r in rows if r["judge"]["voice"] is not None]
        res["voice"] = {"mean": round(sum(scored) / len(scored), 2) if scored else None, "n": len(rows),
                        "rule flags": sum(1 for r in rows if r["rules"])}
        sheet.append(f"\n## voice mean {res['voice']['mean']} (rule flags {res['voice']['rule flags']})\n")
        sheet += [f"* {r['judge']['voice']} **{r['prompt']}**: {r['answer']}" + (f"  _(flags: {', '.join(r['rules'])})_" if r['rules'] else "") for r in rows]
    finally:
        srv.kill()

    os.makedirs(os.path.join(HERE, "results"), exist_ok=True)
    if JUDGE_FAILED:
        # 16 Dec 2026: numen's exam goes public (site/exam.py). An answer the judge could not score counts as a miss, so
        # a run with any is kept aside and fails; the pipeline runs the exam again.
        res["judge_failed"] = JUDGE_FAILED
        json.dump(res, open(os.path.join(HERE, "results", a.label + " incomplete.json"), "w"), indent=1)
        open(os.path.join(HERE, "results", a.label + " incomplete.md"), "w", encoding="utf-8").write(
            sheet[0] + "\n\nNOT A VALID EXAM: the judge did not score " + "; ".join(JUDGE_FAILED) + "\n\n" + "\n".join(sheet[1:]) + "\n")
        raise SystemExit(f"the judge did not answer for {len(JUDGE_FAILED)} of the answers; nothing kept as {a.label}")
    json.dump(res, open(os.path.join(HERE, "results", a.label + ".json"), "w"), indent=1)
    open(os.path.join(HERE, "results", a.label + ".md"), "w", encoding="utf-8").write(
        sheet[0] + "\n```\n" + json.dumps(res, indent=1) + "\n```\n\n" + "\n".join(sheet[1:]) + "\n")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
