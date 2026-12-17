#!/usr/bin/env bash
# A small end to end check of the training path inside numen-train: Qwen3.5 0.8B on 16 pilot examples (one step),
# merge, then the bf16 GGUF. Writes only ~/onchain-mind/runs/smoke and ~\numen files\work\smoke-bf16.gguf. Not v1.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; P="$(cd "$HERE/../.." && pwd)"   # the project folder
FILES="$(cd "$P/../.." && pwd)/numen files"                                             # beside openclaw_scripts
. ~/onchain-mind/venv/bin/activate
cd ~
rm -rf ~/onchain-mind/runs/smoke ~/onchain-mind/runs/smoke-ckpt
python "$P/mind/train.py" --name numen --student ~/onchain-mind/student/Qwen3.5-0.8B --data "$P/mind/data/pilot/train.jsonl" \
  --out ~/onchain-mind/runs/smoke --limit 16 --epochs 1 --max-len 512
python ~/onchain-mind/convert/llama.cpp/convert_hf_to_gguf.py ~/onchain-mind/runs/smoke \
  --outfile "$FILES/work/smoke-bf16.gguf" --outtype bf16
echo "SMOKE TRAIN DONE"
