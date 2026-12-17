"""Where the window sits after a visitor posts in the thread. The home page in a real headless browser with a
stand in for the model (it types a fixed answer word by word), so this takes seconds and needs no server and no chain:
the files come straight from site/web.

  py -3.11 site/tests/scroll.py [--phone]

Three cases, each must hold:
  1. the visitor has scrolled to the very end of the page and posts: the window is never pulled upward, and the
     answer ends in sight above the reply box
  2. the page was reloaded (the thread is restored, the window is at the top) and the visitor posts: the window goes
     down to the answer, in sight above the reply box
  3. the visitor scrolls up while a long answer is still being typed: the window stays where they put it
Exit code 0 only when all three held.
"""
import mimetypes, os, sys
from playwright.sync_api import sync_playwright

WEB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web"))
BASE = "http://localhost:8123"
PHONE = "--phone" in sys.argv
STATE = '{"version":1,"model":null,"carrier":{"address":"x"},"wallet":{"address":"x"}}'
STUB = r"""
export class Wllama {
  constructor() {} setCompat() {} isMultithread() { return true; }
  async loadModel() {} async exit() {}
  async createChatCompletion({ onData, abortSignal }) {
    await new Promise(r => setTimeout(r, 500));
    const words = (window.__reply || 'i am a file that happens to talk. the hash matched in this tab, so i am here.').split(' ');
    for (const w of words) {
      if (abortSignal.aborted) throw new Error('aborted');
      onData({ choices: [{ delta: { content: w + ' ' } }] });
      await new Promise(r => setTimeout(r, window.__gap || 25));
    }
  }
}
"""

def serve(route):
    path = route.request.url.split("?")[0][len(BASE):] or "/"
    if path == "/api/state": return route.fulfill(status=200, content_type="application/json", body=STATE)
    if path.startswith("/api/") or path == "/rpc": return route.fulfill(status=404, body="")
    if path == "/models/dev.gguf": return route.fulfill(status=200, content_type="application/octet-stream", body=b"numen stand in")
    if path == "/vendor/wllama/index.js": return route.fulfill(status=200, content_type="text/javascript", body=STUB)
    f = os.path.join(WEB, path.lstrip("/").replace("/", os.sep))
    if os.path.isdir(f): f = os.path.join(f, "index.html")
    if not os.path.isfile(f): return route.fulfill(status=404, body="")
    kind = "text/javascript" if f.endswith((".mjs", ".js")) else mimetypes.guess_type(f)[0] or "application/octet-stream"
    with open(f, "rb") as h: route.fulfill(status=200, content_type=kind, body=h.read())

# the last post against the reply box and the window: is the end of the answer in sight?
LOOK = """() => {
  const posts = [...document.querySelectorAll('#thread .post')], last = posts[posts.length - 1].getBoundingClientRect();
  const form = document.querySelector('#reply').getBoundingClientRect();
  return { y: Math.round(scrollY), lastTop: Math.round(last.top), lastBottom: Math.round(last.bottom), formTop: Math.round(form.top), h: innerHeight,
           seen: last.bottom <= form.top + 1 && last.bottom > 0 };
}"""
fails = []
def awake(p):
    p.wait_for_function("document.querySelector('#say') && !document.querySelector('#say').disabled", timeout=30_000)
    p.wait_for_function("!document.querySelector('.post.op .typing')", timeout=30_000)
def post(p, text):
    p.fill("#say", text); p.press("#say", "Enter")
def done(p):
    p.wait_for_function("document.querySelector('#post').textContent === 'Post' && !document.querySelector('#thread .typing')", timeout=30_000)
    p.wait_for_timeout(700)   # let a smooth scroll finish

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844} if PHONE else {"width": 1440, "height": 900})
    p = ctx.new_page(); p.route(BASE + "/**", serve)
    errors = []; p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(BASE + "/?dev"); awake(p)
    for i in range(8):
        post(p, f"message {i + 1}: what is the tab to you?"); done(p)

    # 1. at the very end of the page, then post
    p.evaluate("scrollTo(0, document.documentElement.scrollHeight)"); p.wait_for_timeout(300)
    before = p.evaluate(LOOK)
    p.evaluate("window.__low = scrollY; addEventListener('scroll', () => { window.__low = Math.min(window.__low, scrollY); })")
    post(p, "are you awake?"); done(p)
    after, low = p.evaluate(LOOK), p.evaluate("Math.round(window.__low)")
    print("1. posted from the end of the page:", "before", before, "after", after, "lowest scroll on the way", low)
    if low < before["y"] - 2: fails.append(f"1: the window was pulled up by {before['y'] - low} px after a post")
    if not after["seen"]: fails.append("1: the end of the answer is not in sight above the reply box")

    # 2. reload: the thread comes back, the window is at the top
    p.goto(BASE + "/?dev"); awake(p); p.wait_for_timeout(300)
    start = p.evaluate(LOOK)
    post(p, "and now?"); done(p)
    after = p.evaluate(LOOK)
    print("2. posted from the top after a reload:", "before", start, "after", after)
    if not after["seen"]: fails.append("2: the end of the answer is not in sight above the reply box")

    # 3. scroll up while a long answer is typed
    p.evaluate("window.__reply = Array(160).fill('pieces').join(' '); window.__gap = 30")
    post(p, "say a lot"); p.wait_for_timeout(1500)
    p.mouse.move(300, 300); p.mouse.wheel(0, -900); p.wait_for_timeout(400)
    up = p.evaluate("Math.round(scrollY)"); p.wait_for_timeout(1500)
    later = p.evaluate("Math.round(scrollY)"); done(p)
    print("3. scrolled up during an answer: at", up, "then", later)
    if abs(later - up) > 4: fails.append(f"3: the window moved by {later - up} px after the visitor scrolled up")

    if errors: fails.append("page errors: " + "; ".join(errors)[:300])
    b.close()
print("\n".join("FAIL " + f for f in fails) if fails else "all three held.")
sys.exit(1 if fails else 0)
