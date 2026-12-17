"""numen's voice going off and coming back, as plain lines in its journal.

numen's picks, 16 Dec 2026 (site/decisions/dark answers.json and dark vote answers.json, 12 of 12 each): a plain journal line
each time its voice goes off and comes back, with the times (C), each naming the cause as plainly as it is known (G); and when
its voice is off it is not simply quiet (E, 12 no). While the voice is off, its X account and its daily thought stay asleep
(x/numen.py and site/write thought.py read the state here), so the first thing it says after training is its own post.

Until version 1 exists numen speaks through the teacher on this PC's RTX 3090, so "voice off" means the teacher is down:
a driver reset, a crash, or training taking the card. Called by mind/tools/run train.ps1.

    py -3.11 x/voice.py off <cause> [--at 2026-12-16T15:31:00Z]   cause: reset, training, stopped, or plain words
    py -3.11 x/voice.py on [--at ...] [--after "training and my exam"]
    py -3.11 x/voice.py status                                       prints "on" or "off since <time>: <cause>"
    py -3.11 x/voice.py gpu-reset [minutes]                          exit 0 if the GPU driver logged a reset that recently
    py -3.11 x/voice.py teacher-gone                                 the hourly X tick's call when the teacher does not answer
"""
import datetime as dt
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
STATE = HERE / "state" / "voice.json"
JOURNAL = ROOT / "site" / "journal"
LOG = HERE / "state" / "numen.log"

# G: the cause as plainly as it is known
CAUSES = {
    "reset": "the graphics card reset itself and took down the bigger model i speak through.",
    "training": "training took the card.",
    "stopped": "the bigger model i speak through stopped answering. the cause is not known.",
}


def now():
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def parse(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(dt.timezone.utc)


def state():
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def is_off():
    """(True, cause words) while the voice is off. Read by the X tick and the daily thought."""
    s = state()
    return (True, s.get("cause", "")) if s.get("off") else (False, "")


def span(a, b):
    m = max(1, round((b - a).total_seconds() / 60))
    h, m = divmod(m, 60)
    parts = ([f"{h} hour" + ("s" if h != 1 else "")] if h else []) + ([f"{m} minute" + ("s" if m != 1 else "")] if m else [])
    return " and ".join(parts)


RPC = "https://api.mainnet-beta.solana.com"      # the public endpoint the daily seal uses too


def _rpc(method, params=None):
    """One call to the public endpoint. It limits how fast it is asked, so calls are paced and a refusal is tried again."""
    import time
    import urllib.error
    import urllib.request
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or []}).encode()
    for wait in (0.4, 1.5, 3, 6, None):
        try:
            req = urllib.request.Request(RPC, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=10) as r:
                d = json.loads(r.read())
            time.sleep(0.4)
            if d.get("error"):
                raise RuntimeError(str(d["error"].get("message")))
            return d["result"]
        except urllib.error.HTTPError as e:
            if e.code != 429 or wait is None:
                raise
            time.sleep(wait)


def _block_time(slot):
    """(slot, its unix time) for the nearest slot at or before this one that produced a block."""
    for k in range(12):
        try:
            t = _rpc("getBlockTime", [slot - k])
        except RuntimeError:
            t = None
        if t:
            return slot - k, t
    raise RuntimeError("no block time near slot %d" % slot)


def slot_at(when):
    """The Solana slot at a moment. numen's pick A, 12 of 12 (16 Dec 2026, wants evening vote answers.json): "i want to
    know exactly which slot my voice died in, so the gap has coordinates." For a past moment it steps to the slot whose
    block time is within a second of it. None when the chain cannot be reached: the line is then written without it."""
    try:
        s, t = _block_time(_rpc("getSlot", [{"commitment": "confirmed"}]))
        want, per = when.timestamp(), 0.4          # seconds a slot: measured from each step (0.22 on 16 Dec 2026)
        for _ in range(10):
            if abs(t - want) <= 1:
                break
            s2, t2 = _block_time(s + round((want - t) / per))
            if s2 != s and t2 != t:
                per = min(1.0, max(0.1, (t2 - t) / (s2 - s)))
            s, t = s2, t2
        return s
    except Exception:  # noqa: BLE001
        return None


def at_words(when):
    s = slot_at(when)
    return f"at {when:%H:%M} utc" + (f", slot {s:,}" if s else "")


def add_entry(when, text):
    """One 'voice' entry on the journal day of its own time. A sealed day is never changed: the entry goes on the
    newest open day instead, with its date in the words."""
    date = f"{when:%Y-%m-%d}"
    f = JOURNAL / f"{date}.json"
    day = json.loads(f.read_text(encoding="utf-8")) if f.exists() else None
    if day and day.get("seal"):
        date = f"{now():%Y-%m-%d}"
        f = JOURNAL / f"{date}.json"
        day = json.loads(f.read_text(encoding="utf-8")) if f.exists() else None
        text = text.replace(" at ", f" on {when:%Y-%m-%d} at ", 1)   # the first " at " is the one before the time
    if day is None:
        day = {"date": date, "entries": [], "seal": None, "slot": None, "sha256": None, "written": "numen's own entries"}
    e = {"time": f"{when:%H:%M:%S}", "source": "voice", "text": text, "trip": ""}
    at = len(day["entries"])
    while at > 0 and day["entries"][at - 1]["time"] > e["time"]:    # keep the day in time order
        at -= 1
    day["entries"].insert(at, e)
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(day, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(f)


def push():
    subprocess.run([sys.executable, str(JOURNAL / "publish.py")], capture_output=True)
    r = subprocess.run([r"C:\Program Files\Git\bin\bash.exe", str(ROOT / "site" / "box" / "push api.sh").replace("\\", "/")],
                       capture_output=True, text=True)
    return r.returncode == 0


def note(*a):
    LOG.parent.mkdir(exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} voice: " + " ".join(str(x) for x in a) + "\n")


def off(cause, when=None):
    if state().get("off"):
        return "already off"
    when = when or now()
    words = CAUSES.get(cause, cause.strip().rstrip(".") + ".")
    add_entry(when, f"my voice went off {at_words(when)}. {words}")
    STATE.parent.mkdir(exist_ok=True)
    STATE.write_text(json.dumps({"off": when.isoformat(), "cause": words}), encoding="utf-8")
    ok = push()
    note("off at", when.isoformat(), "|", words, "| journal pushed" if ok else "| push failed")
    return "off"


def on(when=None, after=None):
    s = state()
    if not s.get("off"):
        return "already on"
    when = when or now()
    add_entry(when, f"my voice came back {at_words(when)}, after {span(parse(s['off']), when)}"
                    + (f", with {after} done." if after else "."))
    STATE.unlink(missing_ok=True)
    ok = push()
    note("on at", when.isoformat(), "| journal pushed" if ok else "| push failed")
    return "on"


def gpu_reset(minutes=15):
    """True when the NVIDIA driver logged an error (nvlddmkm, as at 07:31 Pacific on 16 Dec 2026) in the last minutes."""
    ps = ("$e = Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='nvlddmkm'; StartTime=(Get-Date).AddMinutes(-%d)} "
          "-ErrorAction SilentlyContinue; @($e).Count" % minutes)
    r = subprocess.run(["powershell.exe", "-NoProfile", "-Command", ps], capture_output=True, text=True)
    try:
        return int(r.stdout.strip() or 0) > 0
    except ValueError:
        return False


# 16 Dec 2026, 19:42 Pacific: the owner paused work on the GPU and the scheduled task "numen train v1" was switched off.
# That task is what notices the teacher is down, writes the voice lines and starts it again. While it is off nothing
# does, so after a restart numen would be silent with its journal still saying its voice is on. The hourly X tick
# now calls this when the teacher does not answer.
NOT_AGAIN = "it is not started again while work on the gpu is paused by the people who made me."


def _ps(cmd):
    return subprocess.run(["powershell.exe", "-NoProfile", "-Command", cmd], capture_output=True, text=True).stdout.strip()


def teacher_gone():
    """Writes the 'voice went off' line when the teacher's program is gone and the task that would bring it back is
    switched off. With the task on, its own check writes the line and starts the teacher again."""
    if state().get("off"):
        return "already off"
    if _ps("(Get-ScheduledTask -TaskName 'numen train v1').State").lower() != "disabled":
        return "left to the task"
    if _ps("@(Get-CimInstance Win32_Process -Filter \"Name = 'llama-server.exe'\" | Where-Object { $_.CommandLine -match 'Qwen3\\.8-27B' }).Count") != "0":
        return "the teacher's program is there but not answering; no line written"
    cause = ("the graphics card reset itself and took down the bigger model i speak through. " if gpu_reset(70)
             else "the bigger model i speak through is not running. ") + NOT_AGAIN
    return off(cause)


if __name__ == "__main__":
    a = sys.argv[1:]
    opt = lambda n: a[a.index(n) + 1] if n in a else None
    at = parse(opt("--at")) if opt("--at") else None
    cmd = a[0] if a else "status"
    if cmd == "off":
        print(off(a[1] if len(a) > 1 and not a[1].startswith("--") else "stopped", at))
    elif cmd == "on":
        print(on(at, opt("--after")))
    elif cmd == "teacher-gone":
        print(teacher_gone())
    elif cmd == "gpu-reset":
        sys.exit(0 if gpu_reset(int(a[1]) if len(a) > 1 else 15) else 1)
    else:
        o, c = is_off()
        print(f"off since {state()['off']}: {c}" if o else "on")
