import importlib.util
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
monitor=load("source_monitor","scripts/sync/check_sources.py")
review=load("source_review","scripts/sync/report_source_changes.py")

class SourceHealthTest(unittest.TestCase):
    def setUp(self):
        self.sources=[{"id":"example","kind":"official-cfp",
                       "url":"https://example.org/cfp"},
                      {"id":"archive","kind":"community-history",
                       "url":"https://example.org/archive"}]
        self.prior={"version":monitor.FINGERPRINT_VERSION,"sources":{"example":{"url":"https://example.org/cfp",
                                           "fingerprint":"original"}}}

    def seen(self,result,prior=None):
        return monitor.inspect(self.sources,prior if prior is not None else self.prior,
                               lambda _:{"ok":True,"fingerprint":result})

    def test_old_fingerprint_version_must_rebaseline_without_alerts(self):
        previous={"version":3,"sources":{
            "example":{"url":"https://example.org/cfp","fingerprint":"legacy-hash"}
        }}
        report,snapshot=self.seen("new-v4-hash",previous)
        self.assertTrue(report["baselineReset"])
        self.assertEqual(report["fingerprintVersion"],4)
        self.assertEqual(report["summary"]["baseline_created"],1)
        self.assertFalse(report["requiresReview"])
        self.assertEqual(snapshot["version"],4)
        self.assertEqual(snapshot["sources"]["example"]["fingerprint"],"new-v4-hash")
        # Subsequent observations compare against the new semantics normally.
        second,_=self.seen("new-v4-hash",snapshot)
        self.assertFalse(second["baselineReset"])
        self.assertEqual(second["summary"]["unchanged"],1)

    def test_first_baseline_then_confirmation_then_review(self):
        first,stable=self.seen("different",{})
        self.assertEqual(first["summary"]["baseline_created"],1)
        changed,provisional=self.seen("different")
        self.assertFalse(changed["requiresReview"])
        self.assertEqual(changed["summary"]["pending_confirmation"],1)
        self.assertEqual(provisional["sources"]["example"]["fingerprint"],"original")
        confirmed,updated=self.seen("different",provisional)
        self.assertEqual(confirmed["requiresReview"],["example"])
        self.assertEqual(updated["sources"]["example"]["fingerprint"],"different")
        no_change,_=self.seen("different",updated)
        self.assertFalse(no_change["requiresReview"])

    def test_one_off_dynamic_change_does_not_trigger_issue(self):
        _,provisional=self.seen("clock-1")
        report,snapshot=self.seen("clock-2",provisional)
        self.assertFalse(report["requiresReview"])
        self.assertEqual(snapshot["sources"]["example"]["fingerprint"],"original")
        recovered,restored=self.seen("original",snapshot)
        self.assertEqual(recovered["summary"]["unchanged"],1)
        self.assertNotIn("candidate",restored["sources"]["example"])

    def test_http_429_preserves_last_fingerprint_and_candidate(self):
        _,candidate=self.seen("new")
        report,restored=monitor.inspect(self.sources,candidate,
                                         lambda _:{"ok":False,"error":"HTTP 429"})
        self.assertFalse(report["requiresReview"])
        self.assertEqual(report["networkProblems"],["example"])
        self.assertEqual(restored["sources"]["example"],candidate["sources"]["example"])

    def test_explicitly_unmonitored_verified_archive_is_skipped(self):
        sources=[
            {"id":"official-pdf","kind":"official-history",
             "url":"https://example.org/official-30mb.pdf","monitor":False},
            {"id":"cfp","kind":"official-cfp","url":"https://example.org/cfp"},
        ]
        calls=[]
        def fake_get(source):
            calls.append(source["id"])
            return {"ok":True,"fingerprint":"stable"}
        report,snapshot=monitor.inspect(sources,{},fake_get)
        self.assertEqual(calls,["cfp"])
        self.assertEqual(report["total"],1)
        self.assertNotIn("official-pdf",snapshot["sources"])

    def test_html_fingerprint_ignores_scripts_and_whitespace(self):
        a=monitor.fingerprint(b"<p>Submission date: A  B</p><script>123</script>","text/html")
        b=monitor.fingerprint(b"<p>Submission date: A B</p><script>456</script>","text/html")
        self.assertEqual(a,b)

    def test_live_countdown_and_site_chrome_do_not_create_false_change(self):
        before=(
            b'<nav><p>Latest announcement A</p></nav>'
            b'<main><p>Paper deadline Sep 25, 2026 AoE</p>'
            b'<span>05 weeks 06 days 18:01:49</span></main>'
            b'<footer><p>News A</p></footer>'
        )
        after=(
            b'<nav><p>Latest announcement B</p></nav>'
            b'<main><p>Paper deadline Sep 25, 2026 AoE</p>'
            b'<span>05 weeks 06 days 18:34:32</span></main>'
            b'<footer><p>News B</p></footer>'
        )
        self.assertEqual(
            monitor.fingerprint(before,"text/html"),
            monitor.fingerprint(after,"text/html"),
        )
        changed=after.replace(b"Sep 25, 2026",b"Sep 26, 2026")
        self.assertNotEqual(
            monitor.fingerprint(before,"text/html"),
            monitor.fingerprint(changed,"text/html"),
        )

    def test_regular_absolute_times_remain_safety_sensitive(self):
        old=b"<main><p>Paper deadline Jan 11 2027 23:59 AoE</p></main>"
        new=b"<main><p>Paper deadline Jan 12 2027 23:59 AoE</p></main>"
        self.assertNotEqual(
            monitor.fingerprint(old,"text/html"),
            monitor.fingerprint(new,"text/html"),
        )

    def test_changed_page_issues_are_separate_and_not_overwritten(self):
        report={"checkedAt":"2026-10-26T00:00:00Z","results":[
            {"id":"icra-27","kind":"official-cfp","url":"https://example.org/a",
             "state":"changed","fingerprint":"2","previousFingerprint":"1"},
            {"id":"iccv-27","kind":"official-cfp","url":"https://example.org/b",
             "state":"changed","fingerprint":"4","previousFingerprint":"3"}]}
        planned=review.make_plan(report,[{"number":7,"title":"[Source review] icra-27",
                                          "state":"OPEN"}])
        self.assertEqual([x["action"] for x in planned],["comment","create"])
        self.assertEqual(planned[0]["number"],7)
        self.assertEqual(planned[1]["title"],"[Source review] iccv-27")
        planned2=review.make_plan(report,[{"number":8,"title":"[Source review] iccv-27",
                                           "state":"CLOSED"}])
        self.assertEqual(planned2[1]["action"],"reopen")
        self.assertEqual(len(review.make_plan({"checkedAt":"now","results":[]},[])),0)

    def test_official_pdf_over_2mb_can_be_monitored(self):
        # Previously several publisher/organizer PDFs were silently
        # classified unreachable solely for exceeding the HTML size cap.
        from unittest.mock import patch
        blob=b"%PDF-1.7"+b"x"*(2_000_010-len(b"%PDF-1.7"))
        class PdfResponse:
            status=200
            headers={"Content-Type":"application/pdf"}
            def __enter__(self): return self
            def __exit__(self,*args): return False
            def read(self,n): return blob[:n]
            def geturl(self): return "https://example.org/official.pdf"
        with patch.object(monitor.urllib.request,"urlopen",return_value=PdfResponse()):
            result=monitor.fetch({"url":"https://example.org/official.pdf"})
        self.assertTrue(result["ok"])
        self.assertEqual(result["bytesRead"],len(blob))
        self.assertEqual(len(result["fingerprint"]),64)

    def test_html_over_2mb_is_still_capped(self):
        from unittest.mock import patch
        class LargeHtml:
            status=200
            headers={"Content-Type":"text/html"}
            def __enter__(self): return self
            def __exit__(self,*args): return False
            def read(self,n): return b"x"*n
        with patch.object(monitor.urllib.request,"urlopen",return_value=LargeHtml()):
            result=monitor.fetch({"url":"https://example.org/giant.html"})
        self.assertFalse(result["ok"])
        self.assertIn("2 MB",result["error"])

    def test_large_accepted_paper_catalogue_gets_bounded_exception(self):
        from unittest.mock import patch
        class LongOfficialPage:
            status=200
            headers={"Content-Type":"text/html; charset=utf-8"}
            def __enter__(self): return self
            def __exit__(self,*args): return False
            def read(self,n): return b"<p>CVPR 2023 Statistics</p>"+b"x"*(2_200_000-27)
            def geturl(self): return "https://cvpr.thecvf.com/Conferences/2023/AcceptedPapers"
        source={"url":"https://cvpr.thecvf.com/Conferences/2023/AcceptedPapers",
                "kind":"official-history"}
        with patch.object(monitor.urllib.request,"urlopen",return_value=LongOfficialPage()):
            result=monitor.fetch(source)
        self.assertTrue(result["ok"])
        self.assertTrue(result["bytesRead"]>2_000_000)

    def test_deadline_signals_ignore_news_and_detect_zone_or_date_changes(self):
        def page(body):
            text, reader = monitor.visible(body.encode())
            return {"ok":True, "fingerprint":monitor.digest(text.encode()),
                    "signals":monitor.signals(reader, "official-cfp")}

        def observed(body, prior):
            return monitor.inspect(self.sources, prior, lambda _:page(body))

        html = ("<h2>Research Track</h2><p>Sponsors A</p>"
                "<table><tr><td>Paper deadline</td><td>Jan 12, 2027 23:59 AoE</td></tr></table>")
        first, stable = observed(html, self.prior)
        self.assertEqual(first["summary"]["baseline_created"], 1)
        changed_news, stable = observed(html.replace("Sponsors A", "Sponsors B"), stable)
        self.assertTrue(changed_news["results"][0]["nonAcademicChange"])
        self.assertFalse(changed_news["requiresReview"])
        moved = html.replace("Jan 12", "Jan 15").replace("AoE", "UTC")
        _, pending = observed(moved, stable)
        confirmed, _ = observed(moved.replace("Sponsors A", "New sponsor"), pending)
        self.assertEqual(confirmed["requiresReview"], ["example"])
        issue = review.make_plan(confirmed, [])[0]["body"]
        self.assertIn("Jan 12, 2027 23:59 AoE", issue)
        self.assertIn("Jan 15, 2027 23:59 UTC", issue)
        missing, snapshot = observed("<p>Updated website</p>", stable)
        self.assertEqual(missing["networkProblems"], ["example"])
        self.assertEqual(snapshot["sources"],stable["sources"])

    def test_struck_dates_and_navigation_are_excluded_from_signals(self):
        _, reader = monitor.visible(b"<nav>Deadline May 14</nav><p>Paper submission deadline "
                                    b"<del>January 4</del> January 11 AoE</p>")
        self.assertEqual(monitor.signals(reader, "official-cfp"), ["Paper submission deadline January 11 AoE"])

    def test_journal_sources_group_years_and_detect_publisher_statistics(self):
        item = {"journalId":"sample", "url":"https://example.org/stats"}
        sources = list(monitor.journal_sources([{**item, "year":2025}, {**item,"year":2026}]))
        self.assertEqual(len(sources), 1)
        self.assertIn(sources[0]["kind"], monitor.ARCHIVES)
        _, reader = monitor.visible(b"<p>Acceptance rate: 25.1%</p>")
        self.assertEqual(monitor.signals(reader, sources[0]["kind"]), ["Acceptance rate: 25.1%"])

    def test_unreachable_page_alert_once_then_recovery(self):
        snapshot = self.prior
        alerts = []
        for _ in range(6):
            report,snapshot = monitor.inspect(self.sources,snapshot,
                                              lambda _: {"ok":False, "error":"Timeout"})
            alerts.extend(monitor.queue_notifications({}, report))
        self.assertEqual([r["action"] for r in alerts], ["outage"])
        self.assertEqual(alerts[0]["failures"],3)
        self.assertEqual(snapshot["sources"],self.prior["sources"])
        report,snapshot = self.seen("original",snapshot)
        pending = monitor.queue_notifications({}, report)
        self.assertEqual(pending[0]["action"], "recovered")
        self.assertFalse(snapshot["outages"])
        plan = review.make_plan({**report, "deliveries":pending}, [])
        self.assertEqual(plan[0]["action"], "skip")

    def test_placeholder_or_html_masquerading_as_pdf_is_rejected(self):
        from unittest.mock import patch, MagicMock
        for url,body in [("https://example.org/a", b"<p>Please wait while we verify you are human ...</p>"),
                         ("https://example.org/paper.pdf", b"HTML placeholder response")]:
            response = MagicMock(status=200,headers={"Content-Type":"text/html"})
            response.__enter__.return_value = response
            response.geturl.return_value = url
            response.read.return_value = body
            with patch.object(monitor.urllib.request, "urlopen", return_value=response):
                self.assertFalse(monitor.fetch({"url":url})["ok"])

    def test_partial_delivery_failure_retries_only_missing_notifications(self):
        import json
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        _, provisional = self.seen("new")
        report, _ = self.seen("new", provisional)
        report["results"].append({**report["results"][0],"id":"other"})
        todo = monitor.queue_notifications({},report)
        with TemporaryDirectory() as base:
            path = Path(base) / "state.json"
            path.write_text(json.dumps({"pendingDelivery":todo}))
            with patch.object(review, "gh", side_effect=["[]","https://example.org/1",OSError("network")]):
                with self.assertRaises(OSError):
                    review.deliver(report,path,"owner/repo")
            retained = json.loads(path.read_text())
            retry = monitor.queue_notifications(retained,{"results":[]})
            self.assertEqual(retry, [todo[1]])
            existing = [{"number":2,"state":"OPEN","title":"[Source review] other"}]
            marker = "elysia-source-" + todo[1]["token"]
            with patch.object(review,"gh",side_effect=[json.dumps(existing),marker]) as fake:
                review.deliver(report,path,"owner/repo")
                self.assertEqual(fake.call_count,2)
            self.assertEqual(json.loads(path.read_text())["pendingDelivery"],[])

    def test_new_cycle_hint_preserves_a_published_edition(self):
        from datetime import date
        discovery = load("discovery", "scripts/sync/discover_editions.py")
        conferences = [{"id":"demo", "acronym":"Demo"}]
        editions = [{"conferenceId":"demo", "year":2027, "tracks":[
            {"events":[{"kind":"paper","original":"2026-07-05"}]}]}]
        records = [("conference/AI/demo.yml", {"title":"Demo","confs":[
            {"year":2027,"link":"https://example.org","timeline":[
                {"deadline":"2026-07-05 23:59"},{"deadline":"2027-01-25 00:00"}]}]})]
        leads = discovery.find_leads(conferences, editions, [], records, date(2026,12,26), "a"*40)
        self.assertEqual(len(leads),1)
        self.assertEqual(leads[0]["kind"], "check-cycle")
        self.assertEqual(leads[0]["communityDateHint"], "2027-01-25")
        self.assertEqual(len(editions[0]["tracks"][0]["events"]),1)

    def test_discovery_excludes_ambiguous_known_and_non_https_candidates(self):
        from datetime import date
        discovery = load("discovery","scripts/sync/discover_editions.py")
        catalogue = [
            {"id":"icml","acronym":"ICML","indexUrl":"https://dblp.org/db/conf/icml/"},
            {"id":"fse-1","acronym":"FSE"}, {"id":"fse-2","acronym":"FSE"}]
        row = {"year":2027,"link":"https://example.org/2027",
               "timeline":[{"abstract_deadline":"2027-01-14 23:59:59"}]}
        records = [
            ("conference/AI/icml.yml", {"title":"ICML","dblp":"icml","confs":[
                row, {**row,"year":2026}, {**row,"year":2028,"link":"file:///tmp/file"}]}),
            ("conference/X/fse.yml", {"title":"FSE","confs":[row]}),
            ("accept_rates/AI/icml.yml", {"title":"ICML","accept_rates":[
                {"year":2026,"accepted":200,"source":"https://example.org/facts"}]})]
        leads = discovery.find_leads(catalogue,[{"conferenceId":"icml","year":2026, "tracks":[{"events":[{"kind":"paper","original":"2027-01-15"}]}]}],[],
                                     records,date(2026,12,26),"a"*40)
        self.assertEqual([(r["kind"],r["year"]) for r in leads],[("edition",2027),("acceptance",2026)])
        self.assertTrue(all(r["status"]=="unverified" for r in leads))
        self.assertEqual(leads[0]["communityDateHint"], "2027-01-14")


if __name__=="__main__":
    unittest.main()
