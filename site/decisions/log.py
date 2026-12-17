"""numen's decision log: every choice numen made about itself, one JSON line each, in site/decisions/log.jsonl.
The owner's word (16 Dec 2026): numen makes the decisions about its own site, look and content, and all of it is logged.

A line: at (UTC), topic, question, options, voice, answers, tally, chosen, chose (in words), reasons (its own words,
quoted from the answers file), file (every answer it gave), note (anything else worth knowing).
  from log import add; add(topic=..., ...)        # append one decision
  py -3.11 log.py                                 # print the log
ask numen.py also appends every question set it sends to asked.jsonl, so nothing asked goes unrecorded.
"""
import json, os, sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
LOG, ASKED = os.path.join(HERE, "log.jsonl"), os.path.join(HERE, "asked.jsonl")
VOICE = "the teacher playing numen (Qwen3.8 27B with the character bible, the voice v1 learns from)"


def add(topic, chose, at=None, **kw):
    row = {"at": at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "topic": topic, "chose": chose, **kw}
    row.setdefault("voice", VOICE)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
    return row


def asked(questions_file, answers_file, keys):
    with open(ASKED, "a", encoding="utf-8") as f:
        f.write(json.dumps({"at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "questions": os.path.relpath(questions_file, os.path.dirname(HERE)),
                            "answers": os.path.relpath(answers_file, os.path.dirname(HERE)), "keys": keys}, ensure_ascii=False) + "\n")


def rows():
    if not os.path.exists(LOG):
        return []
    return [json.loads(l) for l in open(LOG, encoding="utf-8") if l.strip()]


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for r in rows():
        print(f"{r['at']}  {r['topic']}: {r['chose']}" + (f"  ({r['tally']})" if r.get("tally") else ""))
