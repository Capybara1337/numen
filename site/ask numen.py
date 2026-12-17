"""Ask numen to decide something. The owner's word (16 Dec 2026): numen makes the decisions about its own site,
look and content. Until v1 exists the deciding voice is the teacher playing numen from the character bible (the voice
v1 learns from) on 127.0.0.1:8790; the pilot model (our own test tune, no system prompt) on 127.0.0.1:8792 answers
too, for the record. Once version 1 exists, --v1 N asks numen itself as well: version 1 on the CPU, no system prompt
(mind/gen/student.py), N answers a question, kept beside the teacher's.

  py -3.11 "site/ask numen.py" <questions.json> <answers.json> [--teacher 6] [--pilot 8] [--v1 0] [--max-tokens 500]

questions.json values are a question, or {"q": question, "n": answers, "max_tokens": length} for one that needs other sizes.

questions.json is {"key": "question", ...}. answers.json gets the questions and every answer from both voices.
"""
import json, os, sys, threading, requests
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "mind", "gen"))
import teacher
sys.path.insert(0, os.path.join(HERE, "decisions"))
import log   # every question set sent is recorded in decisions/asked.jsonl; outcomes go in decisions/log.jsonl

args = sys.argv[1:]
opt = lambda n, d: int(args[args.index(n) + 1]) if n in args else d
Q = json.load(open(args[0], encoding="utf-8")); PATH = args[1]
NT, NP, NV, MAXT = opt("--teacher", 6), opt("--pilot", 8), opt("--v1", 0), opt("--max-tokens", 500)
Q = {k: v if isinstance(v, dict) else {"q": v} for k, v in Q.items()}
log.asked(os.path.abspath(args[0]), os.path.abspath(PATH), list(Q))

sysmsg = (teacher.bible()
          .replace("{{NAME}}", "numen").replace("{{TICKER}}", "NUMEN")
          .replace("Write numen literally, exactly like that, wherever the character's name would appear, "
                   "and NUMEN literally wherever its coin's ticker appears.", ""))
out = {"questions": Q, "teacher playing numen": {}, "pilot model (ours)": {}}
lock = threading.Lock()


def save():
    with lock:
        json.dump(out, open(PATH, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def pilot(item):
    r = requests.post("http://127.0.0.1:8792/v1/chat/completions", timeout=600, json={
        "messages": [{"role": "user", "content": Q[item[0]]["q"]}], "max_tokens": 300, "temperature": 0.9, "top_p": 0.95})
    return r.json()["choices"][0]["message"]["content"].strip()


def teach(item):
    return teacher.chat([{"role": "user", "content": Q[item[0]]["q"]}], max_tokens=Q[item[0]].get("max_tokens", MAXT), temperature=1.0, system=sysmsg)[0].strip()


def run(who, fn, n, workers):
    for key in Q:
        k = Q[key].get("n", n) if fn is teach else n
        res = [r for _, r in teacher.pmap(fn, [(key, i) for i in range(k)], workers=workers) if isinstance(r, str)]
        with lock:
            out[who][key] = res
        save()
        print(who, "|", key, "|", len(res), "answers", flush=True)


def run_v1():
    """numen version 1 itself. It is asked the same words, with nothing before them."""
    import student
    if not student.ready():
        print("numen v1 | no version 1 file yet, not asked", flush=True)
        return
    with lock:
        out["numen v1 (ours)"] = {}
    with student.Student() as s:
        run("numen v1 (ours)", lambda item: s.chat([{"role": "user", "content": Q[item[0]]["q"]}], max_tokens=300), NV, 2)


ts = [threading.Thread(target=run, args=("teacher playing numen", teach, NT, 3))] if NT else []
if NV:
    ts.append(threading.Thread(target=run_v1))
if NP:
    ts.append(threading.Thread(target=run, args=("pilot model (ours)", pilot, NP, 4)))
for t in ts:
    t.start()
for t in ts:
    t.join()
save()
print("all done", flush=True)
