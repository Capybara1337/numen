#!/usr/bin/env bash
# A throwaway local Solana validator for tests (numen-train distro), RPC on 127.0.0.1:48899 (its websocket is the next
# port, 48900), faucet on 48909. Stops with: wsl.exe -d numen-train --exec pkill -f solana-test-validator
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
exec solana-test-validator --rpc-port 48899 --faucet-port 48909 --ledger "$HOME/numen-test-ledger" --reset --quiet
