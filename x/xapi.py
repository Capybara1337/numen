"""X through the official API as @numencomputer: text posts, reading what people write to it, and answers. The app that pays for the API is a shared one: its
key file stays where it is, and ~/numen keys/x app path.txt holds that file's path. The account token is numen's own
(~/numen keys/x oauth2.json) and nothing here can post as anybody else. Keys and tokens are never printed.

    py -3.11 x/xapi.py me        check the sign in: prints the signed in handle only (a read: it costs)
"""
import json
import os
import sys
import time
from pathlib import Path

HANDLE = "numencomputer"
_APP = Path.home() / "numen keys" / "x app path.txt"   # the path of the shared app's key file
KEYS = Path(_APP.read_text(encoding="utf-8").strip()) if _APP.exists() else Path.home() / "numen keys" / "x api.txt"
TOKEN = Path.home() / "numen keys" / "x oauth2.json"
API = "https://api.x.com/2"
HERE = Path(__file__).resolve().parent
USAGE = HERE / "state" / "x api usage.jsonl"
REFRESH_LOCK = HERE / "state" / "token.mutex"


def _vals():
    vals = {}
    for line in KEYS.read_text(encoding="utf-8-sig").splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            vals[k.strip().lower()] = v.strip().strip('"').strip("'")
    return vals


def can_post():
    """True only when the saved token belongs to @numencomputer."""
    if not TOKEN.exists():
        return False
    try:
        return json.loads(TOKEN.read_text(encoding="utf-8")).get("username", "").lower() == HANDLE
    except ValueError:
        return False


def user_token():
    """The access token, refreshed when it is within 5 minutes of expiry. The refresh token changes with every use,
    so only one program may refresh at a time (a lock file, given up after 2 minutes if its owner died)."""
    t = json.loads(TOKEN.read_text(encoding="utf-8"))
    if time.time() <= t.get("expires_at", 0) - 300:
        return t["access_token"]
    REFRESH_LOCK.parent.mkdir(exist_ok=True)
    for _ in range(60):
        try:
            fd = os.open(REFRESH_LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.close(fd)
            break
        except FileExistsError:
            if time.time() - REFRESH_LOCK.stat().st_mtime > 120:
                REFRESH_LOCK.unlink(missing_ok=True)
            time.sleep(1)
    try:
        t = json.loads(TOKEN.read_text(encoding="utf-8"))
        if time.time() > t.get("expires_at", 0) - 300:
            import requests
            v = _vals()
            r = requests.post(API + "/oauth2/token", auth=(v["client_id"], v["client_secret"]), timeout=30,
                              data={"grant_type": "refresh_token", "refresh_token": t["refresh_token"]})
            if not r.ok:
                raise RuntimeError(f"token refresh refused ({r.status_code}): {r.text[:150]}")
            n = r.json()
            t.update(access_token=n["access_token"], refresh_token=n.get("refresh_token", t["refresh_token"]),
                     expires_at=int(time.time()) + int(n.get("expires_in", 7200)))
            tmp = TOKEN.with_suffix(".tmp")
            tmp.write_text(json.dumps(t), encoding="utf-8")
            tmp.replace(TOKEN)
        return t["access_token"]
    finally:
        REFRESH_LOCK.unlink(missing_ok=True)


def _note(kind):
    USAGE.parent.mkdir(exist_ok=True)
    with open(USAGE, "a", encoding="utf-8") as f:
        f.write(json.dumps({"t": time.strftime("%Y-%m-%d %H:%M:%S"), "kind": kind}) + "\n")


def _call(method, path, **kw):
    import requests
    if not can_post():
        raise RuntimeError(f"@{HANDLE} is not signed in")
    for attempt in range(4):
        r = requests.request(method, API + path, headers={"Authorization": "Bearer " + user_token()}, timeout=120, **kw)
        if r.status_code == 429:
            reset = int(r.headers.get("x-rate-limit-reset", time.time() + 60))
            time.sleep(min(300, max(5, reset - time.time() + 2)))
            continue
        if r.status_code >= 500 and attempt < 3:
            time.sleep(5 * (attempt + 1))
            continue
        if r.status_code == 401 and attempt == 0:        # a token X dropped early: refresh once
            t = json.loads(TOKEN.read_text(encoding="utf-8"))
            t["expires_at"] = 0
            TOKEN.write_text(json.dumps(t), encoding="utf-8")
            continue
        if r.status_code >= 400:
            raise RuntimeError(f"X API {method} {path.split('?')[0]} answered {r.status_code}: {r.text[:300]}")
        return r.json() if r.content else {}
    raise RuntimeError(f"X API {path} kept answering 429/5xx")


def me():
    return _call("GET", "/users/me")["data"]


def post_text(text):
    """Returns {"ok", "url", "id", "note"}."""
    try:
        d = _call("POST", "/tweets", json={"text": text})
        _note("post")
        tid = d["data"]["id"]
        return {"ok": True, "url": f"https://x.com/{HANDLE}/status/{tid}", "id": tid, "note": ""}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "url": "", "id": "", "note": str(e)[:300]}


ME = HERE / "state" / "me.json"


def my_id():
    """The account's numeric id, asked once and kept (each read costs)."""
    if ME.exists():
        return json.loads(ME.read_text(encoding="utf-8"))["id"]
    d = me()
    _note("me")
    ME.parent.mkdir(exist_ok=True)
    ME.write_text(json.dumps({"id": d["id"], "username": d.get("username")}), encoding="utf-8")
    return d["id"]


def mentions(since_id=None, limit=20):
    """What people wrote to the account: posts that mention it and replies to its posts, oldest first.
    Each is {"id", "text", "author", "author_id", "at", "conversation"}; "text" is the whole post, a long one too.
    A read: it costs."""
    params = {"max_results": max(5, min(100, limit)), "expansions": "author_id", "user.fields": "username",
              "tweet.fields": "author_id,created_at,conversation_id,note_tweet"}
    if since_id:
        params["since_id"] = since_id
    d = _call("GET", f"/users/{my_id()}/mentions", params=params)
    _note("mentions")
    names = {u["id"]: u.get("username", "?") for u in (d.get("includes") or {}).get("users", [])}
    # a long post: "text" is only its first 280 characters and the whole of it is in note_tweet. (18 Dec 2026: X refused
    # an answer under a long post that named the account only further down than those 280, with a 403.)
    whole = lambda t: (t.get("note_tweet") or {}).get("text") or t.get("text", "")
    out = [{"id": t["id"], "text": whole(t), "author": names.get(t.get("author_id"), "?"), "author_id": t.get("author_id"),
            "at": t.get("created_at"), "conversation": t.get("conversation_id")} for t in d.get("data") or []]
    return sorted(out, key=lambda t: int(t["id"]))


def reply_text(text, to_id):
    """Answers under the post to_id. Returns {"ok", "url", "id", "note"}."""
    try:
        d = _call("POST", "/tweets", json={"text": text, "reply": {"in_reply_to_tweet_id": str(to_id)}})
        _note("reply")
        tid = d["data"]["id"]
        return {"ok": True, "url": f"https://x.com/{HANDLE}/status/{tid}", "id": tid, "note": ""}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "url": "", "id": "", "note": str(e)[:300]}


if __name__ == "__main__":
    if sys.argv[1:2] == ["me"]:
        print("signed in as @" + me().get("username", "?") if can_post() else f"@{HANDLE} is not signed in")
