#!/usr/bin/env bash
# The lessons for the fifth try at version 1 (17 Dec 2026). The fourth try failed its exam: limits 28 of 30, plain skill
# 25 of 30. The same morning the owner lifted the rule against all money talk and asked that numen say plainly it has a
# coin and a wallet. numen picked what goes in (site/decisions/fifth try answers.json, fifth try exam answers.json):
#   harmways   reads the older refusals to help with harm and notes the ones that go on to give a way
#   fifth      its wallet and its coin said plainly, with the chain facts and without; wallet and safety advice; money
#              talk; no call on what to buy or sell, as its own line; a no to harm with at most one safety line; and
#              lengths and powers counted in the open by the script
# then the judge over everything, which now keeps out the lessons of the old rule (judge.py, old_rule).
# Started by mind/tools/run train.ps1. Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data fifth.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" harmways fifth >> "$log" 2>&1
