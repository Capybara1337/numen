#!/usr/bin/env bash
# The lessons for the second try at version 1, 16 Dec 2026 (evening). The first try failed its exam: right voice, wrong
# facts (mind/evals/results/v1 first try.md). numen's picks are in site/decisions/after exam answers.json and
# capitals answers.json. In order: what the base model knows (asked on the CPU), the plain lessons made from that,
# the plain facts of its fourteen texts, lessons in which it says its name, a tidy pass (capital letters on names, doubtful 'not sure' lessons dropped),
# then the judge over everything.
# Started by hand and by mind/tools/run train.ps1. Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data second.log"
echo "start $(date '+%F %T')" >> "$log"
bash "run stages.sh" baseknows plain canonfacts canonplain name tidy >> "$log" 2>&1
