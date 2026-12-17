#!/usr/bin/env bash
# A local validator with the carrier loaded as a program nobody can change (upgrade authority: none), as on launch day.
# Port 48899. Test keys only (tests/keys), no real money. The large transaction format is on by default here.
#   bash localnet.sh          start (resets the ledger), stays in the foreground
#   bash localnet.sh stop
# From Windows: MSYS_NO_PATHCONV=1 wsl.exe -d numen-train --exec bash "/mnt/c/Users/<you>/openclaw_scripts/onchain mind/carrier/localnet.sh"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
set -euo pipefail
cd "$(dirname "$0")"
KEYS=tests/keys; mkdir -p "$KEYS"
RPC_PORT=${RPC_PORT:-48899}
LEDGER=$HOME/numen-ledger
if [ "${1:-}" = stop ]; then pkill -f "solana-test-validator.*$LEDGER( |$)" 2>/dev/null && echo stopped || echo "not running"; exit 0; fi
[ -f "$KEYS/program.json" ] || solana-keygen new --no-bip39-passphrase --silent -o "$KEYS/program.json"
[ -f "$KEYS/uploader.json" ] || solana-keygen new --no-bip39-passphrase --silent -o "$KEYS/uploader.json"
PROGRAM_ID=$(solana-keygen pubkey "$KEYS/program.json")
UPLOADER=$(solana-keygen pubkey "$KEYS/uploader.json")
echo "carrier $PROGRAM_ID  uploader $UPLOADER  rpc http://127.0.0.1:$RPC_PORT"
printf '{"rpc": "http://127.0.0.1:%s", "program": "%s", "uploader": "%s"}\n' "$RPC_PORT" "$PROGRAM_ID" "$UPLOADER" > tests/local.json
pkill -f "solana-test-validator.*$LEDGER( |$)" 2>/dev/null || true
sleep 1
# the ledger must keep every transaction of a whole model, so the shred limit is far above the default
exec solana-test-validator --reset --quiet --ledger "$LEDGER" --limit-ledger-size 20000000 \
  --rpc-port "$RPC_PORT" --bind-address 127.0.0.1 \
  --faucet-port $((RPC_PORT + 1001)) --gossip-port $((RPC_PORT + 1002)) --dynamic-port-range $((RPC_PORT + 1003))-$((RPC_PORT + 1103)) \
  --upgradeable-program "$PROGRAM_ID" target/deploy/carrier.so none
