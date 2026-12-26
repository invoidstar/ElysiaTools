# Source review and weekly maintenance

[Official source health checks](https://github.com/invoidstar/ElysiaTools/actions/workflows/source-health.yml)
runs at 03:14 UTC. Monday through Saturday it checks active official calls and
series pages. Sunday, a relevant push to main or a manual run
also checks historical evidence and journal acceptance pages,
and runs the separate read-only discovery job. Journal rankings stay pinned.
Pull requests touching discovery or its workflow run only the read-only discovery job. This workflow never publishes candidate data to the site.

## Weekly review

1. Open the latest full run. Check both jobs and download the **edition-candidates**
   and **source-health-report** artifacts. A green job can still have unreachable
   sources. The summary and JSON report include counts and per-source states.
2. Start with **officialReviewQueue**. It includes deadlines in the next 30 days,
   missing main-track dates, stale primary calls and annual CCF A gaps due for
   review. Rolling submissions with no fixed deadline are excluded. If the
   community download or parsing fails, the independent official queue remains
   available. The report states whether community leads were available.
   Read the upcoming **edition** leads, then **check-cycle** hints for conferences
   already in the catalogue. Resolve their identity, track, event type and time
   zone on the organizer's website. An unlisted date may be an extension, a new
   cycle or a mistake. Use the **acceptance** leads to find organizer or publisher
   statements and verify the denominator, scope and reporting year.
3. Check the relevant source review Issues, including persistent availability
   failures. Compare the official page against the displayed data even when the
   latest run found no new changes. Prioritize deadlines in the next 60 days.
4. Update the verified source, edition or historical record and change log in a
   reviewed PR with regression tests. Keep solely date-based announcements at
   date precision. Record conflicting figures and evidence without guessing.
   Verify deployment before resolving the corresponding review.

## Discovery limits

The discovery script reads only small regular YAML files from the
[CCFDDL](https://github.com/ccfddl/ccf-deadlines) main revision obtained at run
time. It records that exact commit for traceability. Downloads are capped at
24 MiB compressed, 40 MiB expanded, 5,000 entries and 64 KiB per accepted
file. Files are parsed in memory with safe YAML loading. Links in the records
are untrusted suggestions and are never requested by this job.

Only unique catalogue matches by normalized acronym or DBLP identifier qualify.
Conflicting identities are skipped. Future-edition hints include the next two
calendar years. Current-year hints require an upcoming date. A known edition
only enters the cycle queue for a future date beyond a one-day tolerance from
recorded dates for the corresponding event type and compatible round or track. A candidate can include multiple hints. Recent, missing conference acceptance years require
a source link and an accepted count. This misses some events, especially those
absent from CCFDDL, tracks with matching dates or sources without visible text.
Always review important conference series independently.

Run `python3 scripts/sync/discover_editions.py --official-only` without a network
connection to build the official queue from the checked-in catalogue. The JSON
report keeps up to 120 official checks and 1,000 community groups. Counts include
items outside those limits.

## Monitoring and recovery

- Up to six hostnames are inspected concurrently. A single host is inspected
  sequentially, with a 350 ms delay between requests. Results retain input order.
  The daily checks skip annual ratings and publisher citation metrics.

- The v4 full-page fingerprint and cache namespace are retained. HTML calls use
  dated milestone excerpts when available, while acceptance sources use count
  and rate excerpts. Signal extraction has its own baseline version. The first
  observation of a new representation creates a baseline without an Issue.
  PDFs and pages without suitable excerpts use their full normalized hash.
- Two matching successful observations confirm a change. A network error,
  unsupported response, challenge page, unexpected HTML redirect or loss of
  previously extracted signals keeps the last good observation. After three
  consecutive failures a separate availability Issue is raised. Recovery
  comments on an open availability Issue without reopening a closed one.
  If multiple journal pages on the same publishing platform fail, one Issue
  lists the affected pages and individual failure histories. The report groups
  them for manual checks from the first failure. Recovery lists only the pages
  that responded. Content changes still get independent page reviews.
- An outbox is checkpointed with the updated observations. Successful items are
  acknowledged individually. A failed notification stays queued for the next
  run and carries a marker for duplicate detection. Cache eviction or a failed
  cache save can lose that state. Inspect the failed run's report and check for
  delivery markers before retrying manually. A fresh baseline never certifies
  that all published dates are current.
- Only the notification step has a GitHub token for Issue writes. The discovery
  job is read-only. CI runs the source tests without external network requests.

Run the tests with `python3 -m unittest discover -s tests -p '*_test.py'`.
Run `python3 scripts/sync/check_sources.py --daily` for a local report without
publishing any Issues. Omit `--daily` for the full source list. With PyYAML
installed, run `python3 scripts/sync/discover_editions.py SNAPSHOT.tgz REVISION`
from a scratch folder to generate discovery artifacts.
