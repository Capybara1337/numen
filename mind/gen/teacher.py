"""Client for the teacher model running in llama-server (OpenAI style API on localhost).

Every call starts with the same system prompt (the character bible), so the server can reuse
that prefix from its cache. Thinking is switched off: the teacher answers in character directly.
"""
import json, os, re, time, threading
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
MIND = os.path.dirname(HERE)
URL = os.environ.get("TEACHER_URL", "http://127.0.0.1:8790")
_local = threading.local()


def bible():
    """The character bible as the teacher's system prompt (everything from 'Who it is' on)."""
    text = open(os.path.join(MIND, "character.md"), encoding="utf-8").read()
    start = text.index("## Who it is")
    head = ("You are writing as {{NAME}}, a character. Stay fully in character. "
            "Write {{NAME}} literally, exactly like that, wherever the character's name would appear, "
            "and {{TICKER}} literally wherever its coin's ticker appears.\n\n")
    return head + text[start:]


class Refused(Exception):
    """The teacher answered 400: the request itself is wrong, not the teacher's state."""


def session():
    if not hasattr(_local, "s"):
        _local.s = requests.Session()
    return _local.s


def chat(messages, max_tokens=300, temperature=0.9, top_p=0.95, system=None, retries=5):
    """One completion. Returns (text, timings). system=None uses the bible; system='' sends none."""
    sys_msg = bible() if system is None else system
    msgs = ([{"role": "system", "content": sys_msg}] if sys_msg else []) + messages
    body = {"messages": msgs, "max_tokens": max_tokens, "temperature": temperature, "top_p": top_p,
            "cache_prompt": True, "chat_template_kwargs": {"enable_thinking": False}}
    for attempt in range(retries):
        try:
            r = session().post(URL + "/v1/chat/completions", json=body, timeout=600)
            if r.status_code == 400:      # refused as sent (too long for one slot, most often): asking again cannot help
                raise Refused("the teacher refused the request: " + r.text[:300])
            r.raise_for_status()
            d = r.json()
            text = d["choices"][0]["message"]["content"] or ""
            text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
            return text, d.get("timings", {})
        except Refused:
            raise
        except Exception:
            if attempt == retries - 1:
                raise
            wait_for_teacher()
            time.sleep(2 + attempt * 3)


def up():
    try:
        return requests.get(URL + "/health", timeout=5).json().get("status") == "ok"
    except Exception:
        return False


def wait_for_teacher(limit=1200):
    """When the teacher is down (16 Dec 2026: the GPU driver reset at 07:31 and took it down), wait up to 20 minutes
    for the pipeline to start it again, so the work in flight goes on instead of failing in under half a minute."""
    end = time.time() + limit
    while not up() and time.time() < end:
        time.sleep(10)


def pmap(fn, items, workers=8, on_done=None):
    """Run fn over items with a fixed number of parallel requests; yields (item, result or exception)."""
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(fn, it): it for it in items}
        for f in as_completed(futs):
            it = futs[f]
            try:
                res = f.result()
            except Exception as e:  # keep going; the caller decides what to do with failures
                res = e
            if on_done:
                on_done(it, res)
            yield it, res


def health():
    try:
        return requests.get(URL + "/health", timeout=5).json()
    except Exception as e:
        return {"error": str(e)}
