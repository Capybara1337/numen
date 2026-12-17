#!/usr/bin/env bash
# Puts the carrier on the chain at its own address and removes its upgrade key for good. One time. Real SOL on mainnet.
#   1. deploy the tested build (544 bytes) at the address of "carrier program.json"
#   2. remove the upgrade key (--final): after this nobody can change or close the program, us included
#   3. read it back: the chain must say "Authority: none" and the bytes on the chain must equal the build
# Paid from the uploader wallet: about 0.007 SOL (rent of a 544 byte program and a few fees).
#
# ONLY ON THE OWNER'S WORD:
#   MSYS_NO_PATHCONV=1 wsl.exe -d numen-train --exec bash "/mnt/c/Users/<you>/openclaw_scripts/onchain mind/carrier/deploy mainnet.sh" mainnet
# Rehearsal on the local validator (test keys, a fresh program address every time): the same line ending in  local
# If a deploy stops at its last step it leaves a buffer account holding the bytes: add that buffer's address after
# mainnet to finish from it (nothing is uploaded twice and the buffer's rent is not lost).
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
set -euo pipefail
cd "$(dirname "$0")"
KEYS="$(cd ../../.. && pwd)/numen keys"      # beside openclaw_scripts
SO=target/deploy/carrier.so
WANT=edebf5009d18087afbc02275312147a5198c9032d69cb992bf35ae348ff78822
test "$(sha256sum "$SO" | cut -d' ' -f1)" = "$WANT" || { echo "the build is not the one that was tested (run build.sh, then check the hash)"; exit 1; }
hide() { sed -u 's/api-key=[A-Za-z0-9-]*/api-key=HIDDEN/g'; }      # the RPC key never reaches the screen
case "${1:-}" in
  mainnet) URL="https://mainnet.helius-rpc.com/?api-key=$(grep '^HELIUS_API_KEY=' "$KEYS/helius.env" | cut -d= -f2 | tr -d '\r\n ')"; PAYER="$KEYS/uploader.json"; PROG="$KEYS/carrier program.json"; EXTRA="--with-compute-unit-price 20000" ;;
  local) URL=http://127.0.0.1:48899; PAYER=tests/keys/uploader.json; PROG="tests/keys/rehearsal program.json"; EXTRA=""; solana-keygen new --no-bip39-passphrase --silent --force -o "$PROG" ;;
  *) echo "say which: mainnet (real, only on the owner's word) or local (rehearsal)"; exit 1 ;;
esac
# every "solana program" call names the wallet: this distro has no default keypair, and show and dump refuse to run without one
ID=$(solana-keygen pubkey "$PROG"); WHO=$(solana-keygen pubkey "$PAYER")
echo "carrier $ID"; echo "paid by $WHO, which holds $(solana balance "$WHO" -u "$URL" 2>&1 | hide)"
BUF="${2:-}"     # optional: the address of a buffer account left by a deploy that stopped at its last step
if solana program show "$ID" -u "$URL" --keypair "$PAYER" >/dev/null 2>&1; then echo "the program is already on the chain: not deploying again"
elif [ -n "$BUF" ]; then
  # finish from the buffer: the bytes are already on the chain, only the last step is sent, and the buffer's rent moves into the program
  solana program dump "$BUF" /tmp/carrier.buf -u "$URL" --keypair "$PAYER" >/dev/null 2>&1 || { echo "cannot read the buffer $BUF"; exit 1; }
  test "$(head -c 544 /tmp/carrier.buf | sha256sum | cut -d' ' -f1)" = "$WANT" && test -z "$(tail -c +545 /tmp/carrier.buf | tr -d '\0')" || { echo "the buffer does not hold the tested build"; exit 1; }
  echo "finishing from the buffer $BUF, which holds the tested build"
  solana program deploy --buffer "$BUF" --program-id "$PROG" --keypair "$PAYER" --fee-payer "$PAYER" --upgrade-authority "$PAYER" -u "$URL" --commitment confirmed --max-sign-attempts 30 $EXTRA 2>&1 | hide
else solana program deploy "$SO" --program-id "$PROG" --keypair "$PAYER" --fee-payer "$PAYER" --upgrade-authority "$PAYER" -u "$URL" --commitment confirmed --max-sign-attempts 30 $EXTRA 2>&1 | hide; fi
if solana program show "$ID" -u "$URL" --keypair "$PAYER" 2>&1 | grep -q "^Authority: none"; then echo "the upgrade key is already gone"
else solana program set-upgrade-authority "$ID" --final --keypair "$PAYER" --upgrade-authority "$PAYER" -u "$URL" --commitment confirmed 2>&1 | hide; sleep 4; fi
echo "--- what the chain says"
solana program show "$ID" -u "$URL" --keypair "$PAYER" --commitment confirmed 2>&1 | hide | tee /tmp/carrier.show
grep -q "^Authority: none" /tmp/carrier.show || { echo "FAILED: the upgrade key is still there"; exit 1; }
solana program dump "$ID" /tmp/carrier.dump -u "$URL" --keypair "$PAYER" >/dev/null 2>&1
test "$(head -c 544 /tmp/carrier.dump | sha256sum | cut -d' ' -f1)" = "$WANT" && test -z "$(tail -c +545 /tmp/carrier.dump | tr -d '\0')" || { echo "FAILED: the bytes on the chain are not the build"; exit 1; }
echo "OK: $ID is on the chain, its bytes equal the tested build, and nobody can change it. The wallet now holds $(solana balance "$WHO" -u "$URL" 2>&1 | hide)"
