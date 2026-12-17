#!/usr/bin/env bash
# The bible draft 2 stages (15 Dec 2026), after the v1 run: new topics (users, convs pick up only what is new),
# the journal, its own coin, crypto twitter topics (400 batches of 40 cleaned posts) and numen's takes, then the judge.
# Started by mind/tools/run extra.ps1 (scheduled task "numen data extra"). Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data extra.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" users convs memory coin "cttopics --limit 400" ct >> "$log" 2>&1
