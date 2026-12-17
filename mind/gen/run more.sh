#!/usr/bin/env bash
# After the draft 2 data run, 16 Dec 2026: more of the hand picked Solana voices (the whole year, up to 60 batches a
# month, 1,500 more takes) and numen's canon (its 14 texts, read and talked about), then the judge over everything.
# Started by mind/tools/run train.ps1. Resumable: start it again to continue.
export PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
cd "$(dirname "$0")" || exit 1
log="$(cygpath "$USERPROFILE")/numen files/logs/data more.log"
echo "start $(date '+%F %T')" >> "$log"
# 16 Dec 2026, added before this ran: plain questions with plain answers (make.py stage_plain), so v1 keeps answering
# what the base model knows. The pilot did not: 13 of 30 on the exam's skill questions, where the base gets 29.
bash "run stages.sh" cttopics "ct --limit 1500" plainqs "plain --limit 900" canonideas canon >> "$log" 2>&1
