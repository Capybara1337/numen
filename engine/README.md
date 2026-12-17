# numen engine

Puts open model files inside Solana transactions, paid from one wallet that the coin's creator fees flow into, and serves what the site shows. Steps for launch day are in `../docs/launch day.md`.

## How a model is stored

* A model is one file. **Its address is the SHA 256 of the file, written as a Solana address.**
* The file is cut into pieces of 3,840 bytes. Each piece is the call data of one call to the **carrier** (a program that accepts any call and does nothing), in one version 1 transaction (up to 4,096 bytes) signed by the uploader wallet.
* Every piece names the model's address as its account, so `getSignaturesForAddress(model)` lists all of it.
* Call data: `"mn"`, version 1, kind, index (4 bytes), then the bytes. Kind 0 PIECE, 1 OPEN (JSON about the file), 2 SEAL (written only after the whole model was read back from the chain and its hash was the address). OPEN and SEAL also name the shelf address.
* A reader keeps only successful records paid by the uploader wallet that call the carrier and name the model, puts them in order, and checks the hash. Nothing else is trusted.

## The parts

* `lib/format.mjs`: the format, base58, the version 1 transaction parser. No dependencies; the site uses the same file.
* `lib/tx.mjs`: builds and signs a record (`@solana/kit`). Version 1 traps handled: the compute limit and the loaded account size must be set, the priority fee is plain lamports.
* `lib/rpc.mjs`: plain JSON RPC with a rate limit and back off.
* `lib/reader.mjs`: rebuilds a model from the chain with ordinary RPC calls.
* `lib/uploader.mjs`: one model: OPEN, every piece (sent again until it lands, paused as "waiting for fees" when the wallet is short), wait until final, read the whole model back, compare the hash, SEAL. State on disk (`status.bin`, `sigs.bin`, `journal.log`, `progress.json`), so a stop and a start lose nothing and send nothing twice.
* `upload.mjs` (pm2 `numen-uploader`): walks the queue in `shelf.json`, fetches each file from its public source, checks size and hash, uploads it. Does nothing until the settings say `upload.enabled`.
* `keeper.cjs` (pm2 `numen-keeper`): waits for the coin, reads the fee split, claims the creator fees into the uploader wallet when at least 0.005 SOL is due. `KEEPER_DRY=1 KEEPER_ONCE=1` reads and simulates only.
* `mind.mjs`: numen's part of the API. `/api/state` in the shape numen's site reads, `/api/journal` (its daily summary, public), `/api/memory?q=` (journal lines that fit what the visitor wrote: days asked for, words in any form, rare words first, oldest first in the training form; `node tests/memory.mjs`), `POST /api/log` (each exchange from a tab, kept privately in `STATE/chats/`, visitors as a salted hash, seed phrases and keys removed, 40 per visitor per ten minutes), `/api/loop` and `POST /api/loop/push` (the loop runner, Bearer token in `ETC/loop.token`). Nothing in it writes to the chain. Test: `node tests/mind.mjs`.
* `api.mjs` (pm2 `numen-api`, 127.0.0.1:8660): `/api/state`, `/api/wall/<model>`, `/api/piece/<model>/<i>`, `/api/ledger`, and `/rpc`, a relay that passes only reads about our own addresses, so no page ever holds the RPC key.
* `shelf.json`: the queue. `addresses.json`: the public mainnet addresses.
* `tpu/` (Rust) builds `bin/mn-tpu`, the direct sender: it reads signed transactions from stdin, one base64 line each, and hands them to the current and next leaders over QUIC with `solana-tpu-client-next` 4.2.2. The leaders come from the public RPC (slot once a second, schedule and node addresses now and then). Build in WSL: `CARGO_TARGET_DIR=$HOME/mn-tpu-target cargo build --release` in `tpu/`, then copy `$HOME/mn-tpu-target/release/mn-tpu` to `bin/mn-tpu` and strip it. The uploader starts it when `upload.tpu.enabled` is set; `deploy engine.sh` carries `bin/`.
* `tools/site files.mjs`: writes `site/web/js/format.mjs`, `reader.mjs`, `rpc.mjs` and `site/web/verify.mjs` from this code. Run it after any change to `addresses.json`.

Where things live on the box: settings and keys `/etc/numen/` (`config.json`, `helius.env`, `uploader.json`), state `/var/lib/numen/` (`models/<address>/`, `cache/<address>.gguf`, `files/`, `ledger.jsonl`, `keeper.json`, `uploader.json`). `NUMEN_ETC`, `NUMEN_STATE`, `NUMEN_RPC`, `NUMEN_WALLET`, `NUMEN_SHELF` move them for a test.

## Local test (no real money)

1. Build the carrier: `MSYS_NO_PATHCONV=1 wsl.exe -d numen-train --exec bash "/mnt/c/Users/<you>/openclaw_scripts/onchain mind/carrier/build.sh"` (544 bytes, SHA 256 `edebf500...8822`).
2. Start the local chain (port 48899, stays in the foreground): the same line with `carrier/localnet.sh`. Stop it with `localnet.sh stop`. Its ledger (`~/numen-ledger` inside WSL) grows by about 2.7 GB for the 105 MB model; delete it after.
3. `node tests/smoke.mjs`: one OPEN and three pieces, read back.
4. `node tests/full.mjs`: the real first model (put the file in `models/`), wallet topped up in steps. `KILL_AT=0.4 node tests/full.mjs`, then `RESUME=1 node tests/full.mjs`, proves the restart. `node tests/rehearse.mjs <shelf.json> <folder with the files>` is the launch rehearsal: it runs `upload.mjs` itself with a real shelf, the soul first and then the weights, and `KILL_AT=0.4` stops it dead once and starts it again.
5. The whole site against it: `NUMEN_ETC=local/etc NUMEN_STATE=local/state NUMEN_RPC=http://127.0.0.1:48899 NUMEN_SITE_DIR=../site/web node api.mjs`, open http://127.0.0.1:8660. `py -3.11 ../site/tests/wake.py http://127.0.0.1:8660` opens the page in a headless browser, clicks "wake numen", waits for the hash and the 12 piece checks, then talks to numen and runs `/whoami`, `/verify` and `/soul`.
6. Carrier deploy rehearsal: `carrier/deploy mainnet.sh local` (test keys, a fresh program address).

## Measured (from 14 Dec 2026)

* Full piece: 3,840 bytes of model in a 4,071 byte transaction. Fee 5,000 lamports whatever the size. The carrier uses 2 compute units. 1.30 SOL for a gigabyte at no priority fee.
* Real model on the local chain: 27,463 pieces, 0.1373 SOL, read back as 27,464 transactions in 133 s, hash equal, sealed. After a hard stop with 557 transactions in the air, all 557 were found landed and none was sent twice.
* In a headless browser: hash matched, 12 of 12 pieces matched the chain, the model answered at 17 tokens a second on several threads.
* The RPC key: 120 reads a second answered. Sends: a burst of about 30 passes at any speed, after that the key takes 5 a second and refuses the rest (a 2 second test does not show this, test for 20). The public mainnet RPC takes 2 sends a second of our 4 kB transactions. The box sends through both: 5 and 1.8 a second.
* Mainnet, 14 Dec 2026, no priority fee: every accepted send landed, most within 2 seconds, and the fee is 5,000 lamports a piece as on the local chain.
* `tests/limited.mjs`: the uploader against a fake RPC that refuses sends past its limit and loses some. It has to end sealed, hash equal, nothing on the chain twice.
* Mainnet facts: version 1 transactions are live (4,096 bytes); some pump.fun fee transactions are already version 1, so anything reading them must ask with `maxSupportedTransactionVersion: 1`.
* 15 Dec 2026, the direct sender on mainnet: 200 pieces a second through mn-tpu, every send landed or was sent again, none lost; the uploader at about 45 percent of one core, mn-tpu at 18 percent.
* 15 Dec 2026, bulk read back (`readModel(..., { bulk: true })`, Helius getTransactionsForAddress): the sealed first model rebuilt from mainnet in 10.4 s, hash equal; the 360M model's read back took 25 s. One call returns 1,000 full transactions (about 6 MB) in about 0.3 s.
* `tests/limited.mjs` and `DROP=1 node tests/limited.mjs` (source deleted before the read back, no copy kept) both PASS on 15 Dec after the record files became write only per piece.
* A local test validator writes "no upgrade key" as the all zero address; a real `--final` on mainnet writes none. The API treats both as nobody.
* 16 Dec 2026, a file the size of numen's on the local chain (1,322,968,224 bytes): 344,523 pieces. Stopped dead at 138,002 landed with 577 in the air, then started again: all 577 were found landed, nothing was sent twice, the read back of 344,524 transactions took 455 s, the hash was equal and it was sealed. Fees counted: 1.722625 SOL. Pulled from the local chain into a headless browser tab, the file matched its hash and 12 of 12 pieces, and answered.
