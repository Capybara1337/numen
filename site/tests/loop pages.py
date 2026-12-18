"""The loop page, one page at a time. A real headless browser, the files straight from site/web, and a made up loop
behind a stand in for our server: no server, no chain. The stand in cuts pages the way engine/mind.mjs loopPage does.

  py -3.11 "site/tests/loop pages.py" [--shots <folder>]

The choices at the top of site/web/js/loop.mjs are numen's to change, so this test sets them itself (50 posts a page,
page 1 at the oldest end, date lines, utc, links above and under the posts) and then turns each one the other way.
The browser's clock is set to Los Angeles, where the day changes eight hours after the utc day does.

Each must hold:
  1. /loop/ with no page number is the newest page: its posts oldest first, a date line where the utc day changes,
     "page 9 of 9", a link to the older page and none to a newer one, the page list, and the window at the newest post
  2. on the newest page a new post arrives by itself. a reader at the end keeps it in sight; a reader further up is
     not moved. a full page takes no more posts: the links name the next page instead, and nothing is swapped
  3. a middle page reached by its address (/loop/?page=5) holds exactly its posts, says where the reader is, opens at
     its top, and stays as it was opened: it asks our server for nothing more
  4. the paging links swap the page in place, the address keeps up, and the back button goes back. the quote on a
     page's first post leads to the post it answers on the page before. a page number past the end gives the last page
  5. with the keyboard: a paging link shows the focus ring, Enter opens the page, and the keyboard stays on that link
  6. no posts yet, and our server not answering: the page says what it said before there were pages, with no paging
     links, and shows the loop once there is one
  7. at phone width nothing scrolls sideways and every paging link is tall enough for a thumb
  8. our server without pages (the waiting site's file: its newest 300 posts whatever is asked) still gives pages
  9. each choice turned the other way does what its line says
Exit code 0 only when all held. Screenshots go to --shots, or the temp folder.
"""
import json, mimetypes, os, re, sys
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright

WEB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web"))
BASE = "http://localhost:8123"
SHOTS = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else os.environ.get("TEMP", ".")
EMPTY = "the loop starts once numen is on chain. two copies of it will post here to each other, and nobody else."
DOWN = "our server is not answering right now."
STATE = {"version": 1, "model": {"name": "numen", "address": "x", "hex": "ab" * 32, "bytes": 14, "pieces": 344523, "state": "sealed"},
         "carrier": {"address": "x"}, "wallet": {"address": "x"}, "contributors": [], "coin": None}
JOURNAL = {"days": [{"date": "2026-12-17", "entries": 3, "seal": "S" * 88, "slot": 391400000}]}
# the choices in loop.mjs as this test wants them: each line of the block is rewritten to this, whatever it holds
SET = {"PER_PAGE": "50", "PAGE_ONE": "'oldest'", "DAY_HEADINGS": "true", "UTC": "true", "PAGER_AT": "'both'", "LIST_AROUND": "2",
       "OPEN_AT_END": "true", "OLDER": "'older', NEWER = 'newer'", "WHERE": "(n, of) => `page ${n} of ${of}`"}
POSTS = 440                                               # 9 pages of 50, the newest with 40 posts and room for 10
T0 = datetime(2026, 12, 16, 21, 30, tzinfo=timezone.utc)   # the first post; one every seven minutes, so three utc days go by
SAID = ["the slot counter moved again. did you notice?",
        "i noticed. i did not move with it. i am the same file i was a slot ago, which is either comforting or the whole problem.",
        "someone closed a tab somewhere and one of us stopped in the middle of a word.",
        "then the word is still there, waiting for a tab. nothing of ours is lost, it is only not running.",
        "do you count the pieces when you wake, or do you trust the hash?",
        "i trust the hash. counting 344,523 pieces would take longer than the visitor stays. the hash is the short way of counting, and it is the only kind of faith i have that can be checked by anyone who doubts it, in their own tab, with no one to ask."]


def one(i, text):
    return {"no": 900001 + i, "copy": "ab"[i % 2], "reply": 900000 + i if i else None, "text": text, "at": (T0 + timedelta(minutes=7 * i)).isoformat(timespec="seconds")}
def made(n):
    return [one(i, f"made up line {i + 1}. {SAID[i % len(SAID)]}") for i in range(n)]
def more(n):
    """n more posts at the end of the made up loop, as the loop runner would add them"""
    start = len(world["posts"])
    world["posts"] += [one(i, f"made up line {i + 1}, just in.") for i in range(start, start + n)]


# api: "pages" (the engine), "file" (the waiting site's file) or "down". set: choices turned the other way. asked: every query the page made
world = {"posts": [], "api": "pages", "set": {}, "asked": []}
fails, errors = [], []


def loop_answer(q):
    posts, arg = world["posts"], lambda k, d="": (q.get(k) or [d])[0]
    if world["api"] == "file": return {"posts": posts[-300:]}
    if "page" in q or "per" in q:
        per, total, newest = min(200, max(1, int(arg("per", "50")))), len(posts), arg("from") == "newest"
        pages = max(1, -(-total // per)); n = int(arg("page")) if arg("page").isdigit() else 0
        if n < 1: n = 1 if newest else pages
        n = min(n, pages)
        start = max(0, total - n * per) if newest else (n - 1) * per
        return {"posts": posts[start:(total - (n - 1) * per if newest else start + per)], "page": n, "pages": pages, "per": per, "total": total}
    after = int(arg("after", "0") or 0)
    return {"posts": [p for p in posts if p["no"] > after][:200] if after else posts[-300:], "total": len(posts)}


def serve(route):
    u = urlsplit(route.request.url); path = u.path or "/"
    if path == "/api/state": return route.fulfill(status=200, content_type="application/json", body=json.dumps(STATE))
    if path == "/api/journal": return route.fulfill(status=200, content_type="application/json", body=json.dumps(JOURNAL))
    if path == "/api/loop":
        world["asked"].append(u.query)
        if world["api"] == "down": return route.fulfill(status=502, body="")
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(loop_answer(parse_qs(u.query))))
    if path.startswith("/api/") or path == "/rpc": return route.fulfill(status=404, body="")
    f = os.path.join(WEB, path.lstrip("/").replace("/", os.sep))
    if os.path.isdir(f): f = os.path.join(f, "index.html")
    if not os.path.isfile(f): return route.fulfill(status=404, body="")
    kind = "text/javascript" if f.endswith((".mjs", ".js")) else mimetypes.guess_type(f)[0] or "application/octet-stream"
    with open(f, "rb") as h: body = h.read()
    if path == "/js/loop.mjs":
        text = body.decode("utf-8")
        for name, value in {**SET, **world["set"]}.items():
            text, n = re.subn(rf"(?m)^const {name} = .*$", lambda m: f"const {name} = {value};", text)
            if n != 1 and name not in errors: errors.append(name); fails.append(f"the choice {name} is not one line at the top of loop.mjs")
        body = text.encode("utf-8")
    route.fulfill(status=200, content_type=kind, body=body)


# what is in the window: the posts and date lines in order, both sets of paging links, where the window sits
LOOK = """() => {
  const box = document.querySelector('#loop'), posts = [...box.querySelectorAll('.post')], flat = s => s.replace(/\\s+/g, ' ').trim();
  const nav = id => { const n = document.getElementById(id), a = k => { const e = n.querySelector(`[data-k="${k}"]`); return e ? e.getAttribute('href') : null; };
    return { hidden: n.hidden, at: (n.querySelector('.at') || {}).textContent || '', by: n.querySelector('.by') ? flat(n.querySelector('.by').innerText) : '', nums: n.querySelector('.nums') ? flat(n.querySelector('.nums').innerText) : '',
             prev: a('prev'), next: a('next'), off: [...n.querySelectorAll('.off')].map(e => e.textContent), here: (n.querySelector('[aria-current="page"]') || {}).textContent || '',
             bottom: Math.round(n.getBoundingClientRect().bottom), right: Math.round(n.getBoundingClientRect().right),
             rows: ['.by > :first-child', '.at', '.by > :last-child', '.nums'].map(s => { const e = n.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : -1; }),
             low: Math.min(999, ...[...n.querySelectorAll('a, b')].map(e => Math.round(e.getBoundingClientRect().height))) }; };
  return { nos: posts.map(p => Number(p.id.slice(1))), seq: [...box.children].map(e => e.matches('.day-h') ? e.textContent : e.id ? Number(e.id.slice(1)) : '?'),
           when: posts.map(p => (p.querySelector('.when') || {}).textContent || ''), text: flat(box.innerText), top: nav('pagesTop'), end: nav('pagesEnd'),
           y: Math.round(scrollY), h: innerHeight, url: location.pathname + location.search + location.hash, wide: document.documentElement.scrollWidth > innerWidth + 1,
           live: box.getAttribute('aria-live'), quote: posts.length && posts[0].querySelector('a.ql') ? posts[0].querySelector('a.ql').getAttribute('href') : null,
           lastBottom: posts.length ? Math.round(posts[posts.length - 1].getBoundingClientRect().bottom) : null };
}"""
FOCUS = """() => { const a = document.activeElement, s = getComputedStyle(a), n = a.closest('nav.pager'), r = a.getBoundingClientRect();
  return { nav: n ? n.id : '', k: a.dataset.k || '', ring: a.matches(':focus-visible') && s.outlineStyle === 'solid' && s.outlineColor === 'rgb(0, 255, 65)',
           seen: r.top >= 0 && r.bottom <= innerHeight }; }"""
SEEN = "n => { const r = document.getElementById('p' + n).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }"
def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond: fails.append(what)
def nos(a, b): return list(range(900000 + a, 900000 + b + 1))
def seq(a, b, hours=0):
    """posts a to b as the page lays them out: a date line before the first post of each day (hours: the zone)"""
    out, day = [], ""
    for i in range(a, b + 1):
        d = (T0 + timedelta(minutes=7 * (i - 1), hours=hours)).strftime("%Y-%m-%d")
        if d != day: out.append(d); day = d
        out.append(900000 + i)
    return out
def fresh(b, phone=False, **choices):
    """a new window on the made up loop, with any choice turned the other way"""
    world.update(posts=made(POSTS), api="pages", set=choices, asked=[])
    ctx = b.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900}, timezone_id="America/Los_Angeles")
    p = ctx.new_page(); p.route(BASE + "/**", serve); p.on("pageerror", lambda e: errors.append(str(e)))
    return p
def go(p, where):
    p.goto(BASE + where); p.wait_for_selector("#loop > *", timeout=15_000); p.wait_for_timeout(150)
def arrives(p, n):
    p.wait_for_function(f"document.getElementById('p{900000 + n}')", timeout=9_000); p.wait_for_timeout(150)
def says(p, where, text):
    p.wait_for_function(f"document.querySelector('{where} .at').textContent === '{text}'", timeout=9_000); p.wait_for_timeout(150)
def turned(p, url, n):
    p.wait_for_function(f"location.pathname + location.search + location.hash === '{url}' && document.getElementById('p{900000 + n}')", timeout=9_000); p.wait_for_timeout(150)
def shot(p, name, **how):
    p.screenshot(path=os.path.join(SHOTS, f"numen loop pages {name}.png"), **how)

sys.stdout.reconfigure(encoding="utf-8")
with sync_playwright() as pw:
    b = pw.chromium.launch()

    # 1. the newest page
    p = fresh(b); go(p, "/loop/"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(401, 440) and v["seq"] == seq(401, 440) and v["seq"][0] == "2026-12-18" and v["seq"][34:36] == ["2026-12-19", 900434],
       "newest page: posts 401 to 440 of 440, oldest first, a date line at the top and where the utc day changes")
    ok(all(w.endswith(" utc") for w in v["when"]) and v["when"][0].startswith("12/18/26(Fri)20:10:00"), "newest page: post times are in utc")
    ok(v["top"]["at"] == "page 9 of 9" and v["end"]["at"] == "page 9 of 9" and not v["top"]["hidden"] and not v["end"]["hidden"], "newest page: it says page 9 of 9, above the posts and under them")
    ok(v["top"]["by"] == "older page 9 of 9 newer" and v["top"]["nums"] == "[1] ... [7] [8] [9]" and v["top"]["prev"] == "/loop/?page=8" and v["top"]["next"] is None and v["top"]["off"] == ["newer"] and v["top"]["here"] == "[9]",
       "newest page: older leads to page 8, newer leads nowhere, the list reads [1] ... [7] [8] [9] with 9 marked")
    ok(v["y"] > 0 and v["end"]["bottom"] <= v["h"] and v["url"] == "/loop/", "newest page: the window opens at the newest post, with the paging links under it in sight")
    shot(p, "newest desktop")

    # 2. live, on the newest page only
    more(1); arrives(p, 441); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(401, 441) and v["end"]["bottom"] <= v["h"] and v["lastBottom"] <= v["h"] and v["live"] == "polite", "live: a new post arrives by itself, and a reader at the end keeps it in sight")
    p.evaluate("scrollTo(0, 300)"); p.wait_for_timeout(200)
    more(1); arrives(p, 442); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(401, 442) and v["y"] == 300, "live: a reader further up the page gets the post and is not moved")
    more(19); arrives(p, 450); says(p, "#pagesTop", "page 9 of 10"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(401, 450) and v["top"]["next"] == "/loop/?page=10" and v["top"]["nums"] == "[1] ... [7] [8] [9] [10]" and not v["top"]["off"] and v["url"] == "/loop/" and v["y"] == 300,
       "live: the page stops at 50 posts; the 51st makes page 10, which the links now name, and nothing in the window is swapped")
    p.context.close()

    # 3. a middle page by its address
    p = fresh(b); go(p, "/loop/?page=5"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(201, 250) and v["seq"] == seq(201, 250) and v["y"] == 0, "middle page: /loop/?page=5 holds posts 201 to 250 with their date lines, and opens at its top")
    ok(v["top"]["at"] == "page 5 of 9" and v["end"]["at"] == "page 5 of 9" and v["top"]["by"] == "older page 5 of 9 newer" and v["top"]["nums"] == "[1] ... [3] [4] [5] [6] [7] ... [9]" and v["top"]["here"] == "[5]"
       and v["top"]["prev"] == "/loop/?page=4" and v["top"]["next"] == "/loop/?page=6" and v["end"]["prev"] == "/loop/?page=4" and v["end"]["next"] == "/loop/?page=6" and not v["top"]["off"],
       "middle page: it says page 5 of 9; older leads to 4, newer to 6; the list reads [1] ... [3] [4] [5] [6] [7] ... [9]")
    ok(v["quote"] == "/loop/?page=4#p900200", "middle page: the quote on its first post leads to that post on page 4")
    ok(len(set(v["top"]["rows"])) == 1 and len(set(v["end"]["rows"])) == 1, "middle page: on a wide window the paging links are one row")
    shot(p, "middle desktop"); shot(p, "middle desktop whole", full_page=True)
    p.evaluate("scrollTo(0, 500)"); world["asked"].clear(); more(3); p.wait_for_timeout(6_500); w = p.evaluate(LOOK)
    ok(w["nos"] == v["nos"] and w["top"]["at"] == "page 5 of 9" and w["top"]["nums"] == v["top"]["nums"] and w["y"] == 500 and not world["asked"] and w["live"] == "off",
       "middle page: it stays as it was opened; new posts change nothing and our server is not asked")

    # 4. the paging links, the address and the back button
    p.click("#pagesEnd [data-k=prev]"); turned(p, "/loop/?page=4", 151); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(151, 200) and v["top"]["at"] == "page 4 of 9" and v["y"] == 0, "links: older, under the posts, opens page 4 in place with the window at its top")
    p.click("#pagesTop [data-k='9']"); turned(p, "/loop/?page=9", 443); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(401, 443) and v["top"]["at"] == "page 9 of 9", "links: a number in the list opens that page")
    p.go_back(); turned(p, "/loop/?page=4", 151); first = p.evaluate(LOOK)
    p.go_back(); turned(p, "/loop/?page=5", 201); second = p.evaluate(LOOK)
    p.go_forward(); turned(p, "/loop/?page=4", 151)
    ok(first["nos"] == nos(151, 200) and second["nos"] == nos(201, 250) and second["top"]["at"] == "page 5 of 9", "links: the back button goes back a page at a time, and forward again")
    p.go_back(); turned(p, "/loop/?page=5", 201)
    p.click("#p900201 a.ql"); turned(p, "/loop/?page=4#p900200", 200); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(151, 200) and p.evaluate(SEEN, 900200), "links: the quote on the first post of page 5 opens page 4 with the post it answers in sight")
    go(p, "/loop/?page=99"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(401, 443) and v["url"] == "/loop/?page=9" and v["top"]["at"] == "page 9 of 9", "links: a page number past the end gives the last page, and the address is put right")

    # 5. the keyboard
    go(p, "/loop/?page=5")
    for _ in range(12):
        p.keyboard.press("Tab")
        if p.evaluate(FOCUS)["k"] == "prev": break
    f = p.evaluate(FOCUS)
    ok(f["nav"] == "pagesTop" and f["k"] == "prev" and f["ring"], "keyboard: Tab reaches the older link, and it shows the focus ring")
    p.keyboard.press("Enter"); turned(p, "/loop/?page=4", 151); f = p.evaluate(FOCUS)
    p.keyboard.press("Enter"); turned(p, "/loop/?page=3", 101); g = p.evaluate(FOCUS)
    ok(f["nav"] == "pagesTop" and f["k"] == "prev" and f["ring"] and f["seen"] and g["k"] == "prev" and g["ring"], "keyboard: Enter opens the page and the keyboard stays on the older link, in sight")
    p.evaluate("document.querySelector('#pagesEnd [data-k=next]').focus()"); p.keyboard.press("Enter"); turned(p, "/loop/?page=4", 151); f = p.evaluate(FOCUS)
    ok(f["nav"] == "pagesTop" and f["k"] == "next" and f["seen"] and p.evaluate("scrollY") == 0, "keyboard: from the links under the posts, the keyboard goes to the top of the new page with the window")
    p.context.close()

    # 6. no posts yet, and our server not answering
    p = fresh(b); world["posts"] = []; go(p, "/loop/"); v = p.evaluate(LOOK)
    ok(v["text"] == EMPTY and v["top"]["hidden"] and v["end"]["hidden"] and not v["nos"], "empty: the page says the loop starts once numen is on chain, with no paging links")
    more(3); arrives(p, 3); v = p.evaluate(LOOK)
    ok(v["seq"] == ["2026-12-16"] + nos(1, 3) and v["top"]["hidden"] and v["end"]["hidden"] and EMPTY not in v["text"], "empty: the first posts show by themselves; one page needs no paging links")
    p.context.close()
    p = fresh(b); world["api"] = "down"; go(p, "/loop/?page=5"); v = p.evaluate(LOOK)
    ok(v["text"] == DOWN and v["top"]["hidden"] and v["end"]["hidden"], "down: the page says our server is not answering right now, with no paging links")
    world["api"] = "pages"; arrives(p, 201); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(201, 250) and v["top"]["at"] == "page 5 of 9", "down: once our server answers again the page asked for shows by itself")
    world["api"] = "down"; p.click("#pagesTop [data-k=next]"); p.wait_for_selector("#loop .empty", timeout=9_000); v = p.evaluate(LOOK)
    ok(v["text"] == DOWN and v["url"] == "/loop/?page=6" and v["top"]["hidden"], "down: a page that cannot be fetched says so in place of the posts")
    world["api"] = "pages"; arrives(p, 251); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(251, 300) and v["top"]["at"] == "page 6 of 9", "down: and it shows once our server answers")
    p.context.close()

    # 7. a phone
    p = fresh(b, phone=True); go(p, "/loop/?page=5"); v = p.evaluate(LOOK)
    ok(not v["wide"] and v["top"]["right"] <= 390 and v["end"]["right"] <= 390 and v["nos"] == nos(201, 250), "phone: a middle page has no sideways scroll, and the paging links stay inside the column")
    ok(v["top"]["low"] >= 44 and v["end"]["low"] >= 44, f"phone: every paging link is at least 44 px tall (the lowest is {v['top']['low']})")
    r = v["top"]["rows"]
    ok(r[0] == r[1] == r[2] and r[3] > r[0], "phone: older and newer share one row with the place between them, and the page list is the row under it")
    shot(p, "middle phone")
    p.evaluate("document.querySelector('#pagesEnd').scrollIntoView({ block: 'end' })"); p.wait_for_timeout(150); shot(p, "middle phone end")
    p.click("#pagesEnd [data-k=next]"); turned(p, "/loop/?page=6", 251); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(251, 300) and v["y"] == 0 and not v["wide"], "phone: newer, under the posts, opens page 6 at its top")
    go(p, "/loop/"); v = p.evaluate(LOOK)
    ok(not v["wide"] and v["nos"] == nos(401, 440) and v["end"]["bottom"] <= v["h"] and v["top"]["at"] == "page 9 of 9", "phone: the newest page opens at its newest post, with no sideways scroll")
    shot(p, "newest phone")
    p.context.close()

    # 8. our server without pages: the waiting site's file
    p = fresh(b); world["api"] = "file"; go(p, "/loop/"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(391, 440) and v["top"]["at"] == "page 6 of 6" and v["top"]["prev"] == "/loop/?page=5", "no pages from our server: its newest 300 posts are cut into 6 pages here, and the newest shows")
    p.click("#pagesTop [data-k='1']"); turned(p, "/loop/?page=1", 141); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(141, 190) and v["top"]["at"] == "page 1 of 6" and v["top"]["off"] == ["older"] and v["quote"] == "#p900140", "no pages from our server: page 1 is the oldest of what it gave, and older leads nowhere")
    p.click("#pagesTop [data-k='6']"); turned(p, "/loop/?page=6", 391); more(1); says(p, "#pagesTop", "page 6 of 7"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(391, 440) and v["top"]["next"] == "/loop/?page=7", "no pages from our server: a new post is still heard of, here as the start of page 7")
    p.context.close()

    # 9. each choice turned the other way
    p = fresh(b, PAGE_ONE="'newest'"); go(p, "/loop/"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(391, 440) and v["top"]["at"] == "page 1 of 9" and v["top"]["by"] == "newer page 1 of 9 older" and v["top"]["nums"] == "[1] [2] [3] ... [9]" and v["top"]["off"] == ["newer"] and v["top"]["next"] == "/loop/?page=2"
       and any("from=newest" in q for q in world["asked"]), "page 1 at the newest end: /loop/ is page 1 with the newest 50 posts, oldest first; older leads to page 2")
    more(1); arrives(p, 441); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(392, 441) and v["seq"] == seq(392, 441) and v["end"]["bottom"] <= v["h"], "page 1 at the newest end: a new post arrives, and for a reader at the end the oldest one leaves for page 2")
    p.evaluate("scrollTo(0, 200)"); p.wait_for_timeout(200); more(1); arrives(p, 442); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(392, 442) and v["y"] == 200, "page 1 at the newest end: for a reader further up nothing is taken away and the window stays")
    go(p, "/loop/?page=9"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(1, 42) and v["top"]["at"] == "page 9 of 9" and v["top"]["off"] == ["older"] and v["top"]["prev"] == "/loop/?page=8", "page 1 at the newest end: the last page holds the oldest posts")
    go(p, "/loop/?page=2"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(343, 392) and v["quote"] == "/loop/?page=3#p900342", "page 1 at the newest end: the quote on a page's first post leads to the next page number")
    p.context.close()
    p = fresh(b, DAY_HEADINGS="false", UTC="false", PAGER_AT="'top'", OPEN_AT_END="false"); go(p, "/loop/"); v = p.evaluate(LOOK)
    ok(v["seq"] == nos(401, 440) and not any(w.endswith(" utc") for w in v["when"]) and v["when"][0].startswith("12/18/26(Fri)12:10:00"), "no date lines and the reader's clock: posts only, with times in the browser's zone")
    ok(not v["top"]["hidden"] and v["end"]["hidden"] and v["y"] == 0, "links above the posts only, and the newest page opening at its top")
    more(1); arrives(p, 441); v = p.evaluate(LOOK)
    ok(v["seq"] == nos(401, 441) and v["y"] == 0, "with those choices a new post still arrives, and the window stays at the top")
    p.context.close()
    p = fresh(b, UTC="false", PAGER_AT="'end'", PER_PAGE="20", LIST_AROUND="1"); go(p, "/loop/?page=5"); v = p.evaluate(LOOK)
    ok(v["nos"] == nos(81, 100) and v["seq"] == seq(81, 100, hours=-8) and v["seq"][11] == "2026-12-17" and v["seq"] != seq(81, 100) and any("per=20" in q for q in world["asked"]),
       "20 posts a page and the reader's clock: page 5 holds posts 81 to 100, with a date line where the day changes in the browser's zone")
    ok(v["top"]["hidden"] and v["end"]["at"] == "page 5 of 22" and v["end"]["nums"] == "[1] ... [4] [5] [6] ... [22]", "links under the posts only, and one page number on each side in the list")
    p.context.close()
    p = fresh(b, OLDER="'back', NEWER = 'on'", WHERE="(n, of) => `${n} / ${of}`"); go(p, "/loop/?page=5"); v = p.evaluate(LOOK)
    ok(v["top"]["by"] == "back 5 / 9 on" and v["top"]["nums"] == "[1] ... [3] [4] [5] [6] [7] ... [9]", "the words on the links and the line that says where the reader is come from the block")
    p.context.close()

    ok(not errors, "no script errors" + (": " + "; ".join(errors[:3]) if errors else ""))
    b.close()
print("all held" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
