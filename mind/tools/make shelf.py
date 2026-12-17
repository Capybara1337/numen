"""Writes engine/shelf.json for launch day from the two files that go on chain (docs/launch day.md, step 3):
the soul first, then the weights. Each entry's first record on chain names the other file.

  py -3.11 "mind/tools/make shelf.py" --soul "<numen v1 soul.json>" --weights "<the v1 gguf>" [--out engine/shelf.json]

It refuses when the soul was built for other weights (the soul's weights.json holds their SHA 256). Run
`node engine/tests/rehearse.mjs` with the result before anything goes to mainnet.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58(b):
    n = int.from_bytes(b, "big"); s = ""
    while n:
        n, r = divmod(n, 58); s = ALPHA[r] + s
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + s


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--soul", required=True, help="the json make source.py wrote beside the tar")
    ap.add_argument("--weights", required=True)
    ap.add_argument("--version", type=int, default=1)
    ap.add_argument("--out", default=str(ROOT / "engine" / "shelf.json"))
    a = ap.parse_args()
    soul = json.loads(Path(a.soul).read_text(encoding="utf-8"))
    g = Path(a.weights); sha = sha256(g)
    if soul["weights"]["sha256"] != sha:
        sys.exit(f"the soul was built for other weights: it names {soul['weights']['sha256'][:12]}..., this file is {sha[:12]}...")
    tar = Path(a.soul).with_suffix(".tar")
    if sha256(tar) != soul["sha256"] or tar.stat().st_size != soul["bytes"]:
        sys.exit("the tar beside the soul's json is not the one the json describes")
    s = dict(soul["shelf"])
    w = {"name": "numen", "version": a.version, "file": g.name, "bytes": g.stat().st_size, "sha256": sha,
         "base": "Qwen3.5 2B", "teacher": "Qwen3.8 27B", "license": "Apache-2.0",
         # only "about" reaches the first record on chain, so the version, base and teacher are repeated inside it
         "about": {"source": soul["address"], "version": a.version, "base": "Qwen3.5 2B (Apache 2.0)", "teacher": "Qwen3.8 27B"}}
    if s["about"]["weights"] != b58(bytes.fromhex(sha)):
        sys.exit("the soul's shelf entry does not name these weights")
    out = Path(a.out)
    note = "numen's versions, newest last. sha256 is the hash of the file and also its address on the chain. " \
           "The soul goes up first, then the weights; each one's first record names the other."
    try:
        old = json.loads(out.read_text(encoding="utf-8"))
        if old.get("models"):
            sys.exit(f"{out} already holds entries: not overwritten")
    except FileNotFoundError:
        pass
    out.write_text(json.dumps({"note": note, "models": [s, w]}, indent=1) + "\n", encoding="utf-8", newline="\n")
    pieces = -(-w["bytes"] // 3840) + -(-s["bytes"] // 3840)
    print(f"soul    {soul['address']}  {s['bytes']:,} bytes  {s['file']}")
    print(f"weights {s['about']['weights']}  {w['bytes']:,} bytes  {w['file']}")
    print(f"{pieces:,} pieces in all, about {round((pieces + 4) * 5000 / 1e9, 4)} SOL of fees. written: {out}")


if __name__ == "__main__":
    main()
