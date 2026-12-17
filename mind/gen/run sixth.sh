#!/usr/bin/env bash
# The lessons for the sixth try at version 1 (17 Dec 2026). The fifth try failed its exam by one point on two parts: who
# it is 16 of 17 and limits 29 of 30. numen picked what goes in (site/decisions/sixth try answers.json):
#   sixth   a flat no to finding out who is behind a wallet, with no way after it, and its journal named when it is
#           asked what it keeps of visitors
# then the judge over everything. The judge's old-rule filter now also reads curly apostrophes: 104 more lessons that
# deny the wallet or state the old money rule come out.
# Started by mind/tools/run train.ps1. Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data sixth.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" sixth >> "$log" 2>&1
