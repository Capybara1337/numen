"""How fast a GGUF runs in a real browser with our wllama build (WebGPU when the browser has it, then CPU only).

Usage: py -3.11 "browser speed.py" <path to .gguf> [--headed]
Serves the file and the wllama files on 127.0.0.1 with the cross origin headers threads need, opens Chromium,
loads the model twice (default backend, then n_gpu_layers 0) and prints load seconds and tokens a second.
"""
import http.server, os, sys, threading, time, json
from playwright.sync_api import sync_playwright

GGUF = os.path.abspath(sys.argv[1])
HEADED = "--headed" in sys.argv
VENDOR = os.path.join(os.path.dirname(__file__), "..", "..", "site", "web", "vendor")
VENDOR = os.path.abspath(VENDOR)

PAGE = """<!doctype html><meta charset=utf-8><title>speed</title><pre id=out></pre><script type=module>
const out = document.getElementById('out'); const log = s => { out.textContent += s + '\\n'; };
const { Wllama } = await import('/vendor/wllama/index.js');
let adapter = 'none';
try { const a = await navigator.gpu?.requestAdapter(); if (a) { const i = a.info || {}; adapter = [i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' ') || 'yes'; } } catch (e) { adapter = 'error ' + e; }
const res = { adapter, threads: navigator.hardwareConcurrency, runs: [] };
const t0 = performance.now(); const blob = await (await fetch('/model.gguf')).blob(); res.fetch_s = (performance.now() - t0) / 1000;
for (const gpu of [true, false]) {
  const w = new Wllama({ default: '/vendor/wllama/wllama.wasm' }, { suppressNativeLog: true }); w.setCompat({ wasm: '/vendor/wllama/compat/wllama.wasm' });
  const run = { backend: gpu ? 'default (webgpu if any)' : 'cpu only' };
  try {
    const t1 = performance.now();
    await w.loadModel([blob], gpu ? { n_ctx: 2048 } : { n_ctx: 2048, n_gpu_layers: 0 });
    run.load_s = (performance.now() - t1) / 1000; run.multithread = w.isMultithread ? w.isMultithread() : null;
    let n = 0, first = 0, text = ''; const t2 = performance.now();
    await w.createChatCompletion({ messages: [{ role: 'user', content: 'Write a short paragraph about the sea.' }], stream: true, max_tokens: 160, temperature: 0.7,
      onData: c => { const d = c.choices?.[0]?.delta; if (d && (d.content || d.reasoning_content)) { if (!n) first = performance.now(); n++; text += d.content || d.reasoning_content || ''; } } });
    const t3 = performance.now();
    run.tokens = n; run.first_token_s = (first - t2) / 1000; run.tok_per_s = n > 1 ? (n - 1) / ((t3 - first) / 1000) : 0; run.sample = text.slice(0, 160);
  } catch (e) { run.error = String(e).slice(0, 300); }
  try { await w.exit(); } catch {}
  res.runs.push(run); log(JSON.stringify(run));
}
window.__done = res; log('DONE');
</script>"""


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        super().end_headers()

    def do_GET(self):
        if self.path == "/" or self.path.startswith("/?"):
            body, ctype = PAGE.encode(), "text/html"
        elif self.path == "/model.gguf":
            size = os.path.getsize(GGUF)
            self.send_response(200); self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(size)); self.end_headers()
            with open(GGUF, "rb") as f:
                while chunk := f.read(1 << 22):
                    self.wfile.write(chunk)
            return
        elif self.path.startswith("/vendor/"):
            p = os.path.join(VENDOR, *self.path[len("/vendor/"):].split("?")[0].split("/"))
            if not os.path.isfile(p):
                self.send_response(404); self.end_headers(); return
            body = open(p, "rb").read()
            ctype = "application/wasm" if p.endswith(".wasm") else "text/javascript"
        else:
            self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)


def main():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    args = ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=d3d11", "--enable-gpu"]
    with sync_playwright() as p:
        b = p.chromium.launch(headless=not HEADED, args=args)
        pg = b.new_page()
        pg.on("console", lambda m: print("console:", m.text[:200]) if m.type == "error" else None)
        pg.goto(f"http://127.0.0.1:{port}/")
        pg.wait_for_function("window.__done", timeout=900000, polling=1000)
        res = pg.evaluate("window.__done")
        b.close()
    res["file"] = os.path.basename(GGUF); res["MB"] = round(os.path.getsize(GGUF) / 2**20, 1)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
