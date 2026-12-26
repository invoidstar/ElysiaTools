#!/usr/bin/env python3
"""Generate read-only review leads from a revision-pinned CCFDDL archive.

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


def find_leads(catalogue, editions, history, records, today, revision):
    names, slugs = defaultdict(set), defaultdict(set)
    for conf in catalogue:
        names[normalize(conf["acronym"])].add(conf["id"])
        match = re.search(r"/db/conf/([^/?#]+)", conf.get("indexUrl") or "")
        if match:
            slugs[match[1].lower()].add(conf["id"])
    known = {}
    for edition in editions:
        known[edition["conferenceId"], edition["year"]] = {
            date.fromisoformat(event["original"][:10])
            for track in edition.get("tracks", []) for event in track["events"]
            if event["kind"] in {"abstract", "paper", "commitment"}
        }
    stats = {(e["conferenceId"], e["year"]) for e in history}
    leads = {}
    for path, record in records:
        title = normalize(record["title"])
        from_name = names.get(title, set())
        slug = str(record.get("dblp") or "").lower()
        by_slug = slugs.get(slug, set()) if slug else set()
        ids = (from_name & by_slug) if from_name and by_slug else (by_slug or from_name)
        if len(ids) != 1:
            continue
        cid = next(iter(ids))
        kind = "edition" if path.startswith("conference/") else "acceptance"
        for row in record.get("confs" if kind == "edition" else "accept_rates") or []:
            lead_kind = kind
            if not isinstance(row, dict) or type(row.get("year")) is not int:
                continue
            year = row["year"]
            if kind == "edition":
                if not today.year <= year <= today.year + 2:
                    continue
                url = web_address(row.get("link"))
                if not url:
                    continue
                # Community dates are used only to prioritize review.
                future = []
                for t in row.get("timeline") or []:
                    if isinstance(t, dict):
                        for key in ["abstract_deadline", "deadline"]:
                            try:
                                day = date.fromisoformat(str(t.get(key))[:10])
                            except ValueError:
                                continue
                            if today - timedelta(days=1) <= day <= today + timedelta(days=400):
                                future.append(day.isoformat())
                if (cid, year) in known:
                    # Tolerate differences in community timezone presentation.
                    existing = known[cid, year]
                    future = [d for d in future if all(
                        abs((date.fromisoformat(d) - local).days) > 1 for local in existing)]
                    if not future:
                        continue
                    lead_kind = "check-cycle"
                if year == today.year and not future:
                    continue
            else:
                if not today.year - 1 <= year <= today.year + 1 or (cid, year) in stats:
                    continue
                url = web_address(row.get("source"))
                if not url or not row.get("accepted"):
                    continue
                future = []
            leads.setdefault((lead_kind, cid, year), {
                "kind":lead_kind, "conferenceId":cid, "year":year, "status":"unverified",
                "candidateUrl":url, "communityDateHint":min(future, default=None),
                "source":f"{UPSTREAM}/blob/{revision}/{path}"
            })
    return sorted(leads.values(), key=lambda x: (x["kind"] != "edition",
                  x["communityDateHint"] or "9999", -x["year"], x["conferenceId"]))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("revision")
    args = parser.parse_args()
    if not re.fullmatch("[a-f0-9]{40}", args.revision):
        raise ValueError("Invalid source revision")
    records = list(read_archive(args.archive))
    if sum(path.startswith("conference/") for path, _ in records) < 250:
        raise ValueError("Incomplete CCFDDL directory")
    def data(name):
        return json.loads((ROOT / "data" / (name + ".json")).read_text(encoding="utf-8"))
    today = date.today()
    leads = find_leads(data("conferences"), data("editions"), data("acceptance"),
                       records, today, args.revision)
    Path("edition-candidates.json").write_text(json.dumps({
        "revision":args.revision, "asOf":today.isoformat(), "candidates":leads
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = ["## Community leads for official review", "",
             "Unverified CCFDDL hints only. Check the organizer's page before adding data.",
             f"Found {len(leads)} candidates. Full list in the edition-candidates artifact."]
    for kind in ("edition", "check-cycle", "acceptance"):
        lines += ["", "### " + kind.capitalize(), ""]
        group = [r for r in leads if r["kind"] == kind]
        lines.extend(f"- [{r['conferenceId']} {r['year']}]({r['source']})" for r in group[:20])
    summary = "\n".join(lines) + "\n"
    Path("edition-candidates.md").write_text(summary, encoding="utf-8")
    print(summary)


if __name__ == "__main__":
    main()
