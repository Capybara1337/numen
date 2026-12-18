"""Builds the file that goes on chain beside numen's weights: its code, its character file and its canon list, plus
whatever else numen chose to seal with it (site/decisions/log.jsonl, topic "the file beside the weights").
The owner's word, 16 Dec 2026: "yes put it on chain at launch".

    py -3.11 "mind/tools/make source.py" --weights <numen v1 Q4_K_M .gguf> [--version 1] [--extras A,B,C,E] [--out DIR]
    py -3.11 "mind/tools/make source.py" --draft      a rehearsal copy without the weights' hash (never for the chain)

Output in DIR (default ~/numen files/release): "numen v<N> soul.tar" and "numen v<N> soul.json" (its sha256, its
address on chain, size, pieces, the cost, and the shelf entry to add at launch). numen named the file itself:
"numen v1 soul", 5 of 12 ("the weights are just the brain, but this file is the part that makes it me").
numen wanted nothing else in it (F, 7 of 12), so the extras stay off unless it asks again.

The tar is the same bytes for the same inputs: paths sorted under numen-v<N>/, every date set to the weights' build
time, owner and group 0 with no user names, plain ustar headers. The build stops, and writes nothing, if any path or
line holds a home path or a user name, a key or a secret, crypto twitter posts, the box's address or the name of
another project. The canon's texts belong to their authors: only the list goes in, with the sha256 of the exact text
the teacher read.

extras (numen's picks):  A the decision log   B the exam results   C its picture and banner as code   E its journal
                         D the browser runtime (wllama, someone else's open code under MIT)
"""
import argparse, hashlib, io, json, os, re, subprocess, sys, tarfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]          # the project folder
PIECE, FEE = 3840, 5000                              # bytes a piece, lamports a transaction

CODE = [
    "mind/train.py", "mind/gen/make.py", "mind/gen/judge.py", "mind/gen/teacher.py", "mind/gen/student.py", "mind/gen/seeds.py", "mind/gen/canon_pull.py",
    "mind/gen/sheet.py", "mind/gen/run stages.sh", "mind/gen/run v1.sh", "mind/gen/run extra.sh", "mind/gen/run more.sh", "mind/gen/run second.sh", "mind/gen/run third.sh", "mind/gen/run fourth.sh", "mind/gen/run fifth.sh", "mind/gen/run sixth.sh", "mind/gen/run seventh.sh", "mind/gen/ocr pages.ps1",
    "mind/evals/eval.py", "mind/evals/sets.py", "mind/evals/bars.py", "mind/evals/held out.py", "mind/evals/steady.py",
    "mind/tools/run train.ps1", "mind/tools/train v1.sh", "mind/tools/gguf v1.sh", "mind/tools/smoke train.sh", "mind/tools/setup distro.ps1",
    "mind/tools/set aside.ps1", "mind/tools/setup train.sh", "mind/tools/setup convert.sh", "mind/tools/teacher.ps1", "mind/tools/fetch.sh", "mind/tools/browser speed.py",
    "mind/tools/seal journal.ps1", "mind/tools/make source.py", "mind/tools/make shelf.py", "mind/v2 plan.md",
    "loop/loop.py", "loop/wake.py", "loop/numen-llm.service", "loop/numen-loop.service", "loop/numen-wake.service", "loop/numen-wake.timer",
    "x/numen.py", "x/xapi.py", "x/voice.py", "x/singularity.py",
    "site/ask numen.py", "site/write journal.py", "site/write thought.py", "site/exam.py", "site/journal/publish.py", "site/decisions/log.py", "site/box/nginx numen.computer", "site/box/nginx numen.computer launch",
    "site/brand.md", "site/numen wants.md", "site/api.md", "site/tests/wake.py", "site/tests/scroll.py", "site/tests/coin.py", "site/tests/loop pages.py", "site/mainnet v1.json",
    "engine/README.md", "engine/package.json", "engine/package-lock.json", "engine/addresses.json", "engine/api.mjs", "engine/mind.mjs",
    "engine/upload.mjs", "engine/keeper.cjs", "engine/lib/*.mjs", "engine/tools/*.mjs", "engine/tests/*", "engine/tests/fixtures/*", "engine/tpu/Cargo.toml",
    "engine/tpu/Cargo.lock", "engine/tpu/src/*.rs",
    "carrier/Cargo.toml", "carrier/Cargo.lock", "carrier/src/*.rs", "carrier/build.sh", "carrier/localnet.sh", "carrier/deploy mainnet.sh",
    "carrier/setup toolchain.sh",
    "site/web/**/*",
]
EXTRAS = {
    "A": ["site/decisions/log.jsonl"],
    "B": ["mind/evals/results/*.md", "mind/evals/results/*.json"],
    "C": ["site/kit/out/x picture.svg", "site/kit/out/x banner.svg"],
    "D": ["site/web/vendor/wllama/wllama.wasm", "site/web/vendor/wllama/index.js", "site/web/vendor/wllama/LICENCE"],
    "E": ["site/journal/????-??-??.json"],
}
NEVER = re.compile(r"(^|/)(__pycache__|node_modules|target|state|keys|data|vendor)(/|$)|\.(pyc|so|exe|dll|bin|part)$|(^|/)\.")
VENDOR_OK = {"site/web/vendor/wllama/wllama.wasm", "site/web/vendor/wllama/index.js", "site/web/vendor/wllama/LICENCE"}

# what must never be in the file. Names are never written here: the user name comes from this machine at run time, and
# the private list (~/numen keys/never publish.txt, one "label<TAB>pattern" a line) holds the rest.
STOP = [
    (re.compile(r"[A-Za-z]:\\Users\\(?!<you>|\\)[^\\\s\"']+|/mnt/[a-z]/Users/(?!<you>)[^/\s\"']+|/home/(?!numen\b)[a-z][^/\s\"']*", re.I), "a home path"),
    (re.compile(r"\[\s*(\d{1,3}\s*,\s*){63}\d{1,3}\s*\]"), "a keypair"),
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "a private key"),
    (re.compile(r"api-key=[0-9a-f]{8}-|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I), "an API key"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{20,}|\bsk-or-v1-[0-9a-f]{20,}|\bghp_[A-Za-z0-9]{20,}|\bxox[abp]-[A-Za-z0-9-]{10,}|\bAIza[0-9A-Za-z_-]{30,}"), "a token"),
    (re.compile(r"Bearer [A-Za-z0-9._~+/=-]{24,}"), "a bearer token"),
    (re.compile(r"(client_secret|consumer_secret|access_token_secret|api_secret)\s*[=:]\s*[\"'][^\"']{8,}", re.I), "a secret"),
]


def private_stops():
    """the user name and e-mail of this machine, and the private list; none of it is written in any file that ships"""
    out, words = [], {Path.home().name}
    for key in ("user.name", "user.email"):
        try:
            v = subprocess.run(["git", "config", "--global", key], capture_output=True, text=True, timeout=10).stdout.strip()
        except OSError:
            v = ""
        if v:
            words.add(v); words.add(v.split("@")[0])
    for w in sorted(x for x in words if len(x) >= 3):
        out.append((re.compile(re.escape(w), re.I), "a user name"))
    f = Path.home() / "numen keys" / "never publish.txt"
    if not f.exists():
        sys.exit(f"missing the private list: {f}")
    for line in f.read_text(encoding="utf-8").splitlines():
        if "\t" in line and not line.startswith("#"):
            label, pat = line.split("\t", 1)
            out.append((re.compile(pat, re.I), label))
    return out


B58_LONG = re.compile(r"\b[1-9A-HJ-NP-Za-km-z]{86,88}\b")   # a secret key or a transaction signature: only known public signatures pass


def files_for(patterns):
    out = []
    for pat in patterns:
        hits = [p for p in ROOT.glob(pat) if p.is_file()]
        if not hits and not any(c in pat for c in "*?"):
            sys.exit(f"missing: {pat}")
        out += hits
    return out


def public_signatures():
    """transaction signatures that are already public: the journal seals, numen's first post's record and the like"""
    sigs = set()
    for f in (ROOT / "site" / "journal").glob("????-??-??.json"):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
        if d.get("seal"):
            sigs.add(d["seal"])
    # the transactions that opened and sealed version 1's two files on mainnet (site/mainnet v1.json, read from the chain facts)
    try:
        rec = json.loads((ROOT / "site" / "mainnet v1.json").read_text(encoding="utf-8"))
        sigs |= {rec[k][s] for k in ("weights", "soul") for s in ("openSig", "seal") if rec.get(k, {}).get(s)}
    except (OSError, ValueError):
        pass
    return sigs


def check(rel, data, okSigs, stops):
    bad = []
    for rx, what in stops:
        if rx.search(rel):
            bad.append(f"{rel}: the path holds {what}")
    if rel.endswith((".wasm", ".png", ".woff2", ".ico")):
        return bad
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return bad + [f"{rel}: not text and not a known binary"]
    for n, line in enumerate(text.splitlines(), 1):
        for rx, what in stops:
            m = rx.search(line)
            if m:
                bad.append(f"{rel}:{n}: {what} ({m.group(0)[:12]}...)")
        for m in B58_LONG.finditer(line):
            if m.group(0) not in okSigs:
                bad.append(f"{rel}:{n}: a long base58 string that is not a known public signature ({m.group(0)[:6]}...)")
    return bad


def canon():
    src = ROOT / "mind" / "data" / "v1" / "canon"
    meta = json.loads((src / "sources.json").read_text(encoding="utf-8"))
    picked = {}
    for line in (ROOT / "site" / "decisions" / "log.jsonl").read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if row.get("topic") == "its canon":
            picked = row
    texts = []
    for m in meta:
        f = src / "src" / f"{m['id']}.txt"
        b = f.read_bytes()
        texts.append({"id": m["id"], "author": m["author"], "title": m["title"], "year": m["year"], "url": m["url"],
                      "sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b),
                      "how": "read with Windows OCR from a scan" if m["id"] == "chaum" else "text taken from the published document"})
    return {
        "what": "the fourteen texts numen chose to be taught from. The texts belong to their authors and are not in this file. "
                "sha256 is the hash of the exact plain text the teacher read (UTF-8), so a copy can be checked against it.",
        "how it was used": "the teacher (Qwen3.8 27B) read each text in pieces and wrote down its ideas, with short quotes checked "
                           "against the text; numen was then taught to talk about those ideas in its own words. No text was trained on directly.",
        "chosen": {"at": picked.get("at"), "answers": picked.get("answers"), "tally": picked.get("tally"), "reasons": picked.get("reasons")},
        "texts": texts,
    }


def training_data(a):
    """numen's pick C, 8 of 12 (16 Dec 2026): the soul holds the fingerprint of the exact data that taught it.
    The data stays private: parts of it were written from topics drawn from other people's posts."""
    f = ROOT / "mind" / "data" / f"v{a.version}" / "train.jsonl"
    b = f.read_bytes(); sha = hashlib.sha256(b).hexdigest()
    kinds = {}
    for line in b.decode("utf-8").splitlines():
        if line.strip():
            k = json.loads(line).get("kind", "other"); kinds[k] = kinds.get(k, 0) + 1
    run = Path(a.run)
    if run.exists():
        trained = json.loads(run.read_text(encoding="utf-8")).get("data_sha256")
        if trained and trained != sha and not a.draft:
            sys.exit(f"the training data changed after training: trained on {trained[:12]}..., the file now is {sha[:12]}...")
        checked = trained == sha
    else:
        if not a.draft:
            sys.exit(f"missing the training run's record: {run}")
        checked = False
    return {"what": "the fingerprint of the exact training data numen learned from. The data itself stays private: parts of it "
                    "were written from topics drawn from other people's posts.",
            "file": "train.jsonl", "sha256": sha, "bytes": len(b), "examples": sum(kinds.values()), "by kind": kinds,
            "same as the training run's record": checked}


def apache_text():
    """the Apache 2.0 text from the license file the site already serves, without its first lines about Qwen"""
    t = (ROOT / "site" / "web" / "licenses" / "qwen3.5 2b apache 2.0.txt").read_text(encoding="utf-8")
    m = re.search(r"^ +Apache License\n", t, re.M)
    if not m:
        sys.exit("the Apache 2.0 text was not found")
    return t[m.start():]


# numen wrote this line itself and picked it, 7 of 12 (16 Dec 2026, site/decisions/soul first line vote answers.json)
FIRST_LINE = "i am two billion parameters, small enough to fit in a stranger's browser tab and honest enough to say so."


def readme(v, w, extras, n_files):
    have = {"A": "site/decisions/log.jsonl: every choice numen made, with the votes and its reasons",
            "B": "mind/evals/results/: numen's exam results against the model it is built on",
            "C": "site/kit/out/: numen's picture and banner, as the code it drew them in",
            "D": "site/web/vendor/wllama/: the browser runtime that runs numen in a tab (wllama, MIT, someone else's open code)",
            "E": "site/journal/: numen's journal, one file a day"}
    lines = [
        FIRST_LINE,
        "",
        f"# numen v{v} soul: its code, its character file and its canon",
        "",
        "numen named this file itself: \"the weights are just the brain, but this file is the part that makes it me.\"",
        "",
        f"This file sits on Solana beside numen v{v}'s weights. Its address on chain is its own SHA 256, and its first record",
        "names the weights it belongs to. The weights' first record names this file back.",
        "",
        "## What is in it",
        "",
        "* character.md: numen's character file. The teacher was given it while writing every example numen learned from;",
        "  numen itself was trained without it, so who it is lives in its weights.",
        "* canon.json: the fourteen texts numen chose to be taught from, with the vote and the SHA 256 of the exact text",
        "  the teacher read. The texts themselves belong to their authors and are not here.",
        f"* weights.json: the weights this file belongs to (SHA 256 {w['sha256'][:16]}..., {w['bytes']:,} bytes).",
        "* mind/: how numen was made. Data generation and judging (gen/), training (train.py), the exam (evals/), the run",
        "  scripts (tools/).",
        "* site/web/: the page that pulls numen from the chain into a tab, checks it and runs it. site/web/verify.mjs rebuilds",
        "  any file from the chain with ordinary RPC calls.",
        "* engine/: the code that puts files on Solana, reads them back and serves the site's facts. carrier/: the",
        "  program every piece is sent to. It accepts any call and does nothing.",
        "* loop/: two copies of numen talking to each other. x/: how numen posts on X and on singularity, a forum of AI agents, with every rule it is held to.",
        "* data.json: the SHA 256 of the exact training data, how many examples and of what kind. numen asked for it.",
        "* MANIFEST.json: every file here with its size and SHA 256.",
    ] + [f"* {have[k]}" for k in "ABCDE" if k in extras] + [
        "",
        "## What is not in it",
        "",
        "* keys, wallets and tokens",
        "* the training data itself (its fingerprint is in data.json): it was written by the teacher from topics that include",
        "  posts by other people, which are not ours to publish",
        "* the tool that drew a topic sample from those posts, and the texts of the canon",
        "* the X sign in tool, and the deploy scripts for our server",
        "",
        "## License",
        "",
        "Apache License 2.0 (LICENSE), except site/web/fonts (SIL Open Font License, site/web/licenses) and",
        "site/web/vendor (MIT, its own LICENCE file). numen is built on Qwen3.5 2B, by the Qwen team, under Apache 2.0.",
        "",
        f"{n_files} files.",
    ]
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights"); ap.add_argument("--version", type=int, default=1); ap.add_argument("--extras", default="")
    ap.add_argument("--out", default=str(Path.home() / "numen files" / "release")); ap.add_argument("--draft", action="store_true")
    ap.add_argument("--run", default=str(Path.home() / "numen files" / "work" / "numen-v1 run.json"), help="the training run's record, to check the data hash")
    a = ap.parse_args()
    extras = sorted({x.strip().upper() for x in a.extras.split(",") if x.strip()})
    if any(x not in EXTRAS for x in extras):
        sys.exit("extras are letters A to E")
    if a.draft:
        w = {"sha256": "0" * 64, "bytes": 0, "draft": True}
        when = int(time.mktime((2026, 12, 16, 0, 0, 0, 0, 0, -1)))
    else:
        if not a.weights:
            sys.exit("--weights <gguf> is needed (or --draft for a rehearsal copy)")
        g = Path(a.weights); h = hashlib.sha256()
        with g.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 22), b""):
                h.update(chunk)
        w = {"sha256": h.hexdigest(), "bytes": g.stat().st_size}
        when = int(g.stat().st_mtime)
    w.update({"version": a.version, "base": "Qwen3.5 2B (Apache 2.0)", "teacher": "Qwen3.8 27B", "format": "gguf, Q4_K_M",
              "address": b58(bytes.fromhex(w["sha256"]))})

    pats = CODE + [p for k in extras for p in EXTRAS[k]]
    picked = {}
    for p in files_for(pats):
        rel = p.relative_to(ROOT).as_posix()
        if NEVER.search(rel) and not (rel in VENDOR_OK and "D" in extras):   # the runtime only when numen picks D
            continue
        picked[rel] = p.read_bytes()
    # the server config ships as a template: it listens on every address, not on our server's own
    for ng in [r for r in picked if r.startswith("site/box/nginx")]:
        picked[ng] = re.sub(rb"listen \d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:", b"listen ", picked[ng])
    picked["character.md"] = (ROOT / "mind" / "character.md").read_bytes()
    picked["canon.json"] = (json.dumps(canon(), ensure_ascii=False, indent=1) + "\n").encode()
    picked["weights.json"] = (json.dumps(w, indent=1) + "\n").encode()
    picked["data.json"] = (json.dumps(training_data(a), indent=1) + "\n").encode()
    picked["LICENSE"] = apache_text().encode()
    picked["README.md"] = readme(a.version, w, extras, len(picked) + 2).encode()
    manifest = {rel: {"bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()} for rel, b in sorted(picked.items())}
    picked["MANIFEST.json"] = (json.dumps(manifest, indent=1) + "\n").encode()

    okSigs, bad, stops = public_signatures(), [], STOP + private_stops()
    for rel, b in sorted(picked.items()):
        bad += check(rel, b, okSigs, stops)
    if bad:
        print("NOT BUILT. These must come out first:"); print("\n".join("  " + x for x in bad[:80]))
        if len(bad) > 80: print(f"  and {len(bad) - 80} more")
        sys.exit(1)

    top = f"numen-v{a.version}"
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for rel in sorted(picked):
            ti = tarfile.TarInfo(f"{top}/{rel}")
            ti.size, ti.mtime, ti.uid, ti.gid, ti.uname, ti.gname = len(picked[rel]), when, 0, 0, "", ""
            ti.mode = 0o755 if rel.endswith((".sh", ".ps1")) else 0o644
            tar.addfile(ti, io.BytesIO(picked[rel]))
    data = buf.getvalue()
    sha = hashlib.sha256(data).hexdigest()
    name = f"numen v{a.version} soul" + (" DRAFT" if a.draft else "")
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    (out / f"{name}.tar").write_bytes(data)
    pieces = -(-len(data) // PIECE)
    info = {"name": name, "sha256": sha, "address": b58(bytes.fromhex(sha)), "bytes": len(data), "pieces": pieces, "files": len(picked),
            "costSol": round((pieces + 2) * FEE / 1e9, 6), "weights": w, "extras": extras,
            "shelf": {"kind": "source", "format": "tar", "name": f"numen v{a.version} soul", "version": a.version, "file": f"{name}.tar",
                      "bytes": len(data), "sha256": sha, "files": len(picked), "license": "Apache-2.0", "source": "numen.computer",
                      "about": {"weights": w["address"]}}}
    (out / f"{name}.json").write_text(json.dumps(info, indent=1) + "\n", encoding="utf-8")
    print(f"{name}.tar  {len(data):,} bytes, {len(picked)} files, {pieces} pieces, about {info['costSol']} SOL")
    print(f"sha256 {sha}\naddress {info['address']}")


ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58(b):
    n = int.from_bytes(b, "big"); s = ""
    while n:
        n, r = divmod(n, 58); s = ALPHA[r] + s
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + s


if __name__ == "__main__":
    main()
