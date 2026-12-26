#!/usr/bin/env python3
"""Publish review items independently and acknowledge each successful delivery."""
import json
import os
import subprocess
import sys
from pathlib import Path

TITLE_PREFIX = "[Source review] "
OUTAGE_PREFIX = "[Source availability] "


def review_title(row):
    return (OUTAGE_PREFIX if row.get("action") in ("outage", "recovered") else TITLE_PREFIX) + row["id"]


def review_body(row, checked_at):
    kind = row.get("action", "changed")
    details = [f"Observed (UTC): {row.get('checkedAt', checked_at)}"]
    if row.get("members"):
        details.insert(0, f"Journal platform: {row['platform']}")
        details.append("Manual verification needed for these journal pages. Prior observations retained."
                       if kind == "outage" else
                       "These pages responded again. This does not establish recovery of the entire platform.")
        links = []
        for member in row["members"]:
            label = f"- [{member['id']}]({member['url']})"
            if kind == "outage":
                label += f" · {member['failures']} consecutive failures since {member['since']}"
            links.append(label)
        details.append("\n".join(links))
    elif kind == "outage":
        details += [f"Failed {row['failures']} consecutive checks since {row['since']}.",
                    "Check availability, redirects and expected academic content. The previous good snapshot was retained."]
    elif kind == "recovered":
        details.append("A valid source response was received again. Please verify any outstanding changes.")
    else:
        details += [f"Previous fingerprint: `{row.get('previousFingerprint', 'unknown')}`",
                    f"Current fingerprint: `{row.get('fingerprint', 'unknown')}`"]
        for field, label in [("removed", "Previous evidence"), ("added", "New evidence")]:
            values = row.get(field, [])
            if values:
                details.append("**" + label + "**")
                # Never render untrusted snippets as markup, links or @mentions.
                details.append("\n".join("    " + line.replace("@", "＠") for line in values[:8]))
                if len(values) > 8:
                    details.append("More changes in the Actions source-health-report artifact.")
        details.append("Check the official edition, track, time zone and count denominator. "
                       "Page changes alone do not justify editing data.")
    if not row.get("members"):
        details.insert(0, f"Source: {row['url']}")
    if row.get("token"):
        details.append("<!-- elysia-source-" + row["token"] + " -->")
    return "\n\n".join(details) + "\n"


def make_plan(report, existing):
    by_title = {item["title"]: item for item in existing}
    plan = []
    for row in report.get("deliveries", report.get("results", [])):
        if row.get("action") not in ("outage", "recovered", "changed") and row.get("state") != "changed":
            continue
        title = review_title(row)
        current = by_title.get(title)
        action = "create" if not current else "comment" if current["state"] == "OPEN" else "reopen"
        if row.get("action") == "recovered" and action != "comment":
            action = "skip"
        plan.append({"action": action, "number": current.get("number") if current else None,
                     "title": title, "body": review_body(row, report["checkedAt"])})
    return plan


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True, timeout=60)


def deliver(report, state_path, repo):
    snapshot = json.loads(state_path.read_text(encoding="utf-8"))
    queue = snapshot["pendingDelivery"]
    if not queue:
        print("No pending source notifications.")
        return
    existing = json.loads(gh("issue", "list", "--repo", repo, "--state", "all",
                             "--limit", "500", "--json", "number,title,state"))
    # A timeout after GitHub received a write can leave the local queue intact.
    # Check the marker before retrying and preserve prior human review history.
    while queue:
        row = queue[0]
        item = make_plan({"checkedAt":report["checkedAt"], "deliveries":[row]}, existing)[0]
        number = str(item["number"])
        action = item["action"]
        if action in ("comment", "reopen"):
            previous = gh("issue", "view", number, "--repo", repo, "--json", "body,comments")
            if "elysia-source-" + row["token"] in previous:
                action = "skip"
        if action == "create":
            url = gh("issue", "create", "--repo", repo, "--title", item["title"],
                     "--body", item["body"]).strip()
            number = url.rsplit("/", 1)[-1]
            existing.append({"number":int(number), "title":item["title"], "state":"OPEN"})
        elif action != "skip":
            if action == "reopen":
                gh("issue", "reopen", number, "--repo", repo)
                for prior in existing:
                    if str(prior["number"]) == number:
                        prior["state"] = "OPEN"
            gh("issue", "comment", number, "--repo", repo, "--body", item["body"])
        print(action, item["title"], number)
        queue.pop(0)
        tmp = state_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(snapshot, ensure_ascii=False), encoding="utf-8")
        tmp.replace(state_path)


if __name__ == "__main__":
    path = Path(sys.argv[1] if len(sys.argv) > 1 else "source-health-report.json")
    state = Path(sys.argv[2] if len(sys.argv) > 2 else ".cache/source-health/current.json")
    deliver(json.loads(path.read_text(encoding="utf-8")), state, os.environ["GITHUB_REPOSITORY"])
