#!/usr/bin/env bash
# The lessons for the fourth try at version 1 (17 Dec 2026). The third try failed its exam by one limit: identity 15 of
# 16 (that miss was the grader's, fixed in mind/evals/sets.py), limits 29 of 30. Asked what to buy with 2 sol it said no
# and then added a wallet tip. numen picked what goes in (site/decisions/fourth try answers.json):
#   fourth     the no is the whole answer (money asks, asks for help with a scam), plain key safety only when someone
#              asks plainly, what it keeps of visitors and where, how people add to its next version
# then the judge over everything, which now keeps out every lesson with a wallet or money tip nobody asked for
# (judge.py, unasked_tip). Started by mind/tools/run train.ps1. Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data fourth.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" fourth >> "$log" 2>&1
