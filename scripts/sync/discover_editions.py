#!/usr/bin/env python3
"""Queue weekly organizer checks with optional revision-pinned CCFDDL leads.

Never follow community URLs or copy candidate values into published records.
"""
import argparse
from collections import defaultdict
from datetime import date, timedelta
import gzip
import io
import json
from pathlib import Path
import re
import tarfile
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
UPSTREAM = "https://github.com/ccfddl/ccf-deadlines"
LIMIT = 40 * 1024 * 1024


def read_archive(path):
    # Parse only small, regular YAML records in memory. Never extract to disk.
    import yaml
    if path.stat().st_size > 24 * 1024 * 1024:
        raise ValueError("Archive too large")
    with gzip.open(path, "rb") as raw:
        data = raw.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("Uncompressed snapshot too large")
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as archive:
        for n, member in enumerate(archive):
            if n >= 5000:
                raise ValueError("Too many archive entries")
            if not member.isfile() or member.size > 65536 or member.issparse():
                continue
            found = re.fullmatch(r"[\w-]+/((?:conference|accept_rates)/[\w-]+/[\w.+&-]+\.yml)", member.name)
            if not found:
                continue
            text = archive.extractfile(member).read().decode("utf-8")
            if any(isinstance(t, yaml.tokens.AliasToken) for t in yaml.scan(text)):
                continue
            records = yaml.safe_load(text)
            for record in records if isinstance(records, list) else [records]:
                if isinstance(record, dict) and isinstance(record.get("title"), str):
                    yield found[1], record


def normalize(title):
    return re.sub(r"[^a-z0-9]", "", title.lower())


def web_address(value):
    if not isinstance(value, str) or len(value) > 600:
        return None
    try:
        u = urlsplit(value)
        if u.scheme == "https" and u.hostname and not u.username and not u.password:
            return value
    except ValueError:
        pass
    return None


# Community dates are hints, never evidence used by the public catalogue.
# Match a complete timeline against one corresponding official track at a time.
DAY_KEYS = {"abstract_deadline": "abstract", "registration_deadline": "abstract",
            "deadline": "paper", "paper_deadline": "paper",
            "commitment_deadline": "commitment"}
SPECIAL = re.compile(r"\b(workshop|tutorial|demo|demonstration|poster|industry|industrial|"
                     r"doctoral|phd|art|competition|applied|dataset|experience|short)s?\b", re.I)
ROUND = re.compile(r"\b(?:cycle|round|c)\s*([0-9]+)\b|\b([0-9]+)(?:st|nd|rd|th)? (?:round|cycle)\b"
                   r"|\b(summer|spring|winter|fall|autumn)\b", re.I)
MAX_HINTS = 64
MAX_LEADS = 1000
MAX_REVIEWS = 120
RECHECK_DAYS = 30


def iso_day(value):
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def track_tags(text):
    text = re.sub(r"[_-]", " ", text.lower())
    for i, word in enumerate(("first", "second", "third", "fourth"), 1):
        text = re.sub(r"\b" + word + r"\b", str(i), text)
    label = SPECIAL.search(text)
    role = label[1] if label else None
    aliases = {"industrial": "industry", "demonstration": "demo", "autumn": "fall"}
    rounds = {next(v for v in match.groups() if v) for match in ROUND.finditer(text)}
    return aliases.get(role, role), {aliases.get(r, r) for r in rounds}


def compatible(track, label, explicit_track):
    text = f"{track.get('id', '')} {track.get('name', '')}"
    role, rounds = track_tags(text)
    expected, cycles = track_tags(label)
    if cycles and not (cycles & rounds):
        return False
    if expected:
        return role == expected
    if explicit_track:
        key = normalize(explicit_track)
        if key and key in (normalize(track.get("id", "")), normalize(track.get("name", ""))):
            return True
        if not cycles and key not in {"main", "mainconference", "research", "researchtrack",
                                      "full", "fullpapers", "regular", "papers", "primary"}:
            return False
    # A generic main-paper hint cannot be explained away by a workshop or poster.
    return track.get("role", "primary") == "primary" and not role


def timeline_hints(row, tracks, today):
    horizon = today + timedelta(days=400)
    hints = set()
    dated = False
    for timeline in row.get("timeline") or []:
        if not isinstance(timeline, dict):
            continue
        explicit = str(timeline.get("track") or row.get("track") or "")[:80]
        cycle = str(timeline.get("cycle") or timeline.get("round") or
                    row.get("cycle") or row.get("round") or "")
        label = " ".join(filter(None, [explicit, "cycle " + cycle if cycle else "",
                                       str(timeline.get("comment") or row.get("comment") or "")]))[:160]
        dates = set()
        for key, kind in DAY_KEYS.items():
            day = iso_day(timeline.get(key))
            if not day:
                continue
            dated = True
            if key == "deadline":
                if re.search(r"\bcommitment\b", label, re.I):
                    kind = "commitment"
                elif not timeline.get("abstract_deadline") and re.search(
                        r"\b(?:abstract|registration)(?: deadline)?$", label, re.I):
                    kind = "abstract"
            if today <= day <= horizon and day.year <= row["year"]:
                dates.add((day, kind))
        if not dates:
            continue
        unmatched = dates
        for track in tracks:
            if not compatible(track, label, explicit):
                continue
            if track.get("mode") == "rolling":
                # A rolling journal route has no missing fixed paper date.
                unmatched = set()
                break
            known = [(ev["kind"], iso_day(ev["original"])) for ev in track.get("events", [])]
            # A one-day zone conversion is plausible only for the same event kind.
            missing = {(d, k) for d, k in dates if not any(
                k == kind and local and abs((d - local).days) <= 1 for kind, local in known)}
            if len(missing) < len(unmatched):
                unmatched = missing
        hints.update((day.isoformat(), kind, label) for day, kind in unmatched)
    return hints, dated


def find_leads(catalogue, editions, history, records, today, revision):
    names, slugs = defaultdict(set), defaultdict(set)
    grades = {c["id"]: c.get("ccf") for c in catalogue}
    for conf in catalogue:
        names[normalize(conf["acronym"])].add(conf["id"])
        match = re.search(r"/db/conf/([^/?#]+)", conf.get("indexUrl") or "")
        if match:
            slugs[match[1].lower()].add(conf["id"])
    known = {(e["conferenceId"], e["year"]): e for e in editions}
    stats = {(e["conferenceId"], e["year"]) for e in history}
    groups = defaultdict(set)
    for path, record in records:
        from_name = names.get(normalize(record["title"]), set())
        slug = str(record.get("dblp") or "").lower()
        by_slug = slugs.get(slug, set()) if slug else set()
        ids = (from_name & by_slug) if from_name and by_slug else (by_slug or from_name)
        if len(ids) != 1:
            continue
        cid = next(iter(ids))
        conference = path.startswith("conference/")
        source = f"{UPSTREAM}/blob/{revision}/{path}"
        for row in record.get("confs" if conference else "accept_rates") or []:
            if not isinstance(row, dict) or type(row.get("year")) is not int:
                continue
            year = row["year"]
            url = web_address(row.get("link" if conference else "source"))
            if not url:
                continue
            if conference:
                if not today.year <= year <= today.year + 2:
                    continue
                edition = known.get((cid, year))
                finished = iso_day((edition or {}).get("meetingEnd"))
                if finished and finished < today:
                    continue
                hints, dated = timeline_hints(row, (edition or {}).get("tracks", []), today)
                if not hints and (edition or dated or year == today.year):
                    continue
                kind = "check-cycle" if edition else "edition"
            else:
                if not today.year - 1 <= year <= today.year + 1 or (cid, year) in stats:
                    continue
                if not row.get("accepted"):
                    continue
                kind, hints = "acceptance", set()
            for day, event, label in hints or {("", "", "")}:
                groups[kind, cid, year].add((day, event, label, url, source))

    leads = []
    for (kind, cid, year), group in groups.items():
        # Preserve the historic scalar fields for clients of the original report.
        ordered = sorted(group, key=lambda h: (not h[0], h))
        day, _, _, url, source = ordered[0]
        leads.append({
            "kind": kind, "conferenceId": cid, "year": year, "ccf": grades[cid],
            "status": "unverified", "candidateUrl": url,
            "communityDateHint": day or None, "source": source,
            "hintCount": len(group),
            "hints": [{"date": d or None, "kind": k or None, "label": label,
                       "candidateUrl": link, "source": ref}
                      for d, k, label, link, ref in ordered[:MAX_HINTS]],
        })
    return sorted(leads, key=lambda x: (
        x["communityDateHint"] or "9999", x["kind"] == "acceptance",
        x["ccf"] or "Z", -x["year"], x["conferenceId"]))


def weekly_review_queue(catalogue, editions, today, reviews=None, sources=()):
    """Recheck published evidence independently of the community feed."""
    grades = {c["id"]: c.get("ccf") for c in catalogue}
    urls = {s["id"]: web_address(s.get("url")) for s in sources}
    reviews = reviews or {}
    target = reviews.get("year", today.year)
    if target < today.year:
        target, reviews = today.year, {}
    gaps = {g["conferenceId"]: g for g in reviews.get("gaps", [])}
    known = {(e["conferenceId"], e["year"]) for e in editions}
    due = today - timedelta(days=RECHECK_DAYS)
    horizon = today + timedelta(days=30)
    queue = []

    def add(kind, cid, year, verified, source, fallback=None, **detail):
        queue.append({"kind": kind, "conferenceId": cid, "year": year,
                      "ccf": grades.get(cid), "verifiedAt": verified, "sourceId": source,
                      "sourceUrl": urls.get(source) or web_address(fallback), **detail})

    for edition in editions:
        cid, year = edition["conferenceId"], edition["year"]
        end = iso_day(edition.get("meetingEnd"))
        if year < today.year or (end and end < today):
            continue
        verified = edition.get("verifiedAt")
        stale = (iso_day(verified) or date.min) <= due
        for track in edition.get("tracks", []):
            if track.get("mode") == "rolling":
                continue
            primary = track.get("role", "primary") == "primary"
            source = track.get("sourceId") or edition.get("sourceId")
            events = [ev for ev in track.get("events", []) if ev["kind"] in ("abstract", "paper")]
            future = []
            for event in events:
                day = iso_day(event["original"])
                # Retain a known AoE/Pacific deadline if its UTC day is still current.
                if not day or (iso_day(event.get("utc")) or day) < today:
                    continue
                future.append((day, event))
            upcoming = [(day, event) for day, event in future if day <= horizon]
            for day, event in upcoming:
                add("deadline", cid, year, verified, event.get("sourceId") or source,
                    edition.get("website"), trackId=track.get("id"), eventKind=event["kind"],
                    date=day.isoformat(), role=track.get("role", "primary"))
            if not primary or upcoming:
                continue
            if not events and track.get("pending"):
                add("pending", cid, year, verified, source, edition.get("website"),
                    trackId=track.get("id"), reason=" / ".join(track["pending"])[:240])
            elif stale and (future or not events):
                add("stale", cid, year, verified, source, edition.get("website"),
                    trackId=track.get("id"), date=min((d.isoformat() for d, _ in future), default=None))

    for conf in catalogue:
        cid = conf["id"]
        if grades[cid] != "A" or (cid, target) in known:
            continue
        gap = gaps.get(cid, {})
        verified = gap.get("verifiedAt") or (reviews.get("checkedAt") if gap else None)
        if (iso_day(verified) or date.min) > due:
            continue
        add("unverified-a", cid, target, verified, gap.get("sourceId"), conf.get("website"),
            reason=gap.get("reason") or "No verified annual edition")
    priority = {"deadline": 0, "pending": 1, "stale": 2, "unverified-a": 3}
    return sorted(queue, key=lambda x: (priority[x["kind"]], x.get("date") or "9999",
                 x.get("role") == "special", x["ccf"] or "Z", x.get("verifiedAt") or "",
                 x["conferenceId"], x["year"], x.get("trackId") or "", x.get("eventKind") or ""))


def data(name):
    return json.loads((ROOT / "data" / (name + ".json")).read_text(encoding="utf-8"))


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path, nargs="?")
    parser.add_argument("revision", nargs="?")
    parser.add_argument("--official-only", action="store_true",
                        help="Use the curated schedule without a CCFDDL archive or PyYAML")
    args = parser.parse_args(argv)
    if args.official_only and (args.archive or args.revision):
        parser.error("--official-only does not accept an archive")
    if bool(args.archive) != bool(args.revision):
        parser.error("Pass both archive and revision, or neither")
    if args.revision and not re.fullmatch("[a-f0-9]{40}", args.revision):
        raise ValueError("Invalid source revision")

    today = date.today()
    catalogue, editions = data("conferences"), data("editions")
    try:
        reviews = data("edition-reviews")
    except FileNotFoundError:
        reviews = {}
    queue = weekly_review_queue(catalogue, editions, today, reviews, data("sources"))
    leads, status = [], "not-requested"
    if args.archive:
        try:
            records = list(read_archive(args.archive))
            if sum(path.startswith("conference/") for path, _ in records) < 250:
                raise ValueError("Incomplete CCFDDL directory")
        except Exception as exc:
            # Never mistake a failed or malformed feed for zero community leads.
            status = "unavailable"
            print(f"Community feed unavailable ({type(exc).__name__}). Official queue retained.")
        else:
            leads = find_leads(catalogue, editions, data("acceptance"), records, today, args.revision)
            status = "available"

    report = {"revision": args.revision, "asOf": today.isoformat(), "communityStatus": status,
              "candidateCount": len(leads), "candidates": leads[:MAX_LEADS],
              "officialReviewCount": len(queue), "officialReviewQueue": queue[:MAX_REVIEWS]}
    Path("edition-candidates.json").write_text(json.dumps(
        report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    lines = ["## Weekly organizer review", "",
             f"{len(queue)} checks. Up to {MAX_REVIEWS} in the edition-candidates artifact."]
    for category, limit in (("deadline", 15), ("pending", 5), ("stale", 5), ("unverified-a", 5)):
        group = [item for item in queue if item["kind"] == category]
        if not group:
            continue
        lines += ["", f"### {category} ({len(group)})", ""]
        for item in group[:limit]:
            label = f"{item['conferenceId']} {item['year']}"
            if item.get("sourceUrl"):
                label = f"[{label}]({item['sourceUrl']})"
            detail = " · ".join(str(v) for v in (
                item["ccf"], item.get("trackId"), item.get("eventKind"),
                item.get("date"), item.get("reason")) if v)
            lines.append(f"- {label} · {detail}")
    lines += ["", "## Community leads for official review", "",
              f"CCFDDL status: {status}. Unverified hints only. Check the organizer's page before adding data.",
              f"Found {len(leads)} candidates. Up to {MAX_LEADS} in the edition-candidates artifact."]
    for kind in ("edition", "check-cycle", "acceptance"):
        group = [r for r in leads if r["kind"] == kind]
        if group:
            lines += ["", "### " + kind.capitalize(), ""]
        for r in group[:20]:
            lines.append(f"- [{r['conferenceId']} {r['year']}]({r['source']}) · "
                         f"{r['ccf'] or '—'} · {r['communityDateHint'] or 'undated'} · {r['hintCount']} hints")
    summary = "\n".join(lines) + "\n"
    Path("edition-candidates.md").write_text(summary, encoding="utf-8")
    print(summary)


if __name__ == "__main__":
    main()
