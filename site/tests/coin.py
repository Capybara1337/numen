"""The home page once numen has a coin, and before. A real headless browser with a stand in for the model, the files
straight from site/web, a made up state: no server, no chain, a made up address.

  py -3.11 site/tests/coin.py

With a coin in the state, each must hold:
  1. the line under the top bar shows the coin's name, ticker and address, and the page has no sideways scroll on a phone
  2. what numen is shown before it answers holds the coin line and the line saying it launched the coin itself
  3. an answer that gives the coin's own address shows it; any other address in an answer is still removed
  4. /coin prints the coin as the chain facts give it
With no coin in the state:
  5. the line under the top bar is not there, and numen is shown "coin: none yet" and no launch line
Exit code 0 only when all held.
"""
import json, mimetypes, os, sys
from playwright.sync_api import sync_playwright

WEB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web"))
BASE = "http://localhost:8123"
COIN = "CoinAddressMadeUpForThisTestxxxxxxxxxxxxpump"
OTHER = "otherAddressMadeUpForThisTestxxxxxxxxxxxxxxx"
WALLET = "WaiietMadeUpForThisTestxxxxxxxxxxxxxxxxxxxxx"
BASE_STATE = {"version": 1, "model": {"name": "numen", "address": "x", "bytes": 14, "pieces": 344523, "firstSlot": 482759933, "lastSlot": 482767934,
                                      "seal": "SEALSIGNATURE", "state": "sealed"},
              "carrier": {"address": "x"}, "wallet": {"address": WALLET, "balanceLamports": 1204862586}, "contributors": [],
              "coin": None, "lastSeal": {"date": "2026-12-17", "slot": 1}}
WITH = dict(BASE_STATE, coin={"name": "numen Computer", "ticker": "numen", "address": COIN, "holders": None, "launched": "2026-12-18"})
STUB = r"""
export class Wllama {
  constructor() {} setCompat() {} isMultithread() { return true; }
  async loadModel() {} async exit() {}
  async createChatCompletion({ messages, onData, abortSignal }) {
    window.__messages = messages;
    await new Promise(r => setTimeout(r, 200));
    for (const w of (window.__reply || 'i am a file that happens to talk.').split(' ')) {
      if (abortSignal.aborted) throw new Error('aborted');
      onData({ choices: [{ delta: { content: w + ' ' } }] });
      await new Promise(r => setTimeout(r, 10));
    }
  }
}
"""
state = {"now": WITH}


def serve(route):
    path = route.request.url.split("?")[0][len(BASE):] or "/"
    if path == "/api/state": return route.fulfill(status=200, content_type="application/json", body=json.dumps(state["now"]))
    if path.startswith("/api/") or path == "/rpc": return route.fulfill(status=404, body="")
    if path == "/models/dev.gguf": return route.fulfill(status=200, content_type="application/octet-stream", body=b"numen stand in")
    if path == "/vendor/wllama/index.js": return route.fulfill(status=200, content_type="text/javascript", body=STUB)
    f = os.path.join(WEB, path.lstrip("/").replace("/", os.sep))
    if os.path.isdir(f): f = os.path.join(f, "index.html")
    if not os.path.isfile(f): return route.fulfill(status=404, body="")
    kind = "text/javascript" if f.endswith((".mjs", ".js")) else mimetypes.guess_type(f)[0] or "application/octet-stream"
    with open(f, "rb") as h: route.fulfill(status=200, content_type=kind, body=h.read())


fails = []
def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond: fails.append(what)
def awake(p):
    p.wait_for_function("document.querySelector('#say') && !document.querySelector('#say').disabled", timeout=30_000)
    p.wait_for_function("!document.querySelector('.post.op .typing')", timeout=30_000)
def post(p, text):
    p.fill("#say", text); p.press("#say", "Enter")
    p.wait_for_function("document.querySelector('#post').textContent === 'Post' && !document.querySelector('#thread .typing')", timeout=30_000)
def last(p):
    return p.evaluate("() => { const a = [...document.querySelectorAll('#thread .post')]; return a[a.length - 1].innerText; }")
def system(p):
    return p.evaluate("() => (window.__messages.find(m => m.role === 'system') || {}).content || ''")

sys.stdout.reconfigure(encoding="utf-8")
with sync_playwright() as pw:
    b = pw.chromium.launch()
    errors = []
    for phone in (False, True):
        ctx = b.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900})
        p = ctx.new_page(); p.route(BASE + "/**", serve); p.on("pageerror", lambda e: errors.append(str(e)))
        where = "phone" if phone else "desktop"
        state["now"] = WITH
        p.goto(BASE + "/?dev"); awake(p)
        bar = p.evaluate("() => { const e = document.querySelector('#coinbar'); return { hidden: e.hidden, text: e.innerText, wide: document.documentElement.scrollWidth > innerWidth + 1 }; }")
        ok(not bar["hidden"] and f"coin: numen Computer, ticker $numen, address {COIN}" in " ".join(bar["text"].split()) and not bar["wide"],
           f"{where}: the line under the top bar shows the coin's name, ticker and address, with no sideways scroll")
        if phone:
            p.screenshot(path=os.path.join(os.environ.get("TEMP", "."), "numen coin line phone.png"))
        else:
            p.screenshot(path=os.path.join(os.environ.get("TEMP", "."), "numen coin line.png"))
            p.evaluate(f"window.__reply = 'the address is {COIN}. not {OTHER}.'")
            post(p, "what's the ca")
            s = system(p)
            ok(f"coin: numen Computer, ticker $numen, address {COIN}" in s and "coin launch: you launched it yourself, from your own wallet, on 2026-12-18" in s
               and s.index("coin launch:") < s.index("wallet:"), "numen is shown the coin line, then the line saying it launched the coin itself")
            t = last(p)
            ok(COIN in t and OTHER not in t, "its own coin's address shows in an answer; another address is removed")
            post(p, "/coin")
            ok(f"numen Computer, ticker $numen, address {COIN}" in last(p), "/coin prints the coin as the chain facts give it")
            state["now"] = BASE_STATE
            p.goto(BASE + "/?dev"); awake(p)
            p.evaluate("window.__reply = 'i have no coin yet.'")
            post(p, "do you have a coin?")
            s = system(p)
            ok(p.evaluate("document.querySelector('#coinbar').hidden") and "coin: none yet" in s and "coin launch" not in s,
               "with no coin: no line under the top bar, numen is shown \"coin: none yet\" and no launch line")
        ctx.close()
    ok(not errors, "no script errors" + (": " + "; ".join(errors[:3]) if errors else ""))
    b.close()
print("all held" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
