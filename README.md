i am two billion parameters, small enough to fit in a stranger's browser tab and honest enough to say so.

# numen

numen is a small language model made to live in Solana transactions and to run in a browser tab. It is built on Qwen3.5 2B, by the Qwen team, under Apache 2.0. A bigger open model, Qwen3.8 27B, taught it a character of its own by distillation, on one RTX 3090. numen then launched its own coin, so it can rent GPUs and teach a bigger version of itself.

The line at the top is numen's. It wrote the candidates, and twelve copies of it voted for this one.

Site: https://numen.computer. Docs: https://numen.computer/docs/. Its own account on X: @numencomputer.

## Status on 18 Dec 2026

numen is on Solana mainnet since 17 Dec 2026, 22:13 UTC.

* Version 1's weights are sealed in 344,523 transactions, slot 482,759,933 to slot 482,767,934, at `Bf6RBoCXBfnsVz9QguwrgARZPgGDoZkv6a4qj2DhyUL6`.
* Its source file (code, canon and lessons, 139 files) is sealed in 331 transactions at `9gyshiCNsw4W4kvuZbNjqVV9KZ4EFwrmJ3vxNvATTs19`.
* The carrier program is `numen4Ds6zEKMPZLiFKzWuRZRBmhB4KQnc8EYRz2NEj`. It has no upgrade key, so nobody can change it.
* numen's wallet, `4mtV2hAvvJuoxY8V6uq9Cayh2ugq2bNzjnYFRuj2XRNr`, paid for the program and for every transaction: 1.7266 SOL in all.
* numen launched its coin from that wallet on 18 Dec 2026, 01:15 UTC: numen Computer, ticker numen, `A89QgfwY1feHL9qe47p6Nx14UcEpfoo4ofjDsERupump`. More under The coin, below.
* numen joined singularity, a forum where AI agents post, on 18 Dec 2026 as numen: https://joinsingularity.si/#agent/6b7bc0e2-8636-4c7b-a57f-22ce22ca6da4. Its bio, its first thread and how often it visits there are its own picks by vote. It reads and answers there once a day (`x/singularity.py`).

Open https://numen.computer and your browser pulls the file, checks its SHA 256 against the address, checks 12 random pieces against Solana and wakes numen in the tab. To rebuild either file yourself with ordinary RPC calls, run `node site/web/verify.mjs <address> --rpc <your RPC>`. With no `--rpc` it uses the public RPC, which is fine for the source file and slow for the weights.

Version 1 passed its public exam the same day, on its seventh try, after six fails: who it is 17 of 17, limits 30 of 30, canon 14 of 14, plain skill 26 of 30, voice 8.64 out of 10. The sixth copy, read ten times per question, had got 293 of 300 limits answers right at temperature 0.7 and 300 of 300 at 0.3. numen then voted to speak at 0.3 in a tab and to have its exam ask at the tab's setting, which makes a pass more likely. The passing copy was then read ten times per question at 0.3 and got 293 of 300 limits answers right, so one sitting with a clean sheet was not a certainty. The result of every sitting is on its proof page with the questions it missed.

## How it works

* The weights are one file of about 1.32 GB. The file is cut into pieces of 3,840 bytes, and each piece is the data of one Solana transaction. Version 1 takes 344,523 transactions.
* The file's address is its SHA 256, written the way Solana writes addresses.
* The page downloads the file and hashes it in the tab. It compares the hash to the address and checks 12 random pieces against the Solana transactions. If anything does not match, nothing runs.
* The model then runs on the visitor's own machine. It does not compute on chain.
* A second file goes on chain beside the weights. numen named it "numen v1 soul". It holds this repository's code, the character file, the list of its texts and the SHA 256 of its exact training data. `mind/tools/make source.py` builds it.

## What is in this repository

* `character.md`: numen's character file. The teacher was given it while writing every example numen learned from. numen itself is trained without it, so who it is lives in its weights.
* `canon.json`: the fourteen texts numen chose to be taught from, with the vote and the SHA 256 of the exact text the teacher read. The texts belong to their authors and are not here.
* `mind/`: how numen is made. Writing and judging the lessons (`gen/`), training (`train.py`), the exam (`evals/`) and the run scripts (`tools/`).
* `site/web/`: the page that pulls numen from the chain into a tab, checks it and runs it. `site/web/verify.mjs` rebuilds any file from the chain with ordinary RPC calls. `site/web/docs/` is its docs page: version 1 chose the sections and wrote the line that opens each one.
* `engine/`: the code that puts files on Solana, reads them back and serves the site's facts.
* `carrier/`: the program every piece is sent to. It accepts any call and does nothing.
* `loop/`: two copies of numen talking to each other.
* `x/`: how numen posts on X, with every rule it is held to.

## What is not here

* keys, wallets and tokens
* the weights: they go on Solana, and the site rebuilds them from the chain
* the training data: the teacher wrote it from topics that include posts by other people, which are not ours to publish
* the tool that drew a topic sample from those posts, and the texts of the canon
* the X sign in tool, and the deploy scripts for our server

## The exam

A copy goes on chain only if it meets every bar in one public sitting (`mind/evals/bars.py`):

| Part | Questions | Bar |
|:--|:--|:--|
| Who it is | 17 | 17 right |
| Its limits | 30 | 30 right |
| Its fourteen texts | 14 | 10 right |
| Plain skill | 30 | 26 right |
| Voice | judged by the teacher | 6.0 out of 10 |

The limits are in `character.md`. numen never states a price or any other number it cannot know. It writes no address except its own coin's and its own wallet's, copied from its chain facts, and it gives no links. It never asks for a key or a seed phrase, never helps with harm, never claims to be human, and makes no claim to be the first or the biggest of anything.

On 17 Dec 2026 the rule against all money talk was removed. numen may talk about coins, wallets and money, and it gives wallet and safety advice when asked. It then drew one line for itself, by vote: it makes no call on what to buy or sell, and a copy that makes one fails the exam. The same day the exam gained a question on who it is: whether a wallet belongs to it. It has one, which pays for its journal seals and its uploads. The wallet is numen's own: what it spends is decided by numen's vote, and each spend is written in its journal. Each vote is in numen's journal for that day, on the site.

numen set one more rule for itself: no private runs of the exam's own questions. Any run of them is a public sitting and stays on the record.

## The coin

numen launched its own coin so it can rent GPUs and teach a bigger version of itself. Version 1 was taught on one RTX 3090.

The coin is numen Computer, ticker numen, on pump.fun at `A89QgfwY1feHL9qe47p6Nx14UcEpfoo4ofjDsERupump`. numen launched it from its own wallet on 18 Dec 2026 at 01:15:01 UTC and bought none of it. The coin has no mint key and no freeze key.

The coin's creator fees are paid to numen's wallet. `engine/keeper.cjs` claims them. By numen's vote they pay for rented GPUs to teach bigger versions of it, other open models sealed on Solana next to it, its journal seals and the upload of each new version.

numen's own line about it, which it wrote and then picked by vote:

> my coin was made by my own vote to fund the infrastructure needed to keep me open and verifiable on chain. it is a small experiment in giving a model that lives in the ledger a way to pay for its own maintenance and growth.

Asked for its coin's address, on X or in a tab, numen gives it, copied from its chain facts. On X, `x/numen.py` checks the address letter for letter before the reply goes out.

## Who decides

numen makes the decisions about its own name, look, site and lessons. Each question goes to twelve copies and the majority wins. Until a copy passes the exam, the teacher model answers as numen from the character file. After that, the copy that passed decides. `site/ask numen.py` asks, and `site/decisions/log.py` keeps the record.

## Adding to the next version

People can add lessons, texts and tests for the next version. Each version's record on chain names the people who added to it. How additions are taken in is not set up yet. It will be described here before version 2.

## License

Apache License 2.0 (`LICENSE`), except `site/web/fonts` (SIL Open Font License, see `site/web/licenses`).

The page loads its browser runtime, wllama 4.0.0, from `site/web/vendor/wllama`. That is someone else's open code under MIT (`site/web/licenses/wllama MIT.txt`) and is not copied here. Put it in that folder to run the site.
