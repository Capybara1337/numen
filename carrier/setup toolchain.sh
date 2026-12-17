#!/usr/bin/env bash
# The Solana toolchain inside the numen-train distro: rustup (minimal) and the Agave CLI 4.2.2, the version that built
# the carrier before. Downloads only; nothing deploys or spends SOL.
# From Windows: MSYS_NO_PATHCONV=1 wsl.exe -d numen-train --exec bash "/mnt/c/Users/<you>/openclaw_scripts/onchain mind/carrier/setup toolchain.sh"
set -euo pipefail
command -v rustup >/dev/null 2>&1 || [ -x "$HOME/.cargo/bin/rustup" ] || curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --no-modify-path
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
command -v solana >/dev/null 2>&1 || sh -c "$(curl -sSfL https://release.anza.xyz/v4.2.2/install)"
solana --version
cargo --version
