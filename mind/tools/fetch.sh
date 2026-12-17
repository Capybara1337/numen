#!/usr/bin/env bash
# Fetches llama.cpp (Windows, CUDA 12.4) and the two teacher candidates into ~/numen files/ (moved off D: on 15 Dec 2026).
# Resumable: run again and curl carries on where it stopped.
set -u
BASE="$(cygpath "$USERPROFILE")/numen files"
REL=b13338
cd "$BASE/llama.cpp" || exit 1
for z in "llama-$REL-bin-win-cuda-12.4-x64.zip" "cudart-llama-bin-win-cuda-12.4-x64.zip"; do
  [ -f "$z" ] || curl -sSL -o "$z" "https://github.com/ggml-org/llama.cpp/releases/download/$REL/$z"
  unzip -oq "$z" -d bin
done
echo "llama.cpp $REL ready"
cd "$BASE/models" || exit 1
get() { curl -sSL -C - -o "$2" "https://huggingface.co/$1/resolve/main/$2" && echo "done $2 $(stat -c %s "$2")"; }
get unsloth/Qwen3.8-27B-GGUF Qwen3.8-27B-UD-Q4_K_M.gguf &
get unsloth/Qwen3.6-35B-A3B-GGUF Qwen3.6-35B-A3B-UD-IQ4_XS.gguf &
wait
echo "all done"
