#!/usr/bin/env bash
# Turns the merged v1 model into one bf16 GGUF in ~\numen files\work, with our chat template inside.
# Run by "run train.ps1"; llama-quantize.exe on Windows makes the Q4_K_M from it.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; P="$(cd "$HERE/../.." && pwd)"   # the project folder
FILES="$(cd "$P/../.." && pwd)/numen files"                                             # beside openclaw_scripts
LOG="$FILES/logs/train v1 python.log"
OUT="$FILES/work/numen-v1-bf16.gguf"
. ~/onchain-mind/venv/bin/activate
echo "== gguf $(date)" >> "$LOG"
python ~/onchain-mind/convert/llama.cpp/convert_hf_to_gguf.py "$HOME/onchain-mind/runs/v1" --outfile "$OUT.part" --outtype bf16 >> "$LOG" 2>&1
mv "$OUT.part" "$OUT"
cp "$HOME/onchain-mind/runs/v1/run.json" "$FILES/work/numen-v1 run.json"   # the training data hash, for numen v1 soul
