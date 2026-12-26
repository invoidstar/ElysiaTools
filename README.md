# ElysiaTools

**V2.0.0 · Annual conference review and submission planning · 2026-12-26**

**Research, Made Easier.** — 学术会议、期刊分区和个人科研工作台。

[网站](https://invoidstar.github.io/ElysiaTools/) · [会议](https://invoidstar.github.io/ElysiaTools/#conference) · [完整期刊分区查询](https://invoidstar.github.io/ElysiaTools/#journal) · [数据来源与许可](docs/METRIC_IMPORT.md)

ElysiaTools uses React, TypeScript and Vite and runs exclusively on **GitHub Pages**. There are no visitor accounts, application servers or browser CSV uploads.

## Features

| Module | Features |
| --- | --- |
| Home | Unified search, recent submission deadlines and research shortcuts |
| Conferences | 386 CCF conference identities, 94 annual editions across 90 conferences, 209 tracks and 894 dated events. Edition selection, track filters, local calendars and ICS |
| Journals | **23,100 unique journal identities**; name/ISSN search, CAS 2025 historical divisions, XinRui 2026 divisions, JCR 2025 quartiles, JIF 2025, CCF 2026 classifications, subject-specific filters, JIF ranges, official acceptance disclosures and comparison CSV |
| My Academic | Browser-local favorites, notes, saved searches, optional ICS alarms and backup preview with merge or replace |
| Tools | DOI / arXiv / ISSN resolver plus DOI (Crossref) / arXiv (OpenAlex) metadata-to-BibTeX import; local parser, dedupe, sort, copy and export |

Light/dark mode and responsive layouts are included.

## 2027 届会议核验

[核验清单 CSV](https://invoidstar.github.io/ElysiaTools/data/ccf-a-review.csv) · [各等级已核验条目 JSON](https://invoidstar.github.io/ElysiaTools/data/conference-review.json) · [周度维护说明](docs/SOURCE_MONITOR.md)

截至 2026 年 12 月 26 日，58 场 CCF A 类会议均已逐项检查。以下各列互斥，主会截稿记录包含已过日期。B、C 类仅列本次已有依据的届次，尚未全部核验。

| CCF 等级 | 目录总数 | 已有主会摘要或全文日期 | 无固定截止的滚动投稿 | 已核实届次，待核实截稿 | 新届资料待核实，已登记跟踪 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 58 | 49 | 1 | 7 | 1 |
| B | 132 | 17 | 0 | 1 | 0 |
| C | 196 | 13 | 0 | 0 | 0 |

点击会议页的核验数字可查看对应届次。普通检索同时查找各届日程，例如 SIGMOD 2028 的第一轮投稿发生在 2027 年 1 月。选择未来 30 或 90 天主会，筛选器将按所选时区列出未来摘要或全文，并排除已过注册或摘要的轮次。导出截稿 ICS 会包含当前筛选结果的全部未来摘要、注册和全文节点。需要修订、缴费或终稿提醒时，在详情中按届次和轨道导出完整日程。日历文件是导出时的快照。

## Journal data coverage

The annual source index audited on 2026-10-12 identified **23,100 unique journals** (including the existing CCF catalogue). **23,026 journals** have at least one of the following annual evaluation records:

| Metric | Journal coverage | Meaning |
| --- | ---: | --- |
| CAS historical divisions | 21,772 | 2025 major and subsidiary categories |
| XinRui divisions | 22,299 | Independent 2026 major and subsidiary categories |
| JCR quartiles | 20,337 | 2025 dataset, released 2026, per JCR subject |
| Journal Impact Factor | 22,594 | JIF for 2025, released 2026 |

The four counts overlap and must not be added. An absent field means no matching entry was verified in the particular snapshot, **not** that a journal has no rating. CCF classification remains separate: its seventh edition has 291 unique ranked journals (295 subject rows) plus an additional RA-L record.

### Bibliographic fields supplemented in V1.5.0

The same pinned annual source files now supply bibliographic metadata when explicitly present: **22,339 journal publisher records**, **23,038 journal indexing-system records**, **22,273 publication-language records**, and **5,965 positive OA classifications**. These counts refer to nonexclusive bibliographic coverage and do not add new or invented JCR/CAS/XinRui rankings. Journal websites not confirmed in the original directory are looked up on demand via an exact OpenAlex source match and clearly attributed; no guessed publisher URLs are published.

## Data delivery and provenance

Data inputs are the three pinned ShowJCR files: **FQBJCR2025-UTF8.csv**, **XR2026-UTF8.csv**, and **JCR2025-UTF8.csv**, at [source revision 4687a8f](https://github.com/hitfyd/ShowJCR/tree/4687a8f608f20aaf004299992f5d347dba009361).

The [journal generator](scripts/sync/build_journal_universe.mjs) downloads sources during GitHub Actions, verifies file checksums, resolves titles and valid ISSNs while guarding against same-name collisions, retains multiple subject divisions, and produces an **approximately 10.6 MB static index**. GitHub Pages deploys the index together with the site; the original CSVs are not checked into ElysiaTools. Identity matching uses checksum-validated ISSNs first, conservative unique-title fallback second; disjoint IDs stay separate and are flagged instead of silently merged. Unrated records are retained, and source metrics are attached directly to their resolved CSV records (without a second title-based rematch). The index is requested by the browser on demand for journal features and journal searches, so the homepage JS stays light. Annual source rows now also contribute publisher, language, verified OA flags (positive values only) and SCIE/SSCI/ESCI/AHCI/Scopus indexing labels. Neither a missing OA field nor a negative OA flag is assumed to mean subscription-only.

The journal index now retains **all known identities**, including the 74 original CCF/supplementary titles without any metric in the pinned annual CSVs. Each journal has a four-system status: **available**, **listed but no valid metric**, **not matched in this annual source**, or **identity conflict requiring review**. Search can filter these statuses and the detail panel shows source record numbers, match method and matching issues. The [per-journal audit](https://invoidstar.github.io/ElysiaTools/data/journal-diagnostics.json) is generated with Pages, while [coverage counters](https://invoidstar.github.io/ElysiaTools/data/journal-coverage.json) summarize each missingness class. Both reflect the pinned annual snapshot, not a real-time publisher query.

The journal detail page now resolves a publisher/journal homepage on demand from the matching OpenAlex source record when a verified website is absent. OpenAlex also supplies an **automatic rolling five-year publication chart** (including the current partial year), with unavailable years shown as missing rather than zero. OpenAlex indexing is **not a publisher-certified article count** and its public API can occasionally be rate-limited. For conferences with a verified annual edition, the annual site or official series entry and available organizer evidence are linked; years without a verified edition are not guessed.

### OpenAlex request-limit handling (V1.6)

The OpenAlex anonymous API has a smaller daily budget than free-key access. Because ElysiaTools runs on public GitHub Pages, an OpenAlex API key must never be inserted into frontend JavaScript: it is also an account credential. The old mailto polite-pool parameter is deprecated.

The journal lookup now:
- Shares one pending request per journal, across publication charts and homepage links.
- Stores successful responses in browser-local cache for 48 hours (maximum 100 journals), with a visibly labeled stale-cache fallback up to 90 days.
- Remembers unmatched journal identities for 24 hours instead of repeatedly querying the same unsuccessful record.
- Runs at roughly one request every 850 ms per browser tab.
- Applies bounded retries and respects OpenAlex Retry-After / X-RateLimit-Reset hints, pausing additional anonymous traffic when the quota is exhausted.

These improvements cannot eliminate API-wide quotas for first-time visitors. At larger scale, use a server-side proxy with a protected key and shared cache (for example Cloudflare Worker + KV/D1), subject to later approval. No server has been added in this version.

### BibTeX organizer (V1.6–V1.8)

The new BibTeX workspace has its own independent page at [Tools → BibTeX](https://invoidstar.github.io/ElysiaTools/#tools/bibtex). The identifier resolver has its own page at [Tools → Identifier Resolver](https://invoidstar.github.io/ElysiaTools/#tools/identifier). The [Tools landing page](https://invoidstar.github.io/ElysiaTools/#tools) is now a simple directory of fully operational tools. It accepts pasted references or imported .bib files (up to 3 MB / 4,000 entries), preserves LaTeX braces/commands and BibTeX string definitions, identifies strong DOI / arXiv duplicate candidates, flags missing fields and conflicting citation keys, and supports sorting, review, copy and export.

Only identifier-backed duplicate suggestions may be excluded automatically; title/year similarity alone does not remove records. Existing citation keys are not silently renamed because this might break references in LaTeX manuscripts. The three unused image-check, statistics and academic plotting roadmap cards remain removed from the Tools directory.

V1.7 introduced DOI-to-BibTeX through Crossref and arXiv metadata-to-BibTeX through OpenAlex's arXiv DOI lookup. Only the identifier is sent to the respective external API, never the full local BibTeX library. A missing arXiv OpenAlex record or API rate limit produces an actionable error, not guessed citations. Existing citation keys and imported entries are never silently overwritten.

The three journal rating filters are now independently selectable from the first render: evaluation system, annual data status, and zone/quartile. Tier values explicitly identify CAS, XinRui or JCR, even when the evaluation system filter is left on All.

The former online “同步期刊评价数据” function remains removed. A standalone aggregated [historic matching audit](scripts/sync/audit_metric_csv.py) is retained for developers. The pinned CCF 2026 classification directory remains unchanged; official year-specific conference and historical source records may be updated independently.

## Maintenance and data freshness

[Conference calendar](https://invoidstar.github.io/ElysiaTools/#conference) · [Source checks and candidate discovery](docs/SOURCE_MONITOR.md) · [Release history](docs/ROADMAP.md)

- **Annual ratings** stay on their reviewed releases. Replace a snapshot only when a new release, an official correction and the applicable evidence warrant it. A weekly check never updates these ratings.
- **Journal acceptance** has a [separate dataset](data/journal-acceptance.json). 23 disclosures cover 22 journals. Annual rates, editorial estimates and publisher snapshots with an unspecified year have separate labels and filters. The site never derives a rate from JIF or indexed output.
- **Conference deadlines** come from official dates or calls. The directory covers 386 names. As of 26 December 2026, 88 editions are for 2027 and 2 are for 2028. A recorded edition may have only meeting dates. Missing editions, announced gaps, review needs and closed rounds have separate labels.
- The homepage and deadline filters prioritize abstracts, registration and paper submission. ARR commitments, revisions, supplementary material and decisions remain in timelines and calendars. An already closed registration can restrict eligibility for a future paper deadline. Verify the track requirements before planning a submission.
- Precise deadlines follow the selected timezone across display, filtering and month view. The 507 date-only events keep their announced dates and use all-day calendar entries. Calendar exports are snapshots. Import them again after a change.
- The [source workflow](.github/workflows/source-health.yml) monitors official calls daily. A weekly job discovers new editions and cycles and checks historical and journal sources. Candidate evidence goes into a review queue. Only reviewed changes should reach the site.
- The data audit checks source types, timing and provenance. See the [authorization checklist](docs/PROVENANCE_AND_AUTHORIZATION.md) for evidence still required before changing provider snapshots.

## Licensing and responsibility

The site operator has reported that the necessary source-provider republication permissions have been obtained. The repository does **not independently verify or include** those permissions. ShowJCR application software is GPL-3.0, but that license does not automatically cover CAS, Clarivate JCR or XinRui evaluation databases. Public data-use rights must be maintained separately.

See [annual source notes](docs/METRIC_IMPORT.md), [data policy](docs/DATA_POLICY.md), and [third-party notices](docs/THIRD_PARTY_NOTICES.md). ElysiaTools code and original documentation are under [MIT](LICENSE); third-party data is not automatically relicensed.

## Development and deployment

Node.js 22+ is recommended.

- npm ci
- npm run check
- python3 -m unittest discover -s tests -p '*_test.py'

The [Pages workflow](.github/workflows/pages.yml) builds and deploys from the **main** branch to https://invoidstar.github.io/ElysiaTools/ . It obtains the three journal data files from the pinned upstream revision during CI.
