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

    def test_journal_outages_share_a_platform_issue_and_recover_individually(self):
        rows = [{"journalId":str(i), "url":"https://"+host+"/journal/"+str(i)}
                for i,host in enumerate(["onlinelibrary.wiley.com", "ietresearch.onlinelibrary.wiley.com",
                                         "another-wiley.com"])]
        sources = list(monitor.journal_sources(rows))
        snapshot = {}
        for _ in range(monitor.FAILURE_THRESHOLD):
            report, snapshot = monitor.inspect(sources, snapshot, lambda _: {"ok":False, "error":"HTTP"},delay=0)
        self.assertEqual(report["summary"]["unreachable"], 3)
        self.assertEqual(len(snapshot["outages"]), 3)
        self.assertIn("**onlinelibrary.wiley.com** (2)",monitor.report_markdown(report))
        deliveries = monitor.queue_notifications({}, report)
        self.assertEqual(len(deliveries),2)
        self.assertEqual(len(deliveries[0]["members"]),2)
        self.assertEqual(monitor.queue_notifications({}, {**report, "results":[report["results"][1],
                         report["results"][0],report["results"][2]]}),deliveries)
        initial = review.make_plan({**report,"deliveries":deliveries},[])[0]
        self.assertEqual(initial["action"], "create")
        self.assertEqual(initial["body"].count("consecutive failures"),2)
        report, snapshot = monitor.inspect(sources,snapshot,
               lambda s: {"ok":True,"fingerprint":"ok"} if s==sources[0] else {"ok":False},delay=0)
        self.assertEqual(len(snapshot["outages"]),2)
        deliveries = monitor.queue_notifications({},report)
        self.assertEqual(len(deliveries),1)
        plan = review.make_plan({**report,"deliveries":deliveries},
                                [{"number":4,"title":initial["title"],"state":"OPEN"}])[0]
        self.assertEqual(plan["action"],"comment")
        self.assertIn(rows[0]["url"],plan["body"])
        self.assertNotIn(rows[1]["url"],plan["body"])

    def test_changes_on_the_same_journal_platform_still_have_independent_reviews(self):
        changes = [{"id":str(i),"url":"https://onlinelibrary.wiley.com/journal/"+str(i),
                    "kind":"journal-acceptance","state":"changed"} for i in (10,11)]
        report={"checkedAt":"2026-12-26","results":changes}
        deliveries=monitor.queue_notifications({},report)
        self.assertEqual([d["id"] for d in deliveries],["10","11"])
        self.assertNotEqual(deliveries[0]["token"], deliveries[1]["token"])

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



class DiscoveryTest(unittest.TestCase):
    def setUp(self):
        from datetime import date
        self.today = date(2026, 12, 26)
        self.discovery = load("discovery", "scripts/sync/discover_editions.py")
        self.catalogue = [{"id":"demo", "acronym":"DEMO", "ccf":"A",
                           "website":"https://example.org/series"}]
        self.edition = {"conferenceId":"demo", "year":2027, "sourceId":"home",
                        "verifiedAt":"2026-11-01", "website":"https://example.org/2027"}
        self.paper = {"kind":"paper", "original":"2027-01-10"}
        self.main = {"id":"main", "role":"primary", "events":[self.paper]}
        self.row = {"year":2027, "link":"https://example.org/2027"}

    def leads(self, rows, tracks=()):
        records = [("conference/AI/demo.yml", {"title":"DEMO", "confs":rows})]
        editions = [{**self.edition, "tracks":tracks}] if tracks else []
        return self.discovery.find_leads(self.catalogue, editions, [], records, self.today, "a"*40)

    def queue(self, tracks=(), reviews=None):
        editions = [{**self.edition, "tracks":tracks}] if tracks else []
        return self.discovery.weekly_review_queue(self.catalogue, editions, self.today, reviews or {"year":2027}, [
            {"id":"page", "url":"https://example.org/verified"},
        ])

    def test_known_paper_does_not_hide_abstract_or_another_track(self):
        row = {**self.row, "timeline":[
            {"abstract_deadline":"2027-01-10", "deadline":"2027-01-18"}]}
        workshop = {"id":"workshop", "role":"special",
                    "events":[{**self.paper, "original":"2027-01-18"}]}
        lead = self.leads([row], [self.main, workshop])[0]
        self.assertEqual(lead["kind"], "check-cycle")
        self.assertEqual([(x["kind"],x["date"]) for x in lead["hints"]],
                         [("abstract","2027-01-10"),("paper","2027-01-18")])
        # A real one-day zone offset in the same track should be silent.
        explicit = {**self.row, "timeline":[{"comment":"Workshop", "deadline":"2027-01-17"}]}
        self.assertFalse(self.leads([explicit], [self.main, workshop]))
        self.assertTrue(self.leads([explicit], [self.main]))

    def test_cycle_identity_and_dates_cannot_be_spliced_across_tracks(self):
        first = {**self.main,"id":"cycle-1", "events":[
            {"kind":"abstract","original":"2027-01-01"}, self.paper]}
        second = {**self.main,"id":"cycle-2", "events":[
            {"kind":"abstract","original":"2027-01-12"},
            {"kind":"paper","original":"2027-01-21"}]}
        mixed = {"abstract_deadline":"2027-01-01","deadline":"2027-01-21"}
        self.assertTrue(self.leads([{**self.row,"timeline":[mixed]}],[first,second]))
        tagged = {**self.row, "timeline":[{**mixed,"comment":"Round 2"}]}
        hints = self.leads([tagged], [first,second])[0]["hints"]
        self.assertEqual([(h["kind"],h["date"]) for h in hints],[("abstract","2027-01-01")])

    def test_multiple_rows_and_links_preserved_in_earliest_first_order(self):
        first = {**self.row, "timeline":[{"deadline":"2027-03-02","comment":"Round 2"}]}
        early = {**self.row,"link":"https://example.org/early",
                 "timeline":[{"abstract_deadline":"2026-12-25","deadline":"2027-01-01"},
                             {"deadline":"2027-02-01"}]}
        lead, = self.leads([first,early,first])
        self.assertEqual(lead["candidateUrl"], early["link"])
        self.assertEqual(lead["communityDateHint"], "2027-01-01")
        self.assertEqual(lead["hintCount"], 3)
        self.assertEqual([h["date"] for h in lead["hints"]],
                         ["2027-01-01","2027-02-01","2027-03-02"])
        self.assertEqual(lead["hints"][-1]["candidateUrl"], first["link"])
        self.assertEqual(lead["hints"][-1]["label"], "Round 2")
        self.assertEqual([lead], self.leads([early, first]))

    def test_rolling_route_never_generates_a_fixed_deadline_request(self):
        track = {**self.main, "mode":"rolling", "events":[], "pending":["No fixed date"]}
        hint = {"deadline":"2027-01-31"}
        self.assertFalse(self.queue([track]))
        self.assertFalse(self.leads([{**self.row,"timeline":[hint]}], [track]))
        workshop = {**hint,"comment":"Workshop"}
        self.assertTrue(self.leads([{**self.row,"timeline":[workshop]}], [track]))

    def test_community_registration_and_commitment_do_not_mask_each_other(self):
        track = {**self.main, "events":[{"kind":"commitment","original":"2027-01-10"}]}
        hint = {"deadline":"2027-01-10","comment":"ARR commitment"}
        self.assertFalse(self.leads([{**self.row,"timeline":[hint]}], [track]))
        registration = {**hint,"comment":"Paper registration"}
        lead, = self.leads([{**self.row,"timeline":[registration]}], [track])
        self.assertEqual(lead["hints"][0]["kind"],"abstract")

    def test_expired_dates_do_not_reappear_as_undated_future_editions(self):
        for expired in ["2026-12-25","2026-04-01","2028-01-03"]:
            self.assertFalse(self.leads([{**self.row,"timeline":[{"deadline":expired}]}]))
        pending, = self.leads([{**self.row,"timeline":[{"deadline":"TBD"}]}])
        self.assertIsNone(pending["communityDateHint"])
        self.assertFalse(self.leads([self.row],[self.main]))

    def test_dated_hints_rank_by_date_then_grade_before_kind(self):
        self.catalogue.extend([{"id":"b","acronym":"B","ccf":"B"},
                               {"id":"c","acronym":"C","ccf":"C"}])
        records = [("conference/AI/file.yml", {"title":title, "confs":[
            {**self.row, "timeline":[{"deadline":day}]}]})
            for title, day in [("B","2027-01-04"),("DEMO","2027-01-04"),("C","2027-01-02")]]
        leads = self.discovery.find_leads(self.catalogue, [{**self.edition,"tracks":[self.main]}],
                                         [], records, self.today,"a"*40)
        self.assertEqual([x["conferenceId"] for x in leads],["c","demo","b"])

    def test_queue_uses_registered_evidence_and_tracks_only_initial_deadlines(self):
        event = {**self.paper, "sourceId":"page"}
        main = {**self.main, "id":"main", "sourceId":"track", "events":[event,
            {"kind":"revision","original":"2027-01-07"},
            {"kind":"paper","original":"2026-12-25"},
            {"kind":"supplement","original":"2027-01-05"},
            {"kind":"commitment","original":"2027-01-06"}]}
        secondary = {"id":"demo","role":"special","events":[
            {"kind":"abstract","original":"2027-01-25"}]}
        rows = self.queue([secondary,main])
        self.assertEqual([x["eventKind"] for x in rows],["paper","abstract"])
        self.assertEqual(rows[0]["sourceUrl"],"https://example.org/verified")
        self.assertEqual(rows[1]["sourceId"], "home")
        self.assertEqual(rows[1]["date"], "2027-01-25")

    def test_queue_only_rechecks_unresolved_primary_submissions(self):
        pending = {**self.main, "id":"winter", "events":[], "pending":["Winter papers"]}
        stale = {**self.main, "events":[{**self.paper,"original":"2027-02-01"}]}
        closed = {**self.main,"events":[{**self.paper,"original":"2026-11-01"}],
                  "pending":["Camera-ready deadline"]}
        tracks = [pending, stale, closed, {**pending, "role":"special"},
                  {**pending, "mode":"rolling"},{**stale, "role":"special"}]
        self.assertEqual([x["kind"] for x in self.queue(tracks)],["pending","stale"])
        self.edition["meetingEnd"] = "2026-12-25"
        self.assertFalse(self.queue(tracks))

    def test_missing_grade_a_retries_after_a_month_and_stops_on_publication(self):
        self.catalogue.append({"id":"b","acronym":"B","ccf":"B"})
        gap = {"conferenceId":"demo","verifiedAt":"2026-11-26","sourceId":"page",
               "reason":"当届待确认"}
        reviews = {"year":2027,"checkedAt":"2026-12-26","gaps":[gap]}
        row, = self.queue(reviews=reviews)
        self.assertEqual((row["kind"],row["year"],row["reason"]),("unverified-a",2027,"当届待确认"))
        self.assertEqual(row["sourceUrl"],"https://example.org/verified")
        self.assertFalse(self.queue([{**self.main,"mode":"rolling"}],reviews))
        gap["verifiedAt"] = "2026-12-25"
        self.assertFalse(self.queue(reviews=reviews))

    def test_offline_cli_writes_only_bounded_reports_even_for_failed_archive(self):
        import json
        from unittest.mock import patch
        module = self.discovery
        files = {}
        data = {"conferences":[{"id":f"a{i}","acronym":f"A{i}","ccf":"A"}
                               for i in range(module.MAX_REVIEWS + 4)],
                "editions":[], "sources":[], "edition-reviews":{}}
        def save(path, text, **_):
            files[path.name] = text
        with patch.object(module,"data",side_effect=data.__getitem__), \
                patch.object(Path,"write_text",new=save), patch("builtins.print"), \
                patch.object(module,"read_archive",side_effect=ValueError("broken")) as read:
            module.main(["--official-only"])
            read.assert_not_called()
            first = json.loads(files["edition-candidates.json"])
            self.assertEqual(first["communityStatus"],"not-requested")
            self.assertEqual(len(first["officialReviewQueue"]),module.MAX_REVIEWS)
            self.assertEqual(first["officialReviewCount"],module.MAX_REVIEWS+4)
            self.assertIn("Weekly organizer review",files["edition-candidates.md"])
            module.main(["broken.tar.gz","a"*40])
            failed = json.loads(files["edition-candidates.json"])
            self.assertEqual(failed["communityStatus"],"unavailable")
            self.assertEqual(first["officialReviewQueue"],failed["officialReviewQueue"])
            self.assertEqual(set(files),{"edition-candidates.json","edition-candidates.md"})

if __name__=="__main__":
    unittest.main()
