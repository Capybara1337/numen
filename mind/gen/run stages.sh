#!/usr/bin/env bash
# Runs data stages in order against the teacher on 127.0.0.1:8790, waiting for it first. Resumable.
# Usage: MIND_SET=pilot bash "run stages.sh" "users --limit 24" "convs --limit 60" ...   (each argument is one make.py call)
# Ends with judge.py. Everything goes to stdout; redirect to a log.
cd "$(dirname "$0")" || exit 1
for i in $(seq 1 150); do case "$(curl -s -m 2 http://127.0.0.1:8790/health)" in *ok*) break;; esac; sleep 2; done
echo "teacher ready $(date +%H:%M:%S)"
for st in "$@"; do
  echo "== $st $(date +%H:%M:%S)"
  py -3.11 make.py $st || { echo "stage failed: $st"; exit 1; }
done
echo "== judge $(date +%H:%M:%S)"
# 17 Dec 2026: "all done" only when the judge got to its end and wrote train.jsonl (a killed judge once left the
# old train.jsonl in place under an "all done" line, and training began on it)
py -3.11 judge.py || { echo "judge failed"; exit 1; }
echo "all done $(date +%H:%M:%S)"
