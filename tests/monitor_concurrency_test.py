import importlib.util
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/sync/check_sources.py"
spec = importlib.util.spec_from_file_location("source_monitor", SCRIPT)
monitor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitor)


def source(key, host, kind="official-cfp"):
    return {"id": key, "url": f"https://{host}/{key}", "kind": kind}


def success(row):
    return {"ok": True, "fingerprint": row["id"]}


class MonitorConcurrencyTest(unittest.TestCase):
    def test_parallel_hosts_preserve_input_order_and_throttle_aliases(self):
        rows = [source("first", "www.Site.org"), source("other", "other.org"),
                source("second", "site.org.:443"), source("last", "site.org")]
        other_finished = threading.Event()
        trace = []

        def request(row):
            if row["id"] == "other":
                other_finished.set()
            else:
                trace.append(row["id"])
                if row["id"] == "first":
                    self.assertTrue(other_finished.wait(timeout=5))
            return success(row)

        with patch.object(monitor.time, "sleep", side_effect=trace.append):
            report, state = monitor.inspect(rows, {}, request)
        self.assertEqual(trace, ["first", 0.35, "second", 0.35, "last"])
        expected = [row["id"] for row in rows]
        self.assertEqual([r["fingerprint"] for r in report["results"]], expected)
        self.assertEqual(list(state["sources"]), expected)

    def test_concurrency_is_bounded_and_workers_are_reused(self):
        rows = [source(str(i), f"h{i}.example.org") for i in range(30)]
        workers = set()
        lock = threading.Lock()
        limit = monitor.MAX_WORKERS
        self.assertIn(limit, (5, 6))
        ready = threading.Barrier(limit, timeout=5)

        def request(row):
            with lock:
                workers.add(threading.get_ident())
            if int(row["id"]) < limit:
                ready.wait()
            return success(row)

        report, _ = monitor.inspect(rows, {}, request)
        self.assertEqual(len(workers), limit)
        self.assertEqual(report["total"], len(rows))

    def test_same_host_timeout_keeps_candidate_and_continues_batch(self):
        rows = [source("slow", "example.org"), source("fast", "example.org")]
        prior = {"version": monitor.FINGERPRINT_VERSION, "sources": {
            "slow": {"url": rows[0]["url"], "fingerprint": "old", "candidate": "next"},
            "fast": {"url": rows[1]["url"], "fingerprint": "old", "candidate": "fast"},
        }, "outages": {"slow": {"count": 2, "since": "2026-12-24"}}}

        def request(row):
            return monitor.fetch(row) if row["id"] == "slow" else success(row)

        with patch.object(monitor.urllib.request, "urlopen", side_effect=TimeoutError("timed out")) as http:
            report, state = monitor.inspect(rows, prior, request, delay=0)
        self.assertEqual(http.call_args.kwargs["timeout"], 18)
        self.assertEqual(state["sources"]["slow"], prior["sources"]["slow"])
        self.assertEqual(state["sources"]["fast"]["fingerprint"], "fast")
        self.assertEqual(report["requiresReview"], ["slow", "fast"])
        actions = monitor.queue_notifications(prior, report)
        self.assertEqual([item["action"] for item in actions], ["outage", "changed"])

    def test_daily_and_full_cli_filter_before_network_requests(self):
        rows = [source("cfp", "example.org"), source("series", "example.org", "official-series"),
                source("archive", "example.org", "official-history"),
                source("publisher", "example.org", "publisher-history"),
                source("ccf", "example.org", "classification"),
                source("jif", "example.org", "publisher-metric"),
                {**source("disabled", "example.org"), "monitor": False}]
        rate = {"url": "https://example.org/rate", "journalId": "demo"}
        with TemporaryDirectory() as temp:
            root = Path(temp)
            data = root / "data"
            data.mkdir()
            (data / "sources.json").write_text(json.dumps(rows))
            (data / "journal-acceptance.json").write_text(json.dumps([rate, rate]))
            args = [str(SCRIPT), "--delay", "0", "--baseline", str(root / "prior.json"),
                    "--output", str(root / "report.json"), "--snapshot", str(root / "state.json"),
                    "--markdown", str(root / "report.md")]
            for mode in (["--daily"], []):
                with self.subTest(mode=mode), patch.object(monitor, "ROOT", root), \
                        patch.object(sys, "argv", args + mode), \
                        patch.object(monitor, "fetch", side_effect=success) as get:
                    monitor.main()
                    paths = [call.args[0]["url"].split("/")[-1] for call in get.call_args_list]
                    expected = ["cfp", "series"]
                    if not mode:
                        expected.extend(["archive", "publisher", "rate"])
                    self.assertEqual(paths, expected)


if __name__ == "__main__":
    unittest.main()
