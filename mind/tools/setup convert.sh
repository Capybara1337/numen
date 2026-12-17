#!/usr/bin/env bash
# The llama.cpp HF to GGUF converter at the same release as the Windows binaries.
set -eu
export PATH="$HOME/.local/bin:$PATH"
REL=b13338
. "$HOME/onchain-mind/venv/bin/activate"
mkdir -p "$HOME/onchain-mind/convert"
cd "$HOME/onchain-mind/convert"
if [ ! -d llama.cpp ]; then
  git clone -q --depth 1 --branch "$REL" https://github.com/ggml-org/llama.cpp.git
fi
uv pip install -q -e llama.cpp/gguf-py
python llama.cpp/convert_hf_to_gguf.py --help | head -3
