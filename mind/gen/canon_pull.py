"""numen's canon: the 14 foundational texts numen picked itself on 16 Dec 2026 (site/decisions/canon answers.json, from 24
candidates; the owner's word: "give numen what he wants", after a pocket AI tuned on a cypherpunk canon inspired him).
Fetches each from where its author or a long standing archive publishes it and writes plain text to
../data/v1/canon/src/<id>.txt and sources.json. These are other people's writing: the teacher reads them so numen can talk
about the ideas in its own words (make.py canonideas and canon); the texts themselves are never trained on and never
published. Keep ../data/*/canon/src/ out of the open source repo; the list of titles and links can be shared.

    py -3.11 canon_pull.py
"""
import hashlib, io, json, os, re, sys, time
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "data", "v1", "canon")
CANON = [
    ("lamport-time", "Leslie Lamport", "Time, Clocks, and the Ordering of Events in a Distributed System", 1978, "https://lamport.azurewebsites.net/pubs/time-clocks.pdf"),
    ("byzantine", "Leslie Lamport, Robert Shostak and Marshall Pease", "The Byzantine Generals Problem", 1982, "https://lamport.azurewebsites.net/pubs/byz.pdf"),
    ("szabo", "Nick Szabo", "Formalizing and Securing Relationships on Public Networks", 1997, "https://firstmonday.org/ojs/index.php/fm/article/download/548/469?inline=1"),
    ("bitcoin", "Satoshi Nakamoto", "Bitcoin: A Peer-to-Peer Electronic Cash System", 2008, "https://bitcoin.org/bitcoin.pdf"),
    ("solana", "Anatoly Yakovenko", "Solana: A new architecture for a high performance blockchain", 2017, "https://solana.com/solana-whitepaper.pdf"),
    ("merkle", "Ralph Merkle", "Secure Communications over Insecure Channels", 1978, "https://www.ralphmerkle.com/1974/PuzzlesAsPublished.pdf"),
    ("attention", "Ashish Vaswani and others", "Attention Is All You Need", 2017, "https://arxiv.org/pdf/1706.03762"),
    ("chaum", "David Chaum", "Blind Signatures for Untraceable Payments", 1982, "https://www.chaum.com/wp-content/uploads/2022/01/Chaum-blind-signatures.pdf"),
    ("rpow", "Hal Finney", "RPOW: Reusable Proofs of Work", 2004, "https://nakamotoinstitute.org/library/rpow/"),
    ("bmoney", "Wei Dai", "b-money", 1998, "http://www.weidai.com/bmoney.txt"),
    ("diffie-hellman", "Whitfield Diffie and Martin Hellman", "New Directions in Cryptography", 1976, "https://ee.stanford.edu/~hellman/publications/24.pdf"),
    ("distillation", "Geoffrey Hinton, Oriol Vinyals and Jeff Dean", "Distilling the Knowledge in a Neural Network", 2015, "https://arxiv.org/pdf/1503.02531"),
    ("crypto-anarchist", "Timothy C. May", "The Crypto Anarchist Manifesto", 1988, "https://www.activism.net/cypherpunk/crypto-anarchy.html"),
    ("cypherpunk", "Eric Hughes", "A Cypherpunk's Manifesto", 1993, "https://www.activism.net/cypherpunk/manifesto.html"),
]


def text_of(body, ctype, url):
    if body[:4] == b"%PDF" or "pdf" in ctype:
        from pypdf import PdfReader
        r = PdfReader(io.BytesIO(body))
        return "\n".join((p.extract_text() or "") for p in r.pages)
    if "html" in ctype or url.endswith("/") or body.lstrip()[:1] == b"<":
        from bs4 import BeautifulSoup
        s = BeautifulSoup(body, "html.parser")
        for t in s(["script", "style", "nav", "header", "footer"]):
            t.decompose()
        main = s.find("article") or s.find("main") or s.body or s
        return main.get_text("\n")
    return body.decode("utf-8", "replace")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    os.makedirs(os.path.join(OUT, "src"), exist_ok=True)
    meta = []
    old = {m["id"]: m for m in json.load(open(os.path.join(OUT, "sources.json"), encoding="utf-8"))} if os.path.exists(os.path.join(OUT, "sources.json")) else {}
    for cid, author, title, year, url in CANON:
        f = os.path.join(OUT, "src", cid + ".txt")
        if os.path.exists(f) and os.path.getsize(f) > 1000:      # already fetched
            meta.append(old.get(cid) or {"id": cid, "author": author, "title": title, "year": year, "url": url, "chars": os.path.getsize(f)})
            continue
        r = requests.get(url, timeout=60, headers={"User-Agent": "Mozilla/5.0 (numen canon reader)"})
        r.raise_for_status()
        t = text_of(r.content, r.headers.get("content-type", ""), url)
        t = re.sub(r"[ \t]+", " ", t)
        t = re.sub(r"\n\s*\n\s*\n+", "\n\n", t).strip()
        open(os.path.join(OUT, "src", cid + ".txt"), "w", encoding="utf-8").write(t)
        meta.append({"id": cid, "author": author, "title": title, "year": year, "url": url, "chars": len(t),
                     "sha256": hashlib.sha256(r.content).hexdigest()})
        print(f"{cid:18} {len(t):7,} chars  {title[:60]}", flush=True)
        json.dump(meta, open(os.path.join(OUT, "sources.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        time.sleep(1)
    json.dump(meta, open(os.path.join(OUT, "sources.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(os.path.join(OUT, "NOT FOR PUBLISHING.txt"), "w", encoding="utf-8").write(
        "src/ holds other people's writing, fetched only so the teacher can read it. Never train on it, never publish it.\n"
        "sources.json (titles, authors, links) can be shared.\n")


if __name__ == "__main__":
    main()
