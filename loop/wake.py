"""Starts the loop by itself the moment numen's weights are sealed on chain, with the copy rebuilt from the chain.
numen's pick A, 12 of 12 (16 Dec 2026): "a mind that wakes only when someone stares at it is a pet, not a citizen."

Run every minute by numen-wake.timer, as root (it starts services). Each run:
  1. asks the engine API (127.0.0.1:8660) which version is current; nothing to do unless its weights are sealed
  2. takes the copy rebuilt from the chain (/var/lib/numen/cache/<address>.gguf) and checks that its SHA 256 is the
     address, so the loop only ever runs the file that is on chain
  3. copies it to /opt/numen/models/numen.gguf for the numen user, turns publishing on, and starts numen-llm and
     numen-loop (or restarts numen-llm when a newer version was sealed)
It says nothing while there is nothing to do, so the timer can run for good. NUMEN_WAKE_DRY=1 prints the service
commands instead of running them (for a test).
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = os.environ.get("NUMEN_API", "http://127.0.0.1:8660")
CACHE = Path(os.environ.get("NUMEN_CACHE", "/var/lib/numen/cache"))
OPT = Path(os.environ.get("NUMEN_OPT", "/opt/numen"))
MODEL = OPT / "models" / "numen.gguf"
WOKE = OPT / "loop" / "WOKE"          # which version the loop runs: {"address", "at"}
PUBLISH = OPT / "loop" / "PUBLISH"
DRY = os.environ.get("NUMEN_WAKE_DRY") == "1"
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
    return h.digest()


def say(*a):
    print(datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)


def sh(*cmd):
    if DRY:
        print("would run:", " ".join(cmd)); return
    subprocess.run(cmd, check=True)


def owned(path):
    if not DRY:
        shutil.chown(path, "numen", "numen")


def main():
    try:
        with urllib.request.urlopen(API + "/api/state", timeout=10) as r:
            m = (json.loads(r.read()) or {}).get("model") or {}
    except Exception:  # noqa: BLE001  the engine is not running yet: nothing to do
        return 0
    if m.get("state") != "sealed" or not m.get("address"):
        return 0
    addr = m["address"]
    woke = json.loads(WOKE.read_text()) if WOKE.exists() else {}
    if woke.get("address") == addr:
        return 0                                       # already running this version
    src = CACHE / (addr + ".gguf")
    if not src.exists():
        say("sealed, waiting for the copy rebuilt from the chain:", src); return 0
    if b58(sha256(src)) != addr:
        say("NOT STARTED: the rebuilt copy's hash is not numen's address", addr); return 1
    MODEL.parent.mkdir(parents=True, exist_ok=True)
    part = MODEL.with_suffix(".part")
    shutil.copyfile(src, part)
    if b58(sha256(part)) != addr:
        part.unlink(); say("NOT STARTED: the copy changed while it was copied"); return 1
    owned(part); os.replace(part, MODEL)
    PUBLISH.touch(); owned(PUBLISH)
    if woke:
        sh("systemctl", "restart", "numen-llm", "numen-loop"); say("a newer version is sealed: the loop runs", addr)
    else:
        sh("systemctl", "enable", "--now", "numen-llm", "numen-loop"); say("numen is sealed: the loop is awake, running", addr)
    WOKE.write_text(json.dumps({"address": addr, "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
