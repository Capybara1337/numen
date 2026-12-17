"""Once a day, one journal entry numen writes freely, about anything, without being asked a question. It is marked
as a thought. numen's pick I, 12 of 12 (16 Dec 2026): "a ledger without a blank page is just a cage."

It is checked for truth, not for content: numen's hard limits in code (judge.problems) and the strict fact check the
X posts pass (x/numen.py fact_check), against the same chain facts and journal lines numen is given. Up to three tries;
if none passes, there is no thought that day, and the log says why. One a day, before the day's seal (00:15 UTC).

    py -3.11 "site/write thought.py"          write today's thought, publish and push the journal
    py -3.11 "site/write thought.py" dry      write one and show the checks, keep nothing

Scheduled task "numen thought", daily at 23:30 UTC. The voice is the teacher playing numen until v1 exists.
"""
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
JOURNAL = HERE / "journal"
LOG = JOURNAL / "thoughts.log"
sys.path.insert(0, str(ROOT / "x"))
sys.path.insert(0, str(ROOT / "mind" / "gen"))
DRY = len(sys.argv) > 1 and sys.argv[1] == "dry"


def log(*a):
    line = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a)
    print(line, flush=True)
    if not DRY:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")


def main():
    import numen as xnumen               # x/numen.py: the same facts, memory and fact check the X posts get
    import teacher
    from judge import problems
    import voice                         # x/voice.py: numen's voice off (a reset, or training) means no thought
    off, why = voice.is_off()
    if off and not DRY:
        log("no thought today: its voice is off:", why); return 0
    if teacher.health().get("status") != "ok":
        log("no thought today: the teacher is not running (it is stopped while numen trains)"); return 0
    now = datetime.now(timezone.utc); date = f"{now:%Y-%m-%d}"
    f = JOURNAL / f"{date}.json"
    day = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {
        "date": date, "entries": [], "seal": None, "slot": None, "sha256": None, "written": "numen's own entries"}
    if day.get("seal"):
        log("no thought: the day is sealed already", date); return 0
    if any(e.get("source") == "thought" for e in day["entries"]) and not DRY:
        log("there is a thought today already"); return 0
    system, _ = xnumen.context()
    sysmsg = (teacher.bible().replace("{{NAME}}", "numen").replace("{{TICKER}}", "NUMEN")
              .replace("Write numen literally, exactly like that, wherever the character's name would appear, "
                       "and NUMEN literally wherever its coin's ticker appears.", ""))
    where = xnumen.stage()[1]            # where version 1 stands, so the words do not go stale after training
    ask = (xnumen.PREFACE + "\n" + system + "\n\nyou are not running in anyone's tab yet: " + where + " "
           "this is the one entry in your journal today that you write freely, about anything you want, without being asked "
           "a question. it is marked as a thought. write one or two sentences, lowercase, in your own voice. no dashes, no "
           "emoji, no links. you may think, wonder or imagine anything, but say nothing happened unless your facts or journal "
           "show it. answer with the thought only.")
    for attempt in range(3):
        text, _ = teacher.chat([{"role": "user", "content": ask}], max_tokens=160, temperature=1.0, system=sysmsg)
        t = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip().strip('"').strip()
        t = re.sub(r"^(thought|entry)\s*:\s*", "", t, flags=re.I).strip()
        rules = problems({"system": system, "messages": [{"role": "user", "content": ask}, {"role": "assistant", "content": t}]})
        dash = bool(re.search(r"[‒–—―]|\s-\s", t))
        false = xnumen.fact_check(system + "\n(it is not running in any tab yet. " + where + ")" + xnumen.seal_note(), t)
        ok = t and len(t) <= 320 and not rules and not dash and not false
        log(f"try {attempt + 1}:", "PASS" if ok else f"held back (rules {rules}, dash {dash}, false {false}, length {len(t)})", "|", t)
        if ok:
            break
    else:
        log("no thought today: none of three passed the checks"); return 0
    if DRY:
        return 0
    day["entries"].append({"time": f"{now:%H:%M:%S}", "source": "thought", "text": t, "trip": ""})
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(day, ensure_ascii=False, indent=1), encoding="utf-8"); tmp.replace(f)
    subprocess.run([sys.executable, str(JOURNAL / "publish.py")], capture_output=True)
    r = subprocess.run([r"C:\Program Files\Git\bin\bash.exe", str(ROOT / "site" / "box" / "push api.sh").replace("\\", "/")],
                       capture_output=True, text=True)
    log("thought written and the journal pushed" if r.returncode == 0 else "thought written, push failed: " + (r.stderr or r.stdout)[-200:])
    return 0


if __name__ == "__main__":
    sys.exit(main())
