# ElysiaTools — Maintenance and Next Steps

## Delivered

- V1.0–V1.2: React / GitHub Pages foundation, CCF conference and journal directories, calendars, ICS, historical acceptance trends, My Academic and academic identifier links.
- V1.3–V1.4: Complete authorized annual journal ranking directory, careful ISSN/title matching, source provenance, classification subjects and missing-data diagnostics.
- V1.5: Publisher/language/indexing metadata enrichment, verified year-specific conference homepages and auto-loaded five-year publication history from OpenAlex.
- V1.6: Local OpenAlex caching, bounded rate control and HTTP 429 cooldown handling. Real BibTeX parser/organizer with cautious duplicate detection, bibliography sorting and downloadable output. Removed three unused roadmap UI cards.

## V1.7 delivered (2026-10-26)

- Official source health now maintains a cross-run baseline, classifies changed
  pages separately from HTTP failures, emits reports and opens actionable review
  Issues. It never alters conference dates without manual verification.
- Annual-source permission status is explicit, with a provenance audit and a
  private-evidence checklist (repository does not independently verify grants).
- Five more high-interest official annual conference timelines; separate ARR
  paper submission and commitment events for ACL-family conferences.
- CVPR 2026 acceptance count sourced from the official organizers' statement.
- Memoized/deferred large-catalogue journal search and coverage indicators.
- Exact direct dependency versions, lockfile and PR build validation.
- Crossref DOI and OpenAlex arXiv citation ingestion in the actual BibTeX editor.
- Mobile card/importer layout and keyboard focus/accessibility improvements.

## V1.8 delivered (2026-10-26)

- PR/main GitHub Actions concurrency separated, with source-monitor Python
  regressions in PR builds.
- Two-successful-read confirmation for source page changes; independent
  human-review Issues retain previous evidence, without rewriting dates.
- ICRA/ICCV/IROS 2027 sourced annual timelines, complete with date-only
  precision, TBD gaps, specialist track separation and main-track priority.
- ICML2026 organizer figures, ECCV2026 publisher figures, NeurIPS2026
  institutional reporting all clearly separate from community history.
- Journal catalogue sorted once on load and filtered without re-sorting.
- DOI/arXiv BibTeX syntax, Unicode, identity and timeout checks hardened.
- External annual data permissions remain reported but unverified; private
  provider-license evidence must be checked before replacing snapshots.

## V1.8.1 verification follow-up (2026-10-26)

- IJCAI 2027 Main Track is now independently sourced from its official CFP; AoE exact deadlines and date-only review announcements remain distinct. Structured annual conference count: 17.
- PDF-based source monitoring no longer treats legitimate reports over 2 MB as automatically unreachable; a separate 24 MiB cap for official PDF evidence, a 16 MiB cap for large official accepted-paper catalogues, and regression tests guard bounded memory use.
- Existing unresolved official-versus-institutional acceptance conflicts and private journal-data redistribution grants stay in human-review Issues, with no invented resolution.

## V1.9.0 · 2026-12-26

- Expanded 17 editions to 31, 27 tracks to 51 and 109 events to 230. Added ICML and ICCV 2027 milestones, KDD second cycles and ACL commitment. Corrected NeurIPS 2026 from the final organizer release.
- Built a [weekly discovery queue and daily monitor](SOURCE_MONITOR.md) with field-level evidence, persistent failure review and notification retries. Journal ratings stay fixed. Journal acceptance rates are reviewed independently.
- Simplified home and catalogue pages. Added timezone-consistent range search, edition and track selection, saved filters, notes, calendar reminders, annual journal ID retention and backup previews.
- Linked comparisons and CSV to loaded OpenAlex history and verified publisher disclosures. Preserved missing years, matched JCR subjects and fixed in-flight citation imports.
- Added regressions for date boundaries, backup merging, ICS precision, source monitoring and multi-subject filters.

## Next priorities

1. LaTeX, Markdown and CSV table conversions — practical formatting transforms including academic three-line tables.
2. Continued official conference annual website/CFP coverage and source review.
3. Further verified official acceptance counts and improvements to anonymous OpenAlex quotas.

Focus on working, simple features and data quality rather than speculative dashboards. Preserve GitHub Pages-only deployment until an actual shared backend is explicitly approved.


## V1.6 interface refinement

- Journal system, annual data status and zone/quartile selectors are no longer disabled by an earlier selection. Rank options carry separate CAS, XinRui and JCR system identifiers.
- The Tools landing page is a lightweight directory only. Active utilities have their own deep-linkable GitHub Pages routes (#tools/identifier and #tools/bibtex), with working back navigation.
