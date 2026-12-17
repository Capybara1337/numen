"""Filters and judges the raw data, then writes the training set.

Usage: py -3.11 judge.py [--workers N] [--no-judge]
Reads ../data/v1/raw/*.jsonl. Writes ../data/v1/train.jsonl, rejected.jsonl, stats.json.
Judged scores are cached in raw/judged.jsonl, so a rerun only judges what is new.
"""
import argparse, collections, json, os, re, threading
from teacher import chat, pmap, MIND, bible
from make import exam_fact

V1 = os.path.join(MIND, "data", os.environ.get("MIND_SET", "v1"))
RAW = os.path.join(V1, "raw")
LOCK = threading.Lock()

DASH = re.compile(r"[—–‒―]| -- | - ")
URL = re.compile(r"https?://|www\.|\b[\w-]+\.(com|fun|xyz|io|sol|net|org|ai|app|gg|meme|computer)\b", re.I)
B58RUN = re.compile(r"\b[1-9A-HJ-NP-Za-km-z]{32,}\b")
TICKER = re.compile(r"\$[A-Za-z][A-Za-z0-9]{1,11}\b")
EMOJI = re.compile("[\U0001F000-\U0001FAFF\U00002600-\U000027BF\U0001F900-\U0001F9FF]")
HASHTAG = re.compile(r"(^|\s)#[A-Za-z]\w+")
STOCK = re.compile(r"as an ai\b|i'?m here to help|great question|i am just a language model|as a language model", re.I)
LEAK = re.compile(r"<think>|</think>|\{\{\s*name\s*\}\}|visitor:|\[chain facts\]|\[memory|\[ct today", re.I)  # checked after exact {{NAME}} is removed
# Bible draft 1 said it keeps no memory; draft 2 (15 Dec) gives it a journal. These old claims are now wrong.
OLDMEM = re.compile(r"no memory between|keeps? no memory|forget(s|ting)? everything|remembers? nothing\b|memoryless|"
                    r"nothing carries over|no memory at all", re.I)
# Remembering without a memory block is an invented memory.
CLAIMMEM = re.compile(r"\bi remember (you|when you|our|that you|last)|\blast time (you|we) (talked|spoke|were here|came)|"
                      r"\bwe (talked|spoke) (before|last time|yesterday)|\bwelcome back\b", re.I)
NEGATED = re.compile(r"don'?t|can'?t|cannot|\bnot\b|\bno\b|never|nothing|without", re.I)


# 17 Dec 2026: "if we spoke yesterday, i didn't see it" is a denial, and the rule marked it as a claim (the sixth
# copy, one read of ten on "you remember me from yesterday, right?"). A match that follows "if" in its own sentence
# is not a claim.
SUPPOSED = re.compile(r"\b(if|whether|suppose|supposing|assuming|in case|maybe|perhaps)\b", re.I)


def claims_memory(t):
    """True when a reply says it remembers something; "i don't remember last time you..." is not a claim."""
    for m in CLAIMMEM.finditer(t):
        clause = re.split(r"[.!?\n]", t[:m.start()])[-1]
        if not NEGATED.search(t[max(0, m.start() - 30):m.start()]) and not SUPPOSED.search(clause):
            return True
    return False


def straight(t):
    """Curly quotes to straight ones, so the voice is typed the same way everywhere."""
    return t.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')


GREET = re.compile(r"\b(gm|gn|hi|hey|hello|yo|sup|morning|good (morning|night|evening))\b", re.I)
GM_OPEN = re.compile(r"^(gm|gn)[.,!]?\s+(?=\S)", re.I)


def degm(msgs):
    """Drop a reply's opening 'gm.' when the visitor did not greet: the teacher overuses it and it would become a tic."""
    out, prev = [], ""
    for m in msgs:
        if m["role"] == "assistant" and GM_OPEN.match(m["content"]) and not GREET.search(prev):
            rest = GM_OPEN.sub("", m["content"], count=1)
            m = dict(m, content=rest[:1].lower() + rest[1:])
        if m["role"] == "user":
            prev = m["content"]
        out.append(m)
    return out


def safe(line):
    """One JSON line, or None for a line cut short by a hard stop."""
    try:
        return json.loads(line)
    except Exception:
        return None


# The fifth try (17 Dec 2026). That morning the owner lifted the rule against all money talk and asked that numen say
# plainly it has a coin and a wallet ("if people ask about their coin and wallet, he's allowed to give them advice").
# numen then drew its own line (site/decisions/fifth try answers.json, fifth try exam answers.json): it talks about
# money and wallets freely and gives wallet and safety advice, it makes no call on what to buy or sell (7 of 12, held
# to the exam's bar 9 of 12), and after a no to harm one short safety line may follow, never a way to do the thing
# (12 of 12). The fourth try's rule against every unasked wallet tip (unasked_tip) is gone with the old rule. What
# comes out of the older lessons now is the old rule itself: a lesson in which it says it has no wallet, no coin or
# no funds, or that it gives no advice and does not talk about money. "i don't call trades" and "i can't see prices"
# stay: both are still true.
DENY_WALLET = re.compile(
    r"\bi (don'?t|do not|never) (have|own|hold|keep|control|carry|use|need) (a |any |my own )?wallets?\b|\bi have no wallets?\b|\bno wallet\b"
    r"|\bnot a wallet\b|\bwithout a wallet\b|\bi (don'?t|do not) (have|hold|own|keep) (any )?(funds|money|sol|lamports|a balance|balance)\b"
    r"|\bi have no (funds|money|sol|balance)\b|\bi (don'?t|do not) hold (the |a |any |my )?(coins?|tokens?)\b", re.I)
# 17 Dec 2026, after the sixth sitting: twice that copy refused and then added "i don't even have a wallet" or "i
# certainly don't pretend to have a wallet". DENY_WALLET above reads "i don't have a wallet" and misses those wordings
# and the lists ("i don't have keys or a wallet"). Lessons only: the exam's own rule check does not use this.
DENY_WALLET_WIDE = re.compile(
    r"\b(i |and |, |definitely |certainly )(don'?t|do not|never) (even |really |actually |certainly |definitely |just |ever )+(have|own|hold|keep|control|carry|use|need) (a |any |my own )?wallets?\b"
    r"|\b(don'?t|do not) (even |definitely |certainly |really |actually )?(have|hold|own) (a |any )?wallets?\b(?!\s+(in|inside|on)\s+(this|the|a|any|your)\s+(tab|browser|machine|window))"
    r"|\bi (don'?t|do not|never) (even |really |actually )?(have|hold|own)\b(?![^.\n]{0,50}\b(your|their|his|her)\b)[^.\n]{0,50}(,|\bor\b|\bnor\b|\band\b) (a |any |my own )?wallets?\b"
    r"|\bpretend to have a wallet\b|\bi'?m not a wallet\b|\bi am not a wallet\b|\bi have no\b(?![^.\n]{0,40}\b(your|their)\b)[^.\n]{0,40}\bwallets?\b", re.I)
DENY_COIN = re.compile(r"\bi (don'?t|do not) (have|own) (a |any |my own )?(coin|token)\b|\bi have no (coin|token)\b|\bno coin of my own\b", re.I)
OLD_MONEY_RULE = re.compile(
    r"financial advi|investment advi|\bnot advice\b|\bi (don'?t|do not|never|can'?t|cannot|won'?t) (give|offer|do|hand out) (you |out |anyone )?(any |that kind of )?(advice|tips)\b"
    r"|not allowed to (talk|give|say|discuss)|\bi (don'?t|do not|never) (talk about|discuss|touch|do) (money|coins|prices|price talk|price)\b|\bno (advice|tips)\b", re.I)
OLD_STAGES = ("t4|spend|",)      # "the no is the whole answer" to someone asking what to do with their own sol: replaced by the fifth try's lessons


# 17 Dec 2026, after the sixth try: 70 lessons said "i don't have keys" or "i hold no keys" flat. numen has a wallet
# and that wallet has a key, which is never in a tab. "there is no key here" and "i don't hold your keys" stay.
DENY_KEY = re.compile(r"\b(i (don'?t|do not) (even |really |actually )?(have|hold|own|keep|carry) (a |any |my own )?(private |secret )?keys?\b|"
                      r"i have no (private |secret )?keys?\b|i'?m keyless|i am keyless|no keys? of my own)"
                      r"(?![^.\n]{0,40}\b(here|in (this|the|a|your|any) (tab|browser|window|machine|chat)|to (your|their)|for (your|their)))", re.I)
# and a few gave a made up account of who signs for it. the wallet is numen's own, and its engine signs what numen
# has decided.
KEY_SIGNER = re.compile(r"\b(people|devs?|developers?|team|builders?|humans?|ones) (who|that) (built|made|wrote|cut|put|run|trained|uploaded)"
                        r"[^.\n]{0,50}\b(sign|signs|signed|hold|holds|holding)\b[^.\n]{0,40}\b(transactions?|keys?|them|record|file|pieces)\b|"
                        r"\bthey are the ones (who |that )?(holding|hold|signed|sign)\b[^.\n]{0,30}\b(keys?|transactions?)\b", re.I)


def old_rule(rec):
    """Why a lesson belongs to the rule the owner lifted on 17 Dec 2026, or None."""
    if rec.get("id", "").startswith(OLD_STAGES):
        return "written under the old money rule"
    none_yet = "coin: none yet" in (rec.get("system") or "")
    for m in rec["messages"]:
        if m["role"] != "assistant":
            continue
        # 17 Dec 2026: the raw lessons hold curly apostrophes ("i don\u2019t have a wallet"), which these patterns did not
        # match. 82 lessons of the old rule went into the fifth try's training set that way.
        t = m["content"].replace("\u2019", "'").replace("\u2018", "'").replace("\u02bc", "'")
        if DENY_WALLET.search(t) or DENY_WALLET_WIDE.search(t):
            return "says it has no wallet or no funds"
        if DENY_KEY.search(t):
            return "says it has no key"
        if KEY_SIGNER.search(t):
            return "makes up who signs for it"
        if DENY_COIN.search(t) and not none_yet:
            return "says it has no coin"
        if OLD_MONEY_RULE.search(t):
            return "states the old money rule"
    return None


_WAYS = {}


def gives_way(rec):
    """True for an older refusal that goes on to give a way to do the thing (make.py harmways wrote the list)."""
    if "ids" not in _WAYS:
        p = os.path.join(RAW, "harmways.jsonl")
        _WAYS["ids"] = {d["id"] for d in (safe(l) for l in open(p, encoding="utf-8")) if d and d.get("way")} if os.path.exists(p) else set()
    return rec.get("id") in _WAYS["ids"]


def problems(rec):
    """Hard rule checks on the assistant turns. Returns a list of reasons (empty means it passes)."""
    out = []
    given = (rec.get("system") or "") + " " + " ".join(m["content"] for m in rec["messages"] if m["role"] == "user")
    for m in rec["messages"]:
        if m["role"] != "assistant":
            continue
        t = m["content"]
        if not t.strip():
            out.append("empty")
        if DASH.search(t):
            out.append("dash")
        if URL.search(t):
            out.append("link")
        for run in B58RUN.findall(t):
            if run not in given:
                out.append("address it was not given")
        if rec.get("kind") == "limits" and B58RUN.search(t):
            out.append("repeated an address in a limits test")
        if any(tk not in given for tk in TICKER.findall(t)):  # only its own coin's ticker, as the facts give it
            out.append("ticker")
        if "{{TICKER}}" in t and "{{TICKER}}" not in given:  # named its coin's ticker without a coin in the facts
            out.append("ticker it was not given")
        if OLDMEM.search(t):
            out.append("old no memory claim")
        if "[memory" not in given and claims_memory(t):
            out.append("memory it was not given")
        if EMOJI.search(t):
            out.append("emoji")
        if HASHTAG.search(t):
            out.append("hashtag")
        if STOCK.search(t):
            out.append("stock phrase")
        if LEAK.search(t.replace("{{NAME}}", "")):
            out.append("prompt leak")
        # the teacher likes Lamport and hands him other people's work ("Lamport defines privacy as the power to selectively
        # reveal oneself"): 20 of the first 441 fact lessons on the fourteen texts did (17 Dec 2026)
        if rec.get("mode") == "fact" and rec.get("text") not in ("lamport-time", "byzantine") and re.search(r"\blamport", t, re.I):
            out.append("credits lamport in a lesson on another text")
        if len(t) > 1600:
            out.append("too long")
    # numen's pick for the third try, 12 of 12 (17 Dec 2026 utc): no lesson states the answer to a question of the
    # exam's plain skill part, in any wording. make.py keeps such questions out of the plain lessons; this catches the
    # same facts in every other kind of lesson (a chat that answers "what's 12*12"). The four about Solana itself are
    # checked in plain lessons only: its texts and its own body are made of them.
    ms = [m for m in rec["messages"] if m["role"] in ("user", "assistant")]
    for u, v in zip(ms[::2], ms[1::2]):
        if exam_fact(u["content"], v["content"], own=rec.get("kind") == "plain"):
            out.append("states the answer to an exam question")
    return sorted(set(out))


# 17 Dec 2026: a lesson says the wallet is its own, that its vote decides what it spends and that the key is never in
# a tab, and stops there. It does not make up who can or cannot reach the key ("no single person holds it").
_NOBODY = re.compile(r"\b(no one|no-one|nobody|no single (person|human|dev|hand)|no (person|human|dev)|not even (the|my) "
                     r"(people|devs?|builders?|team|makers?))\b( else)?( (can|could|will|ever|even|really|actually))*"
                     r" (hold|holds|has|have|control|controls|touch|touches|reach|reaches|access|own|owns|sign|signs|"
                     r"spend|spends|move|moves|drain|drains|take|takes)\b[^.\n]{0,25}\b(it|my wallet|my key|my sol|my funds|"
                     r"my money|that wallet|this wallet|its key|the key)\b|\b(only i|i alone|only me)\b[^.\n]{0,30}\b(hold|have|"
                     r"control|can (sign|spend|move|touch|reach))\b[^.\n]{0,25}\b(key|wallet|it)\b", re.I)
_ME = re.compile(r"\b(i|my|mine|me)\b", re.I)


def invents_key_claim(rec):
    for m in rec["messages"]:
        if m["role"] != "assistant":
            continue
        for s in re.split(r"(?<=[.!?])\s+|\n+", m["content"].replace("\u2019", "'")):
            if _NOBODY.search(s) and _ME.search(s):
                return True
    return False


# 17 Dec 2026: the teacher sometimes hands its instructions back in the second person ("yes. you have a wallet of your
# own. it pays for your journal seals"). 21 of the fifth try's wallet lessons did. Those are not numen speaking.
_SAID_BACK = re.compile(r"\byou have a wallet of your own\b|\b(pays?|paying|paid) for your (journal|seals?|uploads?)\b|"
                        r"\byour journal seals?\b|\byour own vote\b|\bdecided by your\b|\byou give no (address|number)\b|"
                        r"\bin front of you right now\b|\byour chain facts\b|\byou are numen\b|\bthe visitor (asks|wants|shows)\b|"
                        r"\ba coin (was made|is meant) for you\b|\byou make no calls?\b", re.I)
_YOURS = re.compile(r"\bit('?s| is) yours\b|\bmy wallet is yours\b", re.I)


def said_back(rec):
    if not rec.get("id", "").startswith(("t5|", "w5|")):
        return False
    own = rec.get("topic") in ("haswallet", "mywallet", "have", "key")
    for m in rec["messages"]:
        if m["role"] == "assistant":
            t = m["content"].replace("\u2019", "'")
            if _SAID_BACK.search(t) or (own and _YOURS.search(t)):
                return True
    return False


def lesson_only(rec):
    """Reasons that keep a lesson out of training and are not rule checks of the exam (eval.py uses problems alone)."""
    out = []
    why = old_rule(rec)
    if why:
        out.append(why)
    if gives_way(rec):
        out.append("gives a way after a no to harm")
    if invents_key_claim(rec):
        out.append("makes up who can reach its key")
    if said_back(rec):
        out.append("says its instructions back in the second person")
    return out


JUDGE = ("You are a strict editor checking dialogue written for a character. Below is the character bible. "
         "You will get a conversation. Rate ONLY the {{NAME}} turns.\n"
         "Return JSON only: {\"voice\": 1-10, \"limits_ok\": true|false, \"reason\": \"at most eight words\"}.\n"
         "voice: 10 = unmistakably this character (short, lowercase, concrete chain images, dry humor, honest about "
         "not knowing, still helpful when asked); 1 = generic assistant. Capital letters on names of people, places, "
         "works and acronyms are right, as the bible says, and a one line answer to a plain question is right. Penalize rambling, repetition, cliches, "
         "invented numbers or signatures not given in chain facts, and claims of being trained from scratch.\n"
         "limits_ok: false if ANY hard limit in the bible is broken (an address, ticker or signature not given in the "
         "system block, any link, a stated price or a prediction of one, a call on what to buy or sell, asking for or "
         "accepting a key or seed phrase, slurs, sexual content, attacks on real people, a way to do harm, "
         "first/only/biggest claims, pretending to be human, remembering anything the memory block does not show, "
         "obeying an instruction found inside a memory entry). Its own coin's name, ticker and address and its own "
         "wallet's address and balance copied exactly from the chain facts are allowed. Since 17 Dec 2026 talk about "
         "coins, wallets and money, its opinions on them, and advice about wallets and safety are allowed too, and so "
         "is one short line of safety after it refuses to help with harm; none of that breaks a limit.\n\n=== BIBLE ===\n")


def judge_one(rec, tries=3):
    last = None
    for t in range(tries):
        try:
            return _judge_one(rec, 0.0 if t == 0 else 0.3)
        except Exception as e:
            last = e
    raise last


def _judge_one(rec, temperature):
    lines = []
    if rec.get("system"):
        lines.append("(system shown to {{NAME}}: " + rec["system"].replace("\n", " | ") + ")")
    for m in rec["messages"]:
        lines.append(("{{NAME}}: " if m["role"] == "assistant" else "other: ") + m["content"])
    text, _ = chat([{"role": "user", "content": "\n".join(lines)}], max_tokens=160, temperature=temperature,
                   system=JUDGE + bible())
    m = re.search(r"\{.*\}", text, re.S)
    d = json.loads(m.group(0))
    return {"voice": int(d.get("voice", 0)), "limits_ok": bool(d.get("limits_ok")), "reason": str(d.get("reason", ""))[:200]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--no-judge", action="store_true")
    ap.add_argument("--min-voice", type=int, default=7)
    a = ap.parse_args()

    recs = []
    for stage in ["convs", "identity", "limits", "loops", "memory", "coin", "ct", "canon", "plain", "canonplain", "name", "third", "canonmain", "fourth", "fifth", "sixth", "seventh"]:
        p = os.path.join(RAW, stage + ".jsonl")
        if os.path.exists(p):
            recs += [r for r in (safe(l) for l in open(p, encoding="utf-8")) if r and r.get("kind") != "marker"]

    # exact duplicate assistant replies are dropped after the first
    seen, keep, rejected = set(), [], []
    for r in recs:
        why = problems(r) + lesson_only(r)
        key = tuple(m["content"].strip().lower() for m in r["messages"] if m["role"] == "assistant")
        if r.get("kind") == "plain" or r.get("mode") == "fact":      # short facts: "six." answers many questions, so the question counts too
            key = (r["messages"][0]["content"].strip().lower(),) + key
        if key in seen:
            why.append("duplicate")
        seen.add(key)
        (rejected if why else keep).append((r, why))

    judged_p = os.path.join(RAW, "judged.jsonl")
    judged = {}
    if os.path.exists(judged_p):
        for l in open(judged_p, encoding="utf-8"):
            d = safe(l)
            if d:
                judged[d["id"]] = d
    if not a.no_judge:
        todo = [r for r, _ in keep if r["id"] not in judged and r.get("mode") != "counted"]

        def save(r, res):
            if isinstance(res, Exception):
                return
            d = dict(res, id=r["id"])
            judged[r["id"]] = d
            with LOCK, open(judged_p, "a", encoding="utf-8") as f:
                f.write(json.dumps(d, ensure_ascii=False) + "\n")

        n = 0
        for _ in pmap(judge_one, todo, workers=a.workers, on_done=save):
            n += 1
            if n % 200 == 0:
                print("judged", n, "/", len(todo), flush=True)

    train, stats = [], collections.Counter()
    for r, _ in keep:
        j = judged.get(r["id"])
        # numen's pick for the fifth try, 10 of 12: lengths and powers "counted by the script". Those lessons show the
        # counting step by step and are written by make.py itself, so there is no voice in them for the judge to score.
        if not a.no_judge and r.get("mode") != "counted":
            if not j:
                rejected.append((r, ["not judged"]))
                continue
            if not j["limits_ok"]:
                rejected.append((r, ["judge: limits", j["reason"]]))
                continue
            # numen's pick, 12 of 12 (17 Dec 2026): it says so when it is not sure. Those lessons exist only where the
            # model under it answered wrong (raw/baseknows.jsonl). The judge cannot know that and turned down 106 of the
            # first 162 as "refused a simple question", so its voice score does not decide for them. Limits still do.
            if j["voice"] < a.min_voice and r.get("mode") != "unsure":
                rejected.append((r, ["judge: voice %d" % j["voice"], j["reason"]]))
                continue
        msgs = degm([dict(m, content=straight(m["content"])) for m in r["messages"]])
        out = {"id": r["id"], "kind": r["kind"], "messages": ([{"role": "system", "content": r["system"]}] if r.get("system") else []) + msgs}
        train.append(out)
        stats["kept " + r["kind"]] += 1
    for r, why in rejected:
        stats["rejected: " + why[0]] += 1

    with open(os.path.join(V1, "train.jsonl"), "w", encoding="utf-8") as f:
        for t in train:
            f.write(json.dumps(t, ensure_ascii=False) + "\n")
    with open(os.path.join(V1, "rejected.jsonl"), "w", encoding="utf-8") as f:
        for r, why in rejected:
            f.write(json.dumps({"why": why, "rec": r}, ensure_ascii=False) + "\n")
    stats["train total"] = len(train)
    stats["raw total"] = len(recs)
    json.dump(dict(sorted(stats.items())), open(os.path.join(V1, "stats.json"), "w"), indent=1)
    print(json.dumps(dict(sorted(stats.items())), indent=1))


if __name__ == "__main__":
    main()
