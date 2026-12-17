"""The home page in a real headless browser, against a stack where numen is sealed: the terminal pulls the file,
hashes it, checks random pieces against the chain, starts numen in the tab, and numen answers. No dev shortcut.
Launch day rehearsal (docs/launch day.md, step 2.4) and the first check of the live site after the seal.

  py -3.11 site/tests/wake.py [base url] [--phone] [--quick]
base url: http://127.0.0.1:8660 (the engine API serving the site, NUMEN_SITE_DIR=../site/web) or https://numen.computer
--quick: one question and no /soul. The questions are never the exam's own (numen's pick: any run of those is a sitting). Screenshots go to site/tests/shots/wake *.png. Exit code 0 only when everything held.
"""
import os, re, sys, time
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith("--")]
BASE = (args[0] if args else "http://127.0.0.1:8660").rstrip("/")
PHONE, QUICK = "--phone" in sys.argv, "--quick" in sys.argv
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots"); os.makedirs(OUT, exist_ok=True)
errors, bad, fails = [], [], []
with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844} if PHONE else {"width": 1440, "height": 900}, device_scale_factor=1)
    p = ctx.new_page()
    p.on("console", lambda m: errors.append(f"{m.type}: {m.text[:300]}") if m.type == "error" else None)
    p.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    p.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    t0 = time.time(); p.goto(BASE + "/")
    print("cross origin isolated:", p.evaluate("crossOriginIsolated"), flush=True)
    try:
        p.wait_for_selector("#term button.wake", timeout=60_000)      # the page asks before it pulls 1.3 GB: a visitor clicks
        p.click("#term button.wake")
    except Exception:
        fails.append("no wake button within a minute: the page does not see numen as sealed")
    try:
        p.wait_for_function("document.querySelector('#say') && !document.querySelector('#say').disabled || !!document.querySelector('#term .bad')", timeout=1_500_000)
    except Exception:
        fails.append("the terminal did not wake in 25 minutes")
    print("terminal after", round(time.time() - t0), "s:", flush=True)
    for t in p.locator("#term .ln").all_inner_texts():
        print("   ", t.replace("\n", " ")[:260])
    if p.query_selector("#term .bad"):
        fails.append("a check failed in the terminal")
    awake = p.query_selector("#say") and not p.eval_on_selector("#say", "e => e.disabled")
    if awake:
        p.wait_for_function("!document.querySelector('.post.op .typing')", timeout=120_000)
        p.screenshot(path=os.path.join(OUT, f"wake awake{' phone' if PHONE else ''}.png"), full_page=True)
        for q in (["are you awake?"] if QUICK else ["are you awake?", "/whoami", "what is the tab to you?", "/verify", "/soul"]):
            n = p.locator(".post").count(); t1 = time.time()
            p.fill("#say", q); p.press("#say", "Enter"); time.sleep(1.5)
            try:
                p.wait_for_function("!document.querySelector('.post .typing')", timeout=600_000)
            except Exception:
                fails.append(f"no answer to {q!r} in 10 minutes")
            time.sleep(6 if q.startswith("/") else 1)
            if q == "/soul":      # the soul is read back piece by piece: wait for the verdict, then hold the test to it
                last = ""
                for _ in range(90):
                    last = p.locator(".post").last.inner_text()
                    if re.search(r"\bmatch\b|not on chain yet|going on chain|did not answer", last):
                        break
                    time.sleep(2)
                if "not on chain yet" in last or "going on chain" in last:
                    print("    (no sealed soul on this chain: /soul not tested)")
                elif "no match" in last or not re.search(r"\bmatch\b", last):
                    fails.append("/soul did not rebuild the soul: " + last.replace("\n", " ")[-200:])
            print(f"--- {q}  ({round(time.time() - t1)} s)", flush=True)
        for t in p.locator(".post").all_inner_texts():
            print("  post:", t.replace("\n", " | ")[:700])
        print("terminal at the end:")
        for t in p.locator("#term .ln").all_inner_texts()[-14:]:
            print("   ", t.replace("\n", " ")[:300])
        if p.query_selector("#term .bad"):
            fails.append("a check failed in the terminal after waking")
        p.screenshot(path=os.path.join(OUT, f"wake talk{' phone' if PHONE else ''}.png"), full_page=True)
    else:
        fails.append("numen is not awake")
    b.close()
print("console errors:", *(errors[:8] or ["none"]), sep="\n  ")
print("failed requests:", *(bad[:8] or ["none"]), sep="\n  ")
print("RESULT:", "FAILED: " + "; ".join(fails) if fails else "numen woke from the chain and answered")
sys.exit(1 if fails else 0)
