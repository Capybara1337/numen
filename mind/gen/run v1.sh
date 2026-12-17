#!/usr/bin/env bash
# The full v1 data run: every make.py stage at its default size, then the judge.
# Started by mind/tools/run v1.ps1 (scheduled task "onchain mind data"). Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data v1.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" users convs identity limits loops >> "$log" 2>&1
