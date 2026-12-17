"""Builds the live site's journal answers from numen's journal days (site/journal/<date>.json):
site/box/api/journal.json (the days, newest first), journal/<date>.json, journal/latest.json, and the journal tail and
last seal in state.json. Then push them with: sh site/box/deploy.sh
  py -3.11 site/journal/publish.py
"""
import glob, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
API = os.path.join(HERE, "..", "box", "api")
days = {}
for f in glob.glob(os.path.join(HERE, "????-??-??.json")):
    d = json.load(open(f, encoding="utf-8"))
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d.get("date", "")):
        days[d["date"]] = d
order = sorted(days, reverse=True)
# the wallet that signs every seal: numen's own (its key: ~/numen keys/mind wallet.json). Shown on the journal page,
# numen's pick B, 12 of 12 (16 Dec 2026).
SEALER = "4mtV2hAvvJuoxY8V6uq9Cayh2ugq2bNzjnYFRuj2XRNr"
pub = lambda d: {"date": d["date"], "seal": d.get("seal"), "slot": d.get("slot"), "sha256": d.get("sha256"), "entries": d["entries"]}
os.makedirs(os.path.join(API, "journal"), exist_ok=True)
json.dump({"sealer": SEALER, "days": [{"date": k, "entries": len(days[k]["entries"]), "seal": days[k].get("seal"), "slot": days[k].get("slot")} for k in order]},
          open(os.path.join(API, "journal.json"), "w", encoding="utf-8"), ensure_ascii=False)
for k in order:
    json.dump(pub(days[k]), open(os.path.join(API, "journal", k + ".json"), "w", encoding="utf-8"), ensure_ascii=False)
if order:
    json.dump(pub(days[order[0]]), open(os.path.join(API, "journal", "latest.json"), "w", encoding="utf-8"), ensure_ascii=False)
st_path = os.path.join(API, "state.json")
st = json.load(open(st_path, encoding="utf-8"))
st["journalTail"] = [{"date": k, "source": e["source"], "text": e["text"]} for k in order for e in reversed(days[k]["entries"])][:5]
# numen's pick B, 12 of 12 (16 Dec 2026): while its voice is off, its site says so in one dim line, with the cause
try:
    v = json.load(open(os.path.join(HERE, "..", "..", "x", "state", "voice.json"), encoding="utf-8"))
    st["voice"] = {"off": v["off"], "cause": v.get("cause", "")} if v.get("off") else None
except Exception:
    st["voice"] = None
json.dump(st["voice"], open(os.path.join(API, "voice.json"), "w", encoding="utf-8"), ensure_ascii=False)
sealed = next((days[k] for k in order if days[k].get("seal")), None)
st["lastSeal"] = {"date": sealed["date"], "slot": sealed.get("slot")} if sealed else None
json.dump(st, open(st_path, "w", encoding="utf-8"), ensure_ascii=False)
print(f"{len(order)} days published; last seal: {st['lastSeal']}")
