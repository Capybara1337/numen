#!/usr/bin/env bash
# Trains numen v1 inside the numen-train distro on the judged data (mind/data/v1/train.jsonl), name numen.
# Run by "run train.ps1". Goes on from the newest checkpoint after a restart. Output: ~/onchain-mind/runs/v1
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; P="$(cd "$HERE/../.." && pwd)"   # the project folder
FILES="$(cd "$P/../.." && pwd)/numen files"                                             # beside openclaw_scripts
LOG="$FILES/logs/train v1 python.log"
cd ~                                  # keeps unsloth's compiled cache out of the project folder
. ~/onchain-mind/venv/bin/activate
echo "== train $(date)" >> "$LOG"
python "$P/mind/train.py" --name numen --out "$HOME/onchain-mind/runs/v1" >> "$LOG" 2>&1
test -f "$HOME/onchain-mind/runs/v1/run.json"
