#!/usr/bin/env python3
"""Conservative source monitoring: two successful observations confirm a change.

An outage, HTTP 429, dynamic one-off page mutation or expired cache never
silently changes an academic date. Verified changes create GitHub review
issues; the original submission data always stays under human control.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from urllib.parse import urlsplit
from http.client import HTTPException
import html
from html.parser import HTMLParser
import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# Annual classifications and publisher citation metrics stay pinned. Series
# pages can announce a new edition before a dedicated CFP exists.
ARCHIVES = {"official-history", "publisher-history", "journal-acceptance"}
MONITORED = {"official-cfp", "official-series"} | ARCHIVES
MAX_WORKERS = 6
HOST_DELAY = 0.35
USER_AGENT = "ElysiaTools-SourceHealth/2 (+https://github.com/invoidstar/ElysiaTools)"
FINGERPRINT_VERSION = 4  # HTML semantics changed: filter live countdowns and site chrome

# V4 full-page hashes remain comparable. Changes to extracted evidence alone
# use an independent version so a rollout cannot generate mass alerts.
SIGNAL_VERSION = 1
FAILURE_THRESHOLD = 3
COUNTDOWN = re.compile(
    r"\b\d{1,3}\s+weeks?\s+\d{1,2}\s+days?\s+\d{1,2}:\d{2}:\d{2}\b", re.I)
BLOCKED = re.compile(
    r"just a moment\b|checking your browser|verify (?:that )?you are human|"
    r"attention required!.*cloudflare|access denied|^please wait\b|"
    r"enable javascript and cookies to continue|service unavailable|captcha challenge", re.I)
DATED = re.compile(
    r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]*\s+\d{1,2}\b|"
    r"\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]*\b|"
    r"\b(?:20\d{2}[-/.])?\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}:\d{2}\b|"
    r"\b(?:aoe|anywhere on earth|utc|gmt|pst|pdt|est|edt|tba|tbd)\b", re.I)
MILESTONE = re.compile(
    r"paper|author|abstract|submit|submission|deadline|rebuttal|response|"
    r"decision|notification|camera.ready|commitment|registration|review|"
    r"revision|conflict|supplement|artifact|time zone|all dates|extension", re.I)
STAT = re.compile(r"accept|submi|paper|publication|review", re.I)


class ReadableHTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.suppressed = 0
        self.parts = []
        self.rows = []
        self.deleted = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"del", "s", "strike"}:
            self.deleted += 1
        if tag in {"p","br","li","tr","h1","h2","h3","h4","div","dt","dd"}:
            self.rows.append("\n")
        if tag in {"script", "style", "svg", "noscript", "nav", "footer"}:
            self.suppressed += 1

    def handle_endtag(self, tag):
        if tag in {"del", "s", "strike"} and self.deleted:
            self.deleted -= 1
        if tag in {"p","li","tr","h1","h2","h3","h4","div","dt","dd"}:
            self.rows.append("\n")
        if tag in {"script", "style", "svg", "noscript", "nav", "footer"} and self.suppressed:
            self.suppressed -= 1

    def handle_data(self, data):
        if not self.suppressed:
            self.parts.append(data)
            if not self.deleted:
                self.rows.append(data.strip())

def digest(body):
    return hashlib.sha256(body).hexdigest()


def visible(body):
    reader = ReadableHTML()
    reader.feed(body.decode("utf-8", errors="replace"))
    text = html.unescape(" ".join(reader.parts))
    normalized = re.sub(r"\s+", " ", COUNTDOWN.sub("[live countdown]", text)).strip()
    return normalized, reader


def fingerprint(body, content_type):
    if "html" in (content_type or "").lower():
        body = visible(body)[0].encode("utf-8")
    return digest(body)


def signals(reader, kind):
    """Short evidence excerpts for human review. Never parse them into dates."""
    if kind not in {"official-cfp", "official-history", "publisher-history", "journal-acceptance"}:
        return []
    lines = [re.sub(r"\s+", " ", COUNTDOWN.sub("", line)).strip()
             for line in " ".join(reader.rows).splitlines()]
    lines = [line for line in lines if line]
    facts = set()
    heading = ""
    for i, line in enumerate(lines):
        if len(line) < 100 and re.search(r"\b(track|cycle|main conference)\b", line, re.I) and not DATED.search(line):
            heading = line
        if kind == "official-cfp":
            stamp = DATED.search(line)
            if not stamp:
                continue
            evidence = line
            if not MILESTONE.search(line):
                # Handles dates and labels in separate rows, e.g. a definition list.
                adjacent = [lines[j] for j in (i-1, i+1) if 0 <= j < len(lines)
                            and len(lines[j]) < 150 and not DATED.search(lines[j])
                            and MILESTONE.search(lines[j])]
                if not adjacent:
                    continue
                evidence = " ".join([*adjacent, line])
            if heading:
                evidence = heading + " | " + evidence
        else:
            if not STAT.search(line) or not re.search(r"\d[\d,.]*%|\b\d{1,3},\d{3}\b|\b\d{3,} papers",line,re.I):
                continue
            evidence = line
        # Avoid silently omitting dates on long single-line or high-volume pages.
        if len(evidence) > 480 or len(facts) >= 100:
            return []
        facts.add(evidence)
    return sorted(facts)


def fetch(source):
    request = urllib.request.Request(source["url"], headers={
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/pdf,application/xhtml+xml,*/*;q=0.5",
    })
    try:
        with urllib.request.urlopen(request, timeout=18) as response:
            content_type = response.headers.get("Content-Type", "")
            # Official fact sheets and program reports are often PDFs >2 MB.
            # Stream a bounded PDF body rather than treating these as broken links.
            is_pdf = ("pdf" in content_type.lower() or
                      source["url"].split("?", 1)[0].lower().endswith(".pdf"))
            # Organizers sometimes publish thousands of accepted papers in
            # one official HTML catalogue. Allow bounded extended inspection
            # only for that specific source class, not arbitrary HTML.
            long_official_listing = (
                not is_pdf and
                source.get("kind") in {"official-history", "publisher-history"} and
                source["url"].split("?", 1)[0].rstrip("/").endswith("/AcceptedPapers")
            )
            max_bytes = (24 * 1024 * 1024 if is_pdf else
                         16 * 1024 * 1024 if long_official_listing else 2_000_000)
            body = response.read(max_bytes + 1)
            if len(body) > max_bytes:
                label = ("24 MiB PDF" if is_pdf else
                         "16 MiB official accepted-paper listing" if long_official_listing
                         else "2 MB HTML/other")
                return {"ok": False, "error": "Source exceeds "+label+" inspection limit; manual review"}
            final_url = response.geturl()
            if response.status != 200 or not body.strip():
                return {"ok": False, "error": "Empty or incomplete response"}
            if is_pdf and not body.lstrip().startswith(b"%PDF-"):
                return {"ok": False, "error": "Expected PDF but received a different resource"}
            result = {"ok": True, "status": response.status, "finalUrl": final_url,
                      "bytesRead": len(body)}
            if is_pdf:
                result["fingerprint"] = digest(body)
            elif "html" in content_type.lower():
                text, reader = visible(body)
                if len(text) < 35 or BLOCKED.search(text[:450]):
                    return {"ok": False, "error": "Challenge, placeholder or incomplete HTML"}
                original = urlsplit(source["url"]).hostname
                target = urlsplit(final_url).hostname
                if not target or original.removeprefix("www.") != target.removeprefix("www."):
                    return {"ok": False, "error": "Unexpected redirect host; verify canonical URL"}
                result["fingerprint"] = digest(text.encode())
                facts = signals(reader, source.get("kind"))
                if facts:
                    result["signals"] = facts
            else:
                return {"ok": False, "error": "Unexpected response type"}
            return result
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, HTTPException) as error:
        return {"ok": False, "error": str(error)[:250]}


def observe(sources, get, delay):
    """Fetch one batch per host. Only the caller updates the ordered snapshot."""
    batches = {}
    for index, source in enumerate(sources):
        host = (urlsplit(source["url"]).hostname or "").rstrip(".").removeprefix("www.")
        batches.setdefault(host, []).append((index, source))

    def scan_host(batch):
        observations = []
        for index, source in batch:
            if observations and delay > 0:
                time.sleep(delay)
            observations.append((index, get(source)))
        return observations

    # Schedule large sites first to avoid a long serial tail. Workers return
    # compact observations, never page bodies or mutable shared state.
    ordered = [None] * len(sources)
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        for batch in pool.map(scan_host, sorted(batches.values(), key=len, reverse=True)):
            for index, result in batch:
                ordered[index] = result
    return ordered


def inspect(sources, prior, get=fetch, *, delay=HOST_DELAY):
    # A fingerprint is comparable only with the same normalization rules.
    # Treat older cache snapshots as fresh baselines, not page changes.
    prior_version=prior.get("version")
    previous=(prior.get("sources",{})
              if prior_version==FINGERPRINT_VERSION else {})
    baseline_reset=bool(prior.get("sources")) and prior_version!=FINGERPRINT_VERSION
    snapshots=dict(previous)
    outages = dict(prior.get("outages", {}))
    now = datetime.now(timezone.utc).isoformat()
    rows=[]
    targets = [s for s in sources if s.get("kind") in MONITORED and s.get("monitor") is not False]
    for source, observed in zip(targets, observe(targets, get, delay)):
        entry={**observed,"id":source["id"],"url":source["url"],"kind":source["kind"]}
        old=previous.get(source["id"])
        sid = source["id"]
        if old and old.get("url") != source["url"]:
            old = None
            outages.pop(sid, None)
        new = observed.get("fingerprint")
        facts = observed.get("signals", [])
        before = (old or {}).get("signals", [])
        if before and not facts and observed.get("ok") and old.get("signalVersion") == SIGNAL_VERSION:
            entry.update(ok=False, error="Previously observed academic fields missing; verify page")
        if not entry.get("ok") or not new:
            outage = outages.get(sid, {})
            count = outage.get("count", 0) + 1
            outages[sid] = {"count":count, "since":outage.get("since", now)}
            entry.update(state="unreachable", failures=count, since=outages[sid]["since"])
            if count == FAILURE_THRESHOLD:
                entry["alert"] = "outage"
            rows.append(entry)
            continue

        if outages.pop(sid, {}).get("count", 0) >= FAILURE_THRESHOLD:
            entry["recovered"] = True
        current = {"url":source["url"], "fingerprint":new}
        if facts:
            current.update(signals=facts, signalVersion=SIGNAL_VERSION)
        if not old or (facts and old.get("signalVersion") != SIGNAL_VERSION):
            entry["state"] = "baseline_created"
        elif (facts == before if facts else new == old.get("fingerprint")):
            entry["state"] = "unchanged"
            entry["nonAcademicChange"] = bool(facts and new != old["fingerprint"])
        else:
            candidate = digest(json.dumps(facts).encode()) if facts else new
            entry["previousFingerprint"] = old.get("fingerprint")
            if facts:
                entry["removed"] = sorted(set(before) - set(facts))
                entry["added"] = sorted(set(facts) - set(before))
            if candidate == old.get("candidate"):
                entry["state"] = "changed"
            else:
                entry["state"] = "pending_confirmation"
                current = {**old,"candidate":candidate}
        snapshots[sid] = current
        rows.append(entry)
    kinds=("changed","unchanged","unreachable","baseline_created","pending_confirmation")
    counts={state:sum(row["state"]==state for row in rows) for state in kinds}
    report={"checkedAt":now,"fingerprintVersion":FINGERPRINT_VERSION,
            "baselineReset":baseline_reset,
            "policy":"Two successful observations confirm a changed page; no automatic deadline edits.",
            "total":len(rows),"summary":counts,
            "requiresReview":[r["id"] for r in rows if r["state"]=="changed" or r.get("alert")],
            "candidates":[r["id"] for r in rows if r["state"]=="pending_confirmation"],
            "networkProblems":[r["id"] for r in rows if r["state"]=="unreachable"],
            "results":rows}
    snapshot={"version":FINGERPRINT_VERSION,"updatedAt":now,"sources":snapshots,"outages":outages}
    return report,snapshot

def journal_platform(url):
    host = (urlsplit(url).hostname or "").rstrip(".").removeprefix("www.")
    # Society-branded Wiley journal sites share one delivery platform.
    if host.endswith(".onlinelibrary.wiley.com"):
        return "onlinelibrary.wiley.com"
    return host


def queue_notifications(prior, report):
    pending = list(prior.get("pendingDelivery", []))
    grouped = {}
    fresh = []
    for row in report["results"]:
        for action in ("changed", "outage", "recovered"):
            if not (row["state"] == action or row.get("alert") == action or
                    (action == "recovered" and row.get("recovered"))):
                continue
            item = {k: v for k, v in row.items() if k not in ("signals","finalUrl")}
            item.update(checkedAt=report["checkedAt"], action=action)
            if row.get("kind") == "journal-acceptance" and action in ("outage", "recovered"):
                host = journal_platform(row["url"])
                group = grouped.setdefault((host, action), {
                    "id": "journal-platform-" + host, "platform": host, "members": [],
                    "action": action, "checkedAt": report["checkedAt"]})
                group["members"].append({k: row[k] for k in ("id", "url", "failures", "since") if k in row})
            else:
                fresh.append(item)
    # Keep page-level state, errors and change reviews independent. Only the
    # delivery of simultaneous journal availability alerts is consolidated.
    for group in grouped.values():
        group["members"].sort(key=lambda x: x["id"])
    for item in [*fresh, *grouped.values()]:
        item["token"] = digest(json.dumps(item, sort_keys=True).encode())
        pending.append(item)
    return pending


def report_markdown(report):
    counts=report["summary"]
    lines=["## ElysiaTools academic source monitor","",
           f"Checked: {report['checkedAt']}","",
           f"- Curated sources scanned: **{report['total']}**",
           f"- New baselines: **{counts['baseline_created']}**",
           f"- Unchanged: **{counts['unchanged']}**",
           f"- Candidate content changes (one observation): **{counts['pending_confirmation']}**",
           f"- Confirmed changed pages needing review: **{counts['changed']}**",
           f"- HTTP/network/size failures: **{counts['unreachable']}**","",
           "A confirmed content change still **does not prove a date or acceptance rate changed**."]
    lines.append("- Content edits with unchanged academic signals: " +
                 str(sum(bool(r.get("nonAcademicChange")) for r in report["results"])))
    if report.get("baselineReset"):
        lines += ["", "Fingerprint normalization was upgraded; older cached digests",
                  "were reset as baselines rather than reported as changed pages."]
    for state,label in (("changed","Confirmed changes"),("pending_confirmation","Unconfirmed changes"),
                        ("unreachable","Request failures")):
        matching=[r for r in report["results"] if r["state"]==state]
        if matching:
            lines+=["","### "+label]
            for r in matching:
                lines.append(f"- [{r['id']}]({r['url']}) — {html.escape(r.get('error',state))}")
                if r.get("failures"):
                    lines.append(f"  - Consecutive failures: {r['failures']}")
    journals = [r for r in report["results"] if r.get("kind") == "journal-acceptance" and r["state"] == "unreachable"]
    if journals:
        lines += ["", "### Manual journal checks by publishing platform", "",
                  "Check the original pages before refreshing rates. No unavailable value was overwritten."]
        for host in sorted({journal_platform(r["url"]) for r in journals}):
            links = [f"[{r['id'].removeprefix('journal-rate-').rsplit('-', 1)[0]}]({r['url']})"
                     for r in journals if journal_platform(r["url"]) == host]
            lines.append(f"- **{host}** ({len(links)}) · " + ", ".join(links))
    return "\n".join(lines)+"\n"

def journal_sources(rows):
    # Multiple years for one journal may share one publisher page.
    seen = set()
    for row in rows:
        url = row["url"]
        if url.startswith("https://") and url not in seen:
            seen.add(url)
            yield {"kind":"journal-acceptance", "url":url,
                   "id":"journal-rate-" + row["journalId"] + "-" + digest(url.encode())[:8]}


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--baseline",default=".cache/source-health/previous.json")
    parser.add_argument("--snapshot",default=".cache/source-health/current.json")
    parser.add_argument("--output",default="source-health-report.json")
    parser.add_argument("--markdown",default="source-health-report.md")
    parser.add_argument("--daily", action="store_true", help="Only check official calls and conference series")
    parser.add_argument("--delay", type=float, default=HOST_DELAY,
                        help="Seconds between requests to the same host (default: 0.35)")
    args=parser.parse_args()
    sources=json.loads((ROOT/"data/sources.json").read_text(encoding="utf-8"))
    try:
        prior=json.loads(Path(args.baseline).read_text(encoding="utf-8"))
    except (OSError,json.JSONDecodeError):
        prior={}
    if args.daily:
        sources = [s for s in sources if s.get("kind") not in ARCHIVES]
    else:
        journal_file = ROOT / "data/journal-acceptance.json"
        if journal_file.exists():
            sources.extend(journal_sources(json.loads(journal_file.read_text(encoding="utf-8"))))
    report,snapshot=inspect(sources,prior,fetch,delay=args.delay)
    # Persist the exact messages before delivery. The publisher acknowledges
    # successful sends individually; failed sends survive changes on the site.
    snapshot["pendingDelivery"] = queue_notifications(prior, report)
    report["deliveries"] = snapshot["pendingDelivery"]
    for name,obj,is_json in (
        (args.output,report,True),(args.snapshot,snapshot,True),
        (args.markdown,report_markdown(report),False)
    ):
        target=Path(name)
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_text((json.dumps(obj,ensure_ascii=False,indent=2)+"\n")
                          if is_json else obj,encoding="utf-8")
    for row in report["results"]:
        if row["state"] in ("changed","unreachable"):
            print("::warning title=Academic source review::"+row["id"]+
                  " ("+row["state"]+")")
    print("Source monitor:",json.dumps(report["summary"]))

if __name__=="__main__":
    main()
