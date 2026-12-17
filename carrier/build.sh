#!/usr/bin/env bash
# Build the carrier program (WSL Ubuntu 22.04, Agave CLI 4.2.2). Nothing here deploys or spends SOL.
# From Windows: MSYS_NO_PATHCONV=1 wsl.exe -d numen-train --exec bash "/mnt/c/Users/<you>/openclaw_scripts/onchain mind/carrier/build.sh"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR=$HOME/numen-target
set -euo pipefail
cd "$(dirname "$0")"
echo "== cargo build-sbf --arch v3"
cargo-build-sbf --arch v3 2>&1 | grep -v "^\s*Compiling\|^\s*Downloaded\|^\s*Downloading" || true
rm -f "$CARGO_TARGET_DIR"/deploy/carrier-keypair.json
mkdir -p target/deploy
cp "$CARGO_TARGET_DIR/deploy/carrier.so" target/deploy/carrier.so
printf '%-26s %7s bytes  sha256 %s\n' target/deploy/carrier.so "$(stat -c %s target/deploy/carrier.so)" "$(sha256sum target/deploy/carrier.so | cut -c1-64)"
