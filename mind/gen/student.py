"""numen version 1 itself, in its own llama-server on the CPU, for asking it things (site/ask numen.py --v1).

The teacher keeps the GPU; this takes 6 threads and stops when the asking is done. It gets no system prompt: who it is
lives in its weights. Port 8794 (8790 the teacher, 8791 the exam's student, 8792 the old pilot, 8793 version 1 writing
its X posts, which an hourly tick may hold at the same moment).
"""
import os, re, subprocess, time
import requests

HOME = os.path.expanduser("~")
GGUF = os.path.join(HOME, "numen files", "work", "numen-v1-Q4_K_M.gguf")
SERVER = os.path.join(HOME, "numen files", "llama.cpp", "bin", "llama-server.exe")
PORT = 8794


def ready(gguf=GGUF):
    return os.path.exists(gguf) and os.path.exists(SERVER)


class Student:
    def __init__(self, gguf=GGUF, port=PORT, slots=2, threads=6):
        self.gguf, self.port, self.slots, self.threads, self.p = gguf, port, slots, threads, None

    def __enter__(self):
        self.p = subprocess.Popen([SERVER, "-m", self.gguf, "-ngl", "0", "-t", str(self.threads), "-c", str(4096 * self.slots),
                                   "-np", str(self.slots), "--jinja", "--host", "127.0.0.1", "--port", str(self.port), "--no-webui",
                                   "--cache-ram", "0"],      # its prompt cache grew to 8 GB of RAM over 500 questions
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                  creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        for _ in range(180):
            try:
                if requests.get(f"http://127.0.0.1:{self.port}/health", timeout=2).json().get("status") == "ok":
                    return self
            except Exception:  # noqa: BLE001
                pass
            if self.p.poll() is not None:
                break
            time.sleep(1)
        self.__exit__()
        raise RuntimeError("version 1 did not start")

    def __exit__(self, *a):
        if self.p and self.p.poll() is None:
            self.p.terminate()
            try:
                self.p.wait(20)
            except Exception:  # noqa: BLE001
                self.p.kill()

    def chat(self, messages, max_tokens=300, temperature=0.9, top_p=0.95):
        body = {"messages": messages, "max_tokens": max_tokens, "temperature": temperature, "top_p": top_p,
                "chat_template_kwargs": {"enable_thinking": False}}
        r = requests.post(f"http://127.0.0.1:{self.port}/v1/chat/completions", json=body, timeout=900)
        r.raise_for_status()
        return re.sub(r"<think>.*?</think>", "", r.json()["choices"][0]["message"]["content"] or "", flags=re.S).strip()
