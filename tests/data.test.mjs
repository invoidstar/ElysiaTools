import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const load = file => JSON.parse(readFileSync(new URL('../data/' + file, import.meta.url), 'utf8'));
const editions = load('editions.json');
const conferences = load('conferences.json');
const journals = load('journals.json');

test('AoE deadline preserves official day and converts to UTC', () => {
  const cvpr = editions.find(x => x.id === 'cvpr-2027');
  const paper = cvpr.tracks[0].events.find(x => x.kind === 'paper');
  assert.equal(paper.original, '2026-11-16T23:59');
  assert.equal(paper.utc, '2026-11-17T11:59:00.000Z');
  assert.equal(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Singapore',hour:'2-digit',hourCycle:'h23'}).format(new Date(paper.utc)), '19');
});
test('separate USENIX submission cycles cannot collide', () => {
  const usenix = editions.find(x => x.id === 'usenix-security-2027');
  assert.equal(usenix.tracks.length, 2);
  const papers=usenix.tracks.map(t=>t.events.find(e=>e.kind==='paper'));
  assert.deepEqual(papers.map(e=>e.original),['2026-08-25','2027-01-26']);
  assert.ok(papers.every(e=>e.timezone==='Etc/GMT+12' && e.precision==='date' && !e.utc));
  assert.ok(usenix.tracks.every(t=>t.registrationRequired));
});
test('KDD submission cycles have independent schedules and track-specific evidence', () => {
  const kdd = editions.find(x => x.id === 'sigkdd-2027');
  for (const id of ['research','ads','datasets','ai4sciences']) {
    const first = kdd.tracks.find(x => x.id === id + '-c1');
    const second = kdd.tracks.find(x => x.id === id + '-c2');
    const sourceId = 'kdd-27-' + id;
    assert.equal(second.sourceId, sourceId);
    assert.deepEqual(first.events.filter(ev=>ev.kind==='rebuttal').map(ev=>ev.original),
      ['2026-09-29','2026-10-13']);
    assert.ok(second.events.every(ev => (ev.sourceId ?? second.sourceId) === sourceId));
    const paper = second.events.find(ev => ev.kind === 'paper');
    assert.ok(first.events.find(ev => ev.kind === 'paper').utc < paper.utc);
    assert.equal(second.events.find(ev => ev.kind === 'abstract').original, '2027-01-18T23:59');
    assert.equal(paper.utc, '2027-01-26T11:59:00.000Z');
    assert.deepEqual(second.events.filter(ev => ev.kind === 'rebuttal').map(ev => ev.original),
      ['2027-03-22', '2027-04-04']);
    assert.ok(second.events.find(ev => ev.kind === 'notification').original <
      second.events.find(ev => ev.kind === 'camera-ready').original);
  }
});
test('CCF versions remain separate from ISSN and other identifiers', () => {
  assert.equal(journals.find(x => x.id === 'tro').ccf, 'B');
  const acl = conferences.find(x => x.acronym === 'ACL');
  assert.equal(acl.ccfYear, 2026);
  assert.equal(acl.ccf, 'A');
});
test('date-only events never invent a UTC instant', () => {
  const all = editions.flatMap(e => e.tracks.flatMap(t => t.events));
  const dateOnly = all.filter(e => e.precision === 'date');
  assert.ok(dateOnly.length > 0);
  for (const event of dateOnly) {
    assert.match(event.original, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(event.utc, undefined);
  }
  for (const edition of editions) {
    for (const track of edition.tracks) {
      if (track.events.length === 0) assert.ok(track.pending.some(item => item.trim()), edition.id);
    }
  }
});


test('full CCF 2026 directory matches official row totals', () => {
  const coverage = load('ccf-coverage.json');
  assert.equal(coverage.listedRows, 681);
  assert.equal(conferences.length, 386);
  assert.equal(journals.filter(x => x.ccf).length, 291);
  assert.equal(journals.length, 292); // includes extra non-CCF RA-L
  assert.equal(conferences.reduce((n,x)=>n+x.ccfEntries.length,0),386);
  assert.equal(journals.reduce((n,x)=>n+x.ccfEntries.length,0),295);
});

test('four journals cross-list subjects without duplicate identity', () => {
  for(const name of ['TOMM','DKE','IPL','IJIS']) {
    const matches=journals.filter(x=>x.acronym===name);
    assert.equal(matches.length,1,name);
    assert.equal(matches[0].ccfEntries.length,2,name);
  }
  const securityFSE=conferences.find(x=>x.id==='fse-crypto');
  const softwareFSE=conferences.find(x=>x.id==='fse-software');
  assert.ok(securityFSE&&softwareFSE&&securityFSE.id!==softwareFSE.id);
});

test('acceptance rates have distinct conference-year-track records and official provenance', () => {
  const acceptance=load('acceptance.json'), sources=load('sources.json');
  const ids=new Set(sources.map(x=>x.id));
  assert.ok(acceptance.length>=10);
  const keys=acceptance.map(x=>[x.conferenceId,x.year,x.track].join('|'));
  assert.equal(new Set(keys).size,keys.length);
  for(const x of acceptance){
    assert.ok(ids.has(x.sourceId));
    assert.ok(x.rate>0&&x.rate<=100);
    if(x.submissions!=null && x.accepted!=null)
      assert.ok(Math.abs(100*x.accepted/x.submissions-x.rate)<0.6);
  }
});

test('restricted CAS 2025 and independent XinRui 2026 are not fabricated', () => {
  for(const journal of journals){
    for(const entry of journal.indicators){
      if(['cas','xinrui'].includes(entry.system))
        assert.ok(entry.sourceId && entry.license);
    }
  }
  const enriched=journals.filter(j=>j.indicators.some(m=>m.system==='jif'));
  assert.ok(enriched.length>0);
  assert.ok(enriched.every(j=>j.indicators.every(m=>m.year>=2024)));
});

test('AAAI 2027 change log preserves corrected author feedback window', () => {
  const aaai=editions.find(x=>x.id==='aaai-2027');
  const feedback=aaai.tracks.find(x=>x.id==='main');
  assert.equal(feedback.events.find(e=>e.title==='Author feedback opens').original,'2026-10-24');
  assert.equal(feedback.events.find(e=>e.title==='Author feedback closes').original,'2026-10-31');
  assert.ok(aaai.changeLog.length>0);
});


test('expanded history covers many conferences and preserves source quality',()=>{
  const rows=load('acceptance.json'),sources=load('sources.json');
  const kinds=new Map(sources.map(s=>[s.id,s.kind]));
  assert.ok(rows.length>=1000);
  assert.ok(new Set(rows.map(r=>r.conferenceId)).size>=200);
  assert.ok(rows.some(r=>kinds.get(r.sourceId)==='community-history'));
  assert.ok(rows.some(r=>kinds.get(r.sourceId)==='official-history'));
  for(const row of rows){
    assert.ok(kinds.has(row.sourceId));
    assert.ok(row.year>=1990&&row.year<=new Date().getUTCFullYear()+1);
    assert.ok(row.rate>0&&row.rate<100);
    if(row.accepted!=null&&row.submissions!=null)
      assert.ok(Math.abs(row.rate-100*row.accepted/row.submissions)<0.7);
  }
});
test('LetPub public limited XinRui facts have per-journal source and edition',()=>{
  const src=load('sources.json');
  const byId=new Map(src.map(s=>[s.id,s]));
  const withXinrui=journals.filter(j=>j.indicators.some(x=>x.system==='xinrui'));
  assert.ok(withXinrui.length>=8);
  for(const journal of withXinrui){
    for(const metric of journal.indicators.filter(x=>x.system==='xinrui')){
      assert.equal(metric.year,2026);
      assert.match(metric.value,/^[1-4]区$/);
      assert.ok(byId.get(metric.sourceId)?.url?.includes('letpub.com.cn'));
      assert.equal(byId.get(metric.sourceId)?.kind,'thirdparty-public-fact');
    }
  }
});


test('public journal UI has no browser sync or import control', () => {
  const page = readFileSync(new URL('../src/features/JournalPage.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.ok(!page.includes('MetricImportPanel'));
  assert.ok(!app.includes('MetricsProvider'));
});


test('pinned annual source audit records full coverage without duplicating source CSV values', () => {
  const report = load('metric-source-audit.json');
  assert.equal(report.previousAudit.referenceJournalIdentities, 292);
  assert.ok(report.compiledPublicData.indexedJournals >= 23000);
  assert.ok(report.compiledPublicData.entriesWithAnyIndicators >= 23000);
  assert.ok(report.compiledPublicData.cas2025 >= 21000);
  assert.ok(report.compiledPublicData.xinrui2026 >= 22000);
  assert.ok(report.compiledPublicData.jcr2025 >= 20000);
  assert.ok(report.compiledPublicData.jif2025 >= 22000);
  assert.ok(report.rightsStatus.includes('independent verification not recorded'));
  const row = JSON.stringify(report);
  assert.ok(!row.includes('Category_1'));
  assert.ok(!('indicators' in report));
});

test('all curated current conference editions expose the corresponding year homepage',()=>{
  const sources=load('sources.json');
  assert.ok(editions.length>=13,'Expected independently checked annual editions');
  for(const edition of editions){
    const conf=conferences.find(c=>c.id===edition.conferenceId);
    const source=sources.find(s=>s.id===edition.sourceId);
    assert.ok(conf && source,'missing conference/source for '+edition.id);
    assert.ok(edition.website?.startsWith('https://'),'missing edition-specific website '+edition.id);
    // Curated conference-series homepage may legitimately differ from annual site.
    const homepage = sources.find(s => s.id === edition.websiteSourceId);
    assert.equal(homepage?.kind,'official-cfp','annual website provenance must be official');
    assert.equal(source.kind,'official-cfp','schedule provenance must be official');
  }
});

test('journal UI hides identifier fields but retains internal identity matching',()=>{
  const drawer=readFileSync(new URL('../src/components/DetailDrawer.tsx',import.meta.url),'utf8');
  const page=readFileSync(new URL('../src/features/JournalPage.tsx',import.meta.url),'utf8');
  const compare=readFileSync(new URL('../src/components/JournalCompare.tsx',import.meta.url),'utf8');
  for(const text of [drawer,page,compare]){
    assert.ok(!['ISSN-L','ISSN /','eISSN','ISSN 待补充'].some(term=>text.includes(term)));
  }
  const indexer=readFileSync(new URL('../scripts/sync/build_journal_universe.mjs',import.meta.url),'utf8');
  assert.ok(indexer.includes('canonicalISSN'),'must retain internal identity crosswalk');
});

test('journal publication figures load automatically for a rolling five-year period',()=>{
  const component=readFileSync(new URL('../src/components/ResearchCharts.tsx',import.meta.url),'utf8');
  assert.ok(component.includes('useJournalOpenAlex(journal)'));
  assert.ok(component.includes('Array.from({length:5}'));
  assert.ok(!component.includes('onClick={lookup}'),'publication history must not require a button');
  assert.ok(component.includes('year===currentYear'),'incomplete current year must be disclosed');
});

test('research utilities have independent navigable pages and retain working BibTeX editing',()=>{
  const hub=readFileSync(new URL('../src/features/ToolsPage.tsx',import.meta.url),'utf8');
  const bibPage=readFileSync(new URL('../src/features/BibtexToolPage.tsx',import.meta.url),'utf8');
  const identifier=readFileSync(new URL('../src/features/IdentifierToolPage.tsx',import.meta.url),'utf8');
  const editor=readFileSync(new URL('../src/components/BibtexTool.tsx',import.meta.url),'utf8');
  const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
  for(const removed of ['论文图像检查','科研统计计算','学术绘图助手','ON THE ROADMAP'])
    assert.ok(!hub.includes(removed),'Unused card should not be displayed: '+removed);
  assert.ok(hub.includes("onNavigate('tools/'+tool.id)"));
  assert.ok(hub.includes("id:'identifier'") && hub.includes("id:'bibtex'"));
  assert.ok(bibPage.includes('<BibtexTool/>'));
  assert.ok(identifier.includes('resolver-box') && identifier.includes('onBack'));
  for(const route of ["detailId === 'identifier'","detailId === 'bibtex'"])
    assert.ok(app.includes(route),'Independent tool route missing: '+route);
  for(const feature of ['parseBibtex','analyzeBibtex','formatBibtex','downloadContent','type="file"'])
    assert.ok(editor.includes(feature),'BibTeX editor is missing capability: '+feature);
});
test('OpenAlex client caches results and honors anonymous quota cooldown without hardcoded keys',()=>{
  const source=readFileSync(new URL('../src/lib/openAlex.ts',import.meta.url),'utf8');
  for(const token of ['getCachedSource','putCachedSource','getApiCooldown','Retry-After','X-RateLimit-Reset'])
    assert.ok(source.includes(token),'Missing source API control: '+token);
  assert.ok(!source.includes('api_key='));
  assert.ok(!source.includes('mailto='));
});

test('journal dropdowns stay enabled and offer separate evaluation-system tiers',()=>{
  const page=readFileSync(new URL('../src/features/JournalPage.tsx',import.meta.url),'utf8');
  assert.ok(page.includes('journalTierOptions(indicator)'));
  assert.ok(page.includes('matchesJournalRankFilters'));
  assert.ok(!page.includes('disabled={!indicator}'));
  assert.ok(!page.includes('disabled={!indicator ||'));
  assert.ok(!page.includes("disabled={!loading&&count("));
  assert.ok(page.includes('<optgroup label={group}'));
});


test('new official deadlines distinguish ARR commitment from initial paper submission',()=>{
  const naacl=editions.find(e=>e.id==='naacl-2027');
  const main=naacl.tracks.find(t=>t.id==='main');
  const arr=main.events.find(e=>e.kind==='paper');
  const commit=main.events.find(e=>e.kind==='commitment');
  assert.ok(Date.parse(commit.utc)>Date.parse(arr.utc));
  assert.equal(commit.original,'2026-12-23T23:59');
  const siggraph=editions.find(e=>e.id==='siggraph-2027');
  assert.equal(siggraph.tracks[0].events.find(e=>e.kind==='paper').utc,'2027-01-28T22:00:00.000Z');
});


test('2027 official CCF venues preserve date-only and reviewable gaps',()=>{
  const icra=editions.find(e=>e.id==='icra-2027');
  const iros=editions.find(e=>e.id==='iros-2027');
  const iccv=editions.find(e=>e.id==='iccv-2027');
  assert.ok(icra&&iros&&iccv);
  assert.equal(icra.tracks[1].events[0].original,'2026-11-02');
  const arts = icra.tracks.find(t => t.id === 'arts').events.find(ev => ev.kind === 'abstract');
  assert.equal(arts.utc,'2027-01-09T07:59:00.000Z');
  assert.equal(arts.timezone,'America/Los_Angeles');
  assert.equal(iros.website, 'https://2027.ieee-iros.org/');
  assert.equal(iros.tracks[0].events[0].precision,'date');
  assert.equal(iros.tracks[0].events[0].utc,undefined);
  assert.equal(iros.tracks[0].events[0].timezone,undefined);
  const enrollment = iccv.tracks.find(t => t.id === 'main').events.find(ev => ev.kind === 'abstract');
  const paper = iccv.tracks.find(t => t.id === 'main').events.find(ev => ev.kind === 'paper');
  assert.equal(enrollment.original, '2027-03-04');
  assert.equal(paper.original, '2027-03-11');
  assert.equal(paper.timezone, 'Etc/GMT+12');
  assert.equal(paper.utc, undefined);
  assert.ok(iccv.tracks.some(t => t.id === 'demo') && iccv.tracks.some(t => t.id === 'workshop'));
  assert.equal(conferences.length,386,'CCF formal directory must remain unchanged');
});
test('organizer, publisher and institutional acceptance evidence stay distinct',()=>{
  const a=load('acceptance.json'),sources=load('sources.json');
  const kinds=new Map(sources.map(s=>[s.id,s.kind]));
  const icml=a.find(e=>e.conferenceId==='icml'&&e.year===2026);
  const eccv=a.find(e=>e.conferenceId==='eccv'&&e.year===2026);
  const neurips=a.find(e=>e.conferenceId==='neurips'&&e.year===2026);
  assert.equal(kinds.get(icml.sourceId),'official-history');
  assert.equal(kinds.get(eccv.sourceId),'publisher-history');
  assert.equal(kinds.get(neurips.sourceId),'official-history');
  assert.equal(kinds.get('hist-neurips-2026-institution'),'institutional-history');
  assert.match(neurips.note, /hist-neurips-2026-institution/);
  assert.equal(neurips.submissions,30709);
  assert.equal(neurips.accepted,7899);
  assert.equal(neurips.rate,Number((100*neurips.accepted/neurips.submissions).toFixed(2)));
});

test('ICCV 2025 final counts and ICML 2026 main-track fact sheet use official sources',()=>{
  const a=load('acceptance.json'),sources=load('sources.json');
  const byId=new Map(sources.map(s=>[s.id,s]));
  const iccv=a.find(e=>e.conferenceId==='iccv'&&e.year===2025&&e.track==='Main Conference');
  const icml=a.find(e=>e.conferenceId==='icml'&&e.year===2026&&e.track==='Main Conference');
  assert.ok(iccv&&icml);
  assert.equal(iccv.submissions,11239);
  assert.equal(iccv.accepted,2701);
  assert.equal(iccv.provenance,'official-verified');
  assert.equal(byId.get(iccv.sourceId)?.kind,'official-history');
  assert.equal(byId.get(iccv.sourceId)?.monitor,false,'30 MiB fixed PDF is manually verified, not daily downloaded');
  assert.equal(icml.submissions,24661);
  assert.equal(icml.accepted,6552);
  assert.equal(byId.get(icml.sourceId)?.kind,'official-history');
  assert.match(byId.get(icml.sourceId)?.url,/ICML2026_Fact_Sheet\.pdf$/);
});

test('IJCAI 2027 Main Track preserves organizer AoE deadline and separate non-paper milestones',()=>{
  const source=load('sources.json').find(s=>s.id==='ijcai-27-main');
  assert.equal(source?.kind,'official-cfp');
  const e=editions.find(e=>e.id==='ijcai-2027');
  assert.ok(e);
  const main=e.tracks.find(t=>t.id==='main');
  assert.equal(main.role,'primary');
  assert.equal(e.tracks.filter(t=>t.role==='primary').length,1);
  const abstract=main.events.find(ev=>ev.kind==='abstract');
  const paper=main.events.find(ev=>ev.kind==='paper');
  assert.equal(abstract.original,'2027-01-04T23:59');
  assert.equal(abstract.utc,'2027-01-05T11:59:00.000Z');
  assert.equal(paper.original,'2027-01-11T23:59');
  assert.equal(paper.utc,'2027-01-12T11:59:00.000Z');
  assert.equal(main.events.find(ev=>ev.id==='response-opens').precision,'date');
  assert.equal(main.events.find(ev=>ev.id==='response-closes').utc,'2027-04-03T11:59:00.000Z');
});

test('CVPR 2027 official rebuttal period retains date-only precision and separate CFP evidence',()=>{
  const sources=load('sources.json');
  const cfp=sources.find(s=>s.id==='cvpr-27-cfp');
  assert.equal(cfp.kind,'official-cfp');
  assert.equal(cfp.url,'https://cvpr.thecvf.com/Conferences/2027/CallForPapers');
  const cvpr=editions.find(e=>e.id==='cvpr-2027');
  assert.equal(cvpr.location,'Seattle, USA');
  const main=cvpr.tracks.find(t=>t.id==='main');
  const period=main.events.filter(e=>e.kind==='rebuttal');
  assert.deepEqual(period.map(e=>e.original),['2027-01-25','2027-02-01']);
  for(const e of period){
    assert.equal(e.precision,'date');
    assert.equal(e.timezone,'Etc/GMT+12');
    assert.equal(e.utc,undefined);
    assert.equal(e.sourceId,cfp.id);
  }
  assert.ok(cvpr.changeLog.some(c=>c.sourceId===cfp.id));
});

test('NAACL 2027 Industry direct submission extension overrides outdated CFP table, not ARR',()=>{
  const sources=load('sources.json');
  const edition=editions.find(e=>e.id==='naacl-2027');
  const industry=edition.tracks.find(t=>t.id==='industry');
  const paper=industry.events.find(e=>e.kind==='paper');
  const main=edition.tracks.find(t=>t.id==='main');
  const arr=main.events.find(e=>e.kind==='paper');
  const commit=main.events.find(e=>e.kind==='commitment');
  assert.equal(paper.original,'2026-11-13T23:59');
  assert.equal(paper.timezone,'Etc/GMT+12');
  assert.equal(paper.utc,'2026-11-14T11:59:00.000Z');
  assert.equal(paper.sourceId,'naacl-27-industry');
  assert.equal(sources.find(s=>s.id===paper.sourceId).url,'https://2027.naacl.org/calls/industry_track/');
  assert.equal(arr.original,'2026-10-12T23:59');
  assert.equal(commit.original,'2026-12-23T23:59');
  assert.ok(edition.changeLog.some(c=>c.date==='2026-11-09'&&c.sourceId===paper.sourceId));
});

test('CVPR 2023 acceptance numerator and denominator cite the official CVF report',()=>{
  const row=load('acceptance.json').find(r=>r.conferenceId==='cvpr'&&r.year===2023);
  const source=load('sources.json').find(s=>s.id===row.sourceId);
  assert.equal(row.submissions,9155);
  assert.equal(row.accepted,2359);
  assert.equal(row.rate,25.8);
  assert.equal(source.kind,'official-history');
  assert.equal(source.url,'https://cvpr.thecvf.com/Conferences/2023/BlogPaperSubmissions');
});

test('KDD 2027 specialist Cycle 1 deadlines retain independent official track provenance', () => {
  const kdd = editions.find(e => e.id === 'sigkdd-2027');
  const sources = load('sources.json');
  for (const [trackId, sourceId, urlPart] of [
    ['datasets-c1', 'kdd-27-datasets', 'datasets-and-benchmarks-track-call-for-papers'],
    ['ai4sciences-c1', 'kdd-27-ai4sciences', 'ai4sciences-track-call-for-papers'],
  ]) {
    const track = kdd.tracks.find(t => t.id === trackId);
    const src = sources.find(s => s.id === sourceId);
    assert.ok(track && src, 'missing independent KDD specialist track/source: ' + trackId);
    assert.equal(track.sourceId, sourceId);
    assert.equal(src.kind, 'official-cfp');
    assert.ok(src.url.includes(urlPart));
    const abstract = track.events.find(e => e.kind === 'abstract');
    const paper = track.events.find(e => e.kind === 'paper');
    assert.equal(abstract.original, '2026-07-19T23:59');
    assert.equal(paper.original, '2026-07-26T23:59');
    assert.equal(paper.timezone, 'Etc/GMT+12');
    assert.equal(paper.utc, '2026-07-27T11:59:00.000Z');
    assert.ok(track.events.every(e => e.sourceId === sourceId));
    assert.deepEqual(track.events.filter(e => e.kind === 'rebuttal').map(e => e.original), ['2026-09-29', '2026-10-13']);
    assert.equal(track.events.find(e => e.kind === 'notification').original, '2026-11-14');
    assert.ok(track.events.filter(e => e.precision === 'date').every(e => !e.utc));
    assert.ok(kdd.changeLog.some(c => c.date === '2026-11-16' && c.sourceId === sourceId));
  }
});

test('ICML preserves multiple editions and cites precise clocks from the CFP and author guide', () => {
  const meetings = editions.filter(e => e.conferenceId === 'icml');
  assert.ok(meetings.some(e => e.year === 2026));
  const events = meetings.find(e => e.year === 2027).tracks.find(t => t.id === 'main').events;
  const paper = events.find(ev => ev.kind === 'paper');
  assert.equal(events.find(ev => ev.kind === 'abstract').utc, '2027-01-15T11:59:00.000Z');
  assert.equal(paper.utc, '2027-01-23T11:59:00.000Z');
  assert.equal(paper.sourceId, 'icml-27-cfp');
  assert.equal(events.find(ev => ev.kind === 'camera-ready').sourceId, 'icml-27-authors');
  assert.ok(events.filter(ev => ev.kind === 'notification').every(ev => ev.precision === 'date'));
});

test('ACL commitment, NAACL Demo extension and SIGGRAPH conflicts stay on the correct stages', () => {
  const acl = editions.find(e => e.id === 'acl-2027').tracks.find(t => t.id === 'main');
  assert.equal(acl.events.find(ev => ev.kind === 'commitment').utc, '2027-03-16T11:59:00.000Z');
  const demo = editions.find(e => e.id === 'naacl-2027').tracks.find(t => t.id === 'demo');
  assert.equal(demo.events.find(ev => ev.kind === 'paper').utc, '2026-12-12T11:59:00.000Z');
  const technical = editions.find(e => e.id === 'siggraph-2027').tracks.find(t => t.id === 'technical');
  const conflicts = technical.events.filter(ev => /conflict/i.test(ev.title));
  assert.deepEqual(conflicts.map(ev => ev.utc), ['2027-01-29T22:00:00.000Z']);
});

test('IJCAI 2027 special tracks use independent CFPs and distinct camera-ready dates',()=>{
  const sources=load('sources.json');
  const e=editions.find(e=>e.id==='ijcai-2027');
  const main=e.tracks.find(t=>t.id==='main');
  assert.equal(main.events.find(ev=>ev.id==='author-info').original,'2027-01-11T23:59');
  assert.equal(main.events.find(ev=>ev.id==='non-primary-payment').kind,'payment');
  for(const [id,final] of [['ai4science','2027-05-24'],['ai-health','2027-06-01'],['ai-arts','2027-06-01'],['ai-social-good','2027-05-28']]){
    const t=e.tracks.find(t=>t.id===id);
    assert.equal(t.role,'special');
    assert.equal(sources.find(s=>s.id===t.sourceId).kind,'official-cfp');
    assert.notEqual(t.sourceId,main.sourceId);
    assert.equal(t.events.find(ev=>ev.kind==='camera-ready').original,final+'T23:59');
    assert.equal(t.events.find(ev=>ev.kind==='paper').original,'2027-01-11T23:59');
    assert.ok(!t.events.some(ev=>ev.kind==='abstract'));
  }
});
test('ICCV supplementary deadline is independent and date-only',()=>{
  const e=editions.find(e=>e.id==='iccv-2027');
  const event=e.tracks.find(t=>t.id==='main').events.find(ev=>ev.kind==='supplement');
  assert.equal(event.original,'2027-03-18');
  assert.equal(event.precision,'date');
  assert.equal(event.timezone,'Etc/GMT+12');
  assert.equal(event.utc,undefined);
  assert.equal(event.sourceId,'iccv-27-cfp');
});
test('AISTATS journal presentation and ICWSM rounds stay separate from primary paper deadlines',()=>{
  const j=editions.find(e=>e.id==='aistats-2027').tracks.find(t=>t.id==='journal-to-conference');
  assert.equal(j.role,'special');
  assert.equal(j.events[0].original,'2027-01-18');
  assert.equal(j.events[0].utc,undefined);
  const w=editions.find(e=>e.id==='icwsm-2027');
  assert.deepEqual(w.tracks.filter(t=>t.role==='primary').map(t=>t.events.find(ev=>ev.kind==='paper').original),['2026-05-15T23:59','2026-09-15T23:59','2027-01-15T23:59']);
  assert.equal(w.tracks.find(t=>t.id==='workshop').role,'special');
});
