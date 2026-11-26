#!/usr/bin/env python3
"""Hacker News candidates for the daily build-in-public run. Read-only.

Uses only the official HN API (hacker-news.firebaseio.com) and Algolia's HN
search (hn.algolia.com). No scraping, no login, nothing is ever posted.

  python3 hn.py                       # front page now, plus the last 30 hours, ranked
  python3 hn.py --hours 48 --limit 40
  python3 hn.py --item 46012345       # one story: its text and top comments
  python3 hn.py --item 46012345 --comments 12

Candidates already offered (ids in hn-offered.jsonl beside the config) are
left out and counted. Topics are matched on the title and the link's domain.
"""
from __future__ import annotations

import argparse
import html
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

FIREBASE = "https://hacker-news.firebaseio.com/v0"
ALGOLIA = "https://hn.algolia.com/api/v1"
UA = "build-in-public-hn/0.3 (read-only)"
HOME = os.path.expanduser(os.environ.get("BIP_HOME", "~/Documents/Kururu/build-in-public"))
OFFERED = os.path.join(HOME, "hn-offered.jsonl")
# Below this a story has nobody reading it yet; a comment there is not seen.
MIN_POINTS = 15

# The owner's builder profile. A word list per topic, matched as whole words
# (a trailing * is a prefix). Kept short and specific: a broad word like "AI"
# alone matches half the front page and says nothing.
TOPICS: dict[str, list[str]] = {
    "agents": [
        "agent", "agents", "agentic", "claude", "claude code", "codex", "cursor", "copilot",
        "windsurf", "aider", "mcp", "model context protocol", "coding assistant", "vibe coding",
        "vibe-coded", "llm", "llms", "anthropic", "openai", "gemini", "prompt injection", "sandbox*",
        "openrouter", "qwen", "gpt-*", "skill", "skills", "with llms", "ai coding",
    ],
    "solo": [
        "solo", "indie", "bootstrap*", "side project", "one-person", "one person", "founder",
        "micro-saas", "saas", "launch hn", "lifestyle business", "freelanc*", "small business",
    ],
    "payments": [
        "payment*", "stripe", "invoice*", "invoicing", "billing", "checkout", "fintech", "chargeback*",
        "payment fraud", "paypal", "pix", "money", "payout*", "bank", "banking", "merchant*", "card network*", "mastercard", "e-invoic*", "sales tax", "vat",
    ],
    "latam": [
        "paraguay", "latin america", "latam", "south america", "argentina", "brazil", "brazilian",
        "mexico", "chile", "colombia", "uruguay", "peru", "bolivia", "mercado libre", "mercadolibre",
    ],
    "selfhost": [
        "self-host*", "selfhost*", "self host*", "homelab", "home server", "home lab", "coolify",
        "dokploy", "tailscale", "wireguard", "sqlite", "postgres*", "backup*", "docker", "podman",
        "local-first", "nas", "nextcloud", "single executable", "single binary",
    ],
    "vps": [
        "vps", "hetzner", "digitalocean", "linode", "ovh", "bare metal", "single server", "one server",
        "nginx", "caddy", "systemd", "ubuntu", "debian", "security update*", "linux kernel", "uptime", "outage", "postmortem", "post-mortem", "cloudflare",
        "github actions", "ci runner*", "self-hosted runner*", "ops", "devops", "on-call",
    ],
    "mobile": [
        "ios", "iphone", "android", "react native", "expo", "app store", "play store", "testflight",
        "swiftui", "swift", "kotlin", "mobile app*", "apple wallet", "push notification*", "xcode",
    ],
}

# Words that make a story a poor fit however its title scores.
AVOID = re.compile(
    r"\b(hiring|who is hiring|who wants to be hired|freelancer\? seeking|obituary|dies at|died|"
    r"election|senator|president|war|shooting|lawsuit against .* (man|woman))\b",
    re.I,
)

_patterns: dict[str, re.Pattern[str]] = {}
for topic, words in TOPICS.items():
    parts = []
    for word in words:
        if word.endswith("*"):
            parts.append(r"\b" + re.escape(word[:-1]) + r"[\w-]*")
        else:
            parts.append(r"\b" + re.escape(word) + r"\b")
    _patterns[topic] = re.compile("|".join(parts), re.I)


def get(url: str, timeout: float = 15.0):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.load(resp)
        except Exception as err:  # network hiccup: two more tries, then give up on this one
            if attempt == 2:
                print(f"! {url}: {err}", file=sys.stderr)
                return None
            time.sleep(1 + attempt)
    return None


def offered_ids() -> set[int]:
    seen: set[int] = set()
    try:
        with open(OFFERED, encoding="utf-8") as fh:
            for line in fh:
                try:
                    seen.add(int(json.loads(line)["id"]))
                except Exception:
                    continue
    except FileNotFoundError:
        pass
    return seen


def topics_of(title: str, url: str) -> list[str]:
    domain = urllib.parse.urlparse(url).netloc.removeprefix("www.") if url else ""
    text = f"{title} {domain}"
    return [topic for topic, pat in _patterns.items() if pat.search(text)]


def clean(text: str | None) -> str:
    if not text:
        return ""
    text = re.sub(r"<p>", "\n\n", text)
    text = re.sub(r"<[^>]+>", "", text)
    return html.unescape(text).strip()


def candidates(hours: float) -> dict[int, dict]:
    """Story ids from the front page, best and Show HN (Firebase) plus Algolia's recent hits per topic."""
    since = int(time.time() - hours * 3600)
    ids: set[int] = set()
    # What is on the front page now is being read now, whatever its age.
    front = set((get(f"{FIREBASE}/topstories.json") or [])[:90])
    ids.update(front)
    for feed in ("beststories", "showstories"):
        ids.update((get(f"{FIREBASE}/{feed}.json") or [])[:80])

    stories: dict[int, dict] = {}

    def algolia(query: str | None) -> list[dict]:
        params = {"tags": "story", "numericFilters": f"created_at_i>{since},points>=20", "hitsPerPage": "40"}
        if query:
            params["query"] = query
        data = get(f"{ALGOLIA}/search?{urllib.parse.urlencode(params)}") or {}
        return data.get("hits", [])

    queries = ["claude", "agents", "llm", "self-hosted", "payments", "stripe", "vps", "ios", "android",
               "react native", "indie", "bootstrapped", "show hn", "latin america", "sqlite", "postgres"]
    with ThreadPoolExecutor(max_workers=8) as pool:
        for hits in pool.map(algolia, queries):
            for hit in hits:
                try:
                    sid = int(hit["objectID"])
                except Exception:
                    continue
                ids.add(sid)

        def item(sid: int):
            return sid, get(f"{FIREBASE}/item/{sid}.json")

        for sid, it in pool.map(item, sorted(ids)):
            if not it or it.get("type") != "story" or it.get("dead") or it.get("deleted"):
                continue
            if it.get("time", 0) < since and sid not in front:
                continue
            it["_front"] = sid in front
            stories[sid] = it
    return stories


def rank(stories: dict[int, dict], seen: set[int]) -> tuple[list[dict], int]:
    now = time.time()
    out, skipped = [], 0
    for sid, it in stories.items():
        if sid in seen:
            skipped += 1
            continue
        title = it.get("title", "")
        url = it.get("url", "")
        if AVOID.search(title):
            continue
        topics = topics_of(title, url)
        if not topics:
            continue
        points = it.get("score", 0)
        comments = it.get("descendants", 0)
        if points < MIN_POINTS:
            continue
        age_h = (now - it.get("time", now)) / 3600
        # Fit first, then a discussion worth joining, then freshness: a comment
        # on a 6-hour-old thread is read; one on a 30-hour-old thread is not.
        fit = len(topics) + (0.5 if title.lower().startswith("show hn") else 0)
        heat = math.log10(points + 10) + 0.6 * math.log10(comments + 10)
        fresh = 1.0 if age_h <= 12 else 0.8 if age_h <= 24 else 0.6 if age_h <= 48 else 0.4
        out.append({
            "id": sid,
            "title": title,
            "url": url,
            "hn": f"https://news.ycombinator.com/item?id={sid}",
            "points": points,
            "comments": comments,
            "age_h": round(age_h, 1),
            "front": bool(it.get("_front")),
            "topics": topics,
            "score": round((fit * 0.8 + heat * 1.5) * fresh, 2),
        })
    out.sort(key=lambda s: s["score"], reverse=True)
    return out, skipped


def show_item(sid: int, n: int) -> None:
    it = get(f"{FIREBASE}/item/{sid}.json")
    if not it:
        sys.exit(f"no item {sid}")
    print(f"# {it.get('title', '')}")
    print(f"{it.get('url', '')}\nhttps://news.ycombinator.com/item?id={sid} · {it.get('score', 0)} points · {it.get('descendants', 0)} comments")
    text = clean(it.get("text"))
    if text:
        print(f"\n{text[:3000]}")
    kids = (it.get("kids") or [])[: n * 2]
    with ThreadPoolExecutor(max_workers=8) as pool:
        comments = list(pool.map(lambda k: get(f"{FIREBASE}/item/{k}.json"), kids))
    shown = 0
    print("\n## Top comments (HN's order)")
    for c in comments:
        if not c or c.get("dead") or c.get("deleted") or not c.get("text"):
            continue
        body = clean(c["text"]).replace("\n\n", " / ")
        print(f"- [{len(c.get('kids') or [])} replies] {body[:600]}")
        shown += 1
        if shown >= n:
            break


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--hours", type=float, default=30, help="how far back a story may have been posted (default 30)")
    ap.add_argument("--limit", type=int, default=30, help="how many ranked candidates to print (default 30)")
    ap.add_argument("--item", type=int, help="print one story's text and top comments instead")
    ap.add_argument("--comments", type=int, default=8, help="with --item: how many top-level comments (default 8)")
    ap.add_argument("--json", action="store_true", help="print the candidates as JSON lines")
    args = ap.parse_args()

    if args.item:
        show_item(args.item, args.comments)
        return

    seen = offered_ids()
    ranked, skipped = rank(candidates(args.hours), seen)
    if args.json:
        for s in ranked[: args.limit]:
            print(json.dumps(s, ensure_ascii=False))
        return
    print(f"# HN candidates, front page now plus the last {args.hours:g} h ({len(ranked)} fit; {skipped} already offered, left out)\n")
    for s in ranked[: args.limit]:
        print(f"- {s['id']} · {s['points']} pts · {s['comments']} c · {s['age_h']} h{' · front' if s['front'] else ''} · {','.join(s['topics'])} · {s['title']}")
        if s["url"]:
            print(f"  {s['url']}")


if __name__ == "__main__":
    main()
