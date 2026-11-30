"""Collect public Korean news headlines without changing reviewed incident records."""

import argparse
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

SITE_DATA = Path(__file__).resolve().parents[1] / "site/data"
SEOUL = ZoneInfo("Asia/Seoul")
QUERIES = ('"개인정보 유출" when:7d', '"해킹" "피해" when:7d',
           '"랜섬웨어" "공격" when:7d')
PUBLISHERS = {
    "yna.co.kr", "yonhapnewstv.co.kr", "einfomax.co.kr", "imbc.com", "kbs.co.kr",
    "sbs.co.kr", "ytn.co.kr", "jtbc.co.kr", "news1.kr", "newsis.com",
    "etnews.com", "boannews.com", "zdnet.co.kr", "ddaily.co.kr", "fnnews.com",
    "hani.co.kr", "khan.co.kr", "chosun.com", "joongang.co.kr", "donga.com",
    "hankyung.com", "mk.co.kr", "sedaily.com", "korea.kr",
}
INCIDENT_LANGUAGE = re.compile(
    r"해킹|사이버\s*공격|침해\s*사고|랜섬웨어|개인\s*(?:신용\s*)?정보\s*유출|"
    r"고객\s*정보\s*유출|정보\s*(?:가\s*)?(?:유출|탈취)"
)
SUSPECTED_LANGUAGE = re.compile(
    r"(?:유출|해킹|침해|탈취)(?:\s*(?:이|가|를|을|로|된|당한|여부|사실)){0,3}\s*"
    r"(?:의심|의혹|정황|추정|가능성|확인\s*중|조사\s*중|미확인)"
    r"|(?:유출|해킹|침해)\s*여부\s*(?:를\s*)?(?:확인|조사)"
)


def fetch_feed(query):
    query_string = urlencode({"q": query, "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
    request = Request("https://news.google.com/rss/search?" + query_string,
                      headers={"User-Agent": "BreachRadar/1.0 (public news reader)"})
    try:
        with urlopen(request, timeout=20) as response:
            return response.read(2_000_000)
    except OSError as error:
        print(f"Feed unavailable ({query}): {error}", file=sys.stderr)
        return None


def mentioned_organizations(title, organizations):
    mentions = []
    for org in organizations:
        for alias in org["aliases"]:
            # Short Latin abbreviations can be prefixes of other companies.
            suffix = r"(?=$|[\s\W]|(?:의|가|는|도|에|서|와|를|뿐)(?:$|[\s\W]))" if alias.isascii() else ""
            if re.search(r"(?<![A-Za-z0-9])" + re.escape(alias) + suffix, title, re.I):
                mentions.append(org["id"])
                break
    return mentions


def publisher_allowed(url):
    host = (urlsplit(url).hostname or "").lower()
    return any(host == domain or host.endswith("." + domain) for domain in PUBLISHERS)


def headline_key(title):
    return re.sub(r"[^\w]", "", title.casefold())


def parse_feed(content, organizations, now):
    root = ET.fromstring(content)
    channel = root.find("channel")
    if channel is None:
        raise ValueError("RSS channel missing")
    items = []
    for entry in channel.findall("item"):
        source = entry.find("source")
        if source is None or not source.text or not publisher_allowed(source.get("url", "")):
            continue
        name = source.text.strip()
        title = " ".join((entry.findtext("title") or "").split()).removesuffix(" - " + name).strip()
        if len(title) > 300 or not INCIDENT_LANGUAGE.search(title):
            continue
        url = entry.findtext("link", "").strip()
        link = urlsplit(url)
        if link.scheme != "https" or link.netloc != "news.google.com" or not link.path.startswith("/rss/articles/"):
            continue
        try:
            date = parsedate_to_datetime(entry.findtext("pubDate", "")).astimezone(SEOUL)
        except (TypeError, ValueError, OverflowError):
            continue
        if not now - timedelta(days=30) <= date <= now + timedelta(minutes=10):
            continue
        key = headline_key(title)
        items.append({
            "id": hashlib.sha256((name + "|" + key).encode()).hexdigest()[:20],
            "title": title, "source": name, "url": url,
            "published": date.isoformat(timespec="seconds"),
            "suspected": bool(SUSPECTED_LANGUAGE.search(title)),
            "mentions": mentioned_organizations(title, organizations),
        })
    return items


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--feed-file", type=Path, action="append",
                        help="Use an already downloaded RSS file instead of calling Google News.")
    args = parser.parse_args()
    orgs = json.loads((SITE_DATA / "incidents.json").read_text())["organizations"]
    target = SITE_DATA / "news.json"
    previous = json.loads(target.read_text())
    now = datetime.now(timezone.utc).astimezone(SEOUL)

    if args.feed_file:
        feeds = [path.read_bytes() for path in args.feed_file]
    else:
        with ThreadPoolExecutor(max_workers=len(QUERIES)) as pool:
            feeds = list(pool.map(fetch_feed, QUERIES))

    successful = 0
    items = {}
    for feed in feeds:
        if feed is None:
            continue
        try:
            for item in parse_feed(feed, orgs, now):
                items.setdefault(item["id"], item)
            successful += 1
        except (ET.ParseError, ValueError) as error:
            print(f"Invalid feed: {error}", file=sys.stderr)
    if not successful:
        sys.exit("All news feeds failed. Keeping the existing news file.")

    cutoff = (now - timedelta(days=30)).isoformat(timespec="seconds")
    for item in previous["items"]:
        if item["published"] >= cutoff:
            items.setdefault(item["id"], item)
    recent = sorted(items.values(), key=lambda item: (item["published"], item["id"]), reverse=True)[:80]
    if recent == previous["items"]:
        print(f"No changes to the {len(recent)} collected headlines.")
        return

    payload = {"updatedAt": now.isoformat(timespec="seconds"), "items": recent}
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n")
    temporary.replace(target)
    print(f"Saved {len(recent)} headlines from {successful} available feed(s).")


if __name__ == "__main__":
    main()
