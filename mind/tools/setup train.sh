#!/usr/bin/env bash
# Training environment inside WSL (the numen-train distro on C:, see "setup distro.ps1"): uv, a venv with Unsloth
# (brings torch with CUDA), and the student weights.
set -eu
export PATH="$HOME/.local/bin:$PATH"
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh -s -- -q
VENV="$HOME/onchain-mind/venv"
mkdir -p "$HOME/onchain-mind"
[ -d "$VENV" ] || uv venv -q --python 3.11 "$VENV"
. "$VENV/bin/activate"
uv pip install -q unsloth
python -c "import torch; print('torch', torch.__version__, 'cuda', torch.cuda.is_available(), torch.cuda.get_device_name(0))"
python -c "import unsloth, transformers, trl; print('unsloth', unsloth.__version__, 'transformers', transformers.__version__, 'trl', trl.__version__)"
hf download Qwen/Qwen3.5-2B --local-dir "$HOME/onchain-mind/student/Qwen3.5-2B" >/dev/null && echo "student ready"
