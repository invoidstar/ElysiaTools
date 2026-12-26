import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {isFutureDeadline,isPrimaryTrack,isSubmissionEvent} from '../src/lib/deadlinePriority.mjs';
import {analyzeBibtex,parseBibtex,sortedBibtex,canonicalDoi} from '../src/lib/bibtex.mjs';

const server = await createServer({
  configFile:false, appType:'custom', server:{middlewareMode:true,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true, include:[]}
});
after(()=>server.close());
const load=name=>server.ssrLoadModule('/src/lib/'+name+'.ts');
const {conferenceResults,emptyConferenceFilters}=await load('conferenceView');
const {conferences,getEditions,editionRows}=await load('catalog');
const {eventDay,displayEvent}=await load('time');
const {calendarICS}=await load('ics');
const {normalizeAcademic,exportAcademic,parseAcademic,mergeAcademic}=await load('storage');
const now=Date.parse('2026-12-26T12:00:00Z');
const results=(filters={},zone='Asia/Shanghai',when=now)=>
  conferenceResults(conferences,{...emptyConferenceFilters,...filters},zone,when);
const find=(rows,id)=>rows.find(r=>r.conf.id===id);
test('conference discovery distinguishes the CCF directory, verified editions and uncertain tracks',()=>{
  assert.equal(results().length,conferences.length);
  const registered=results({status:'recorded'});
  assert.equal(registered.length,conferences.filter(c=>getEditions(c.id).length).length);
  assert.equal(results({status:'untracked'}).length,conferences.length-registered.length);
  assert.equal(find(registered,'icml').edition.id,'icml-2027');
  assert.equal(find(results({track:'primary'}),'icra').state,'review');
  assert.equal(find(results({track:'primary'}),'acm-mm').state,'tbd');
  assert.equal(find(results({track:'special'}),'icra').row.track.id,'arts');
  assert.equal(find(results({track:'primary'}),'sigkdd').row.track.id,'research-c2');
  assert.equal(isPrimaryTrack(find(results({track:'special'}),'sigkdd').row.track),false);
});
test('initial submission search excludes later stages but keeps them in the calendar',()=>{
  for(const kind of ['commitment','revision','supplement','notification','finalization'])assert.ok(!isSubmissionEvent({kind}));
  const acl=find(results({},'utc',Date.parse('2027-02-01T00:00:00Z')),'acl');
  assert.equal(acl.state,'closed');
  assert.ok(acl.events.some(r=>r.event.kind==='commitment'));
});
test('any matching paper deadline can follow a registration outside the search dates',()=>{
  const filter={from:'2027-01-23',to:'2027-01-23',track:'primary'};
  const result=find(results(filter),'icml');
  assert.equal(result.row.event.kind,'paper');
  assert.equal(find(results({...filter,scope:'next'}),'icml'),undefined);
  assert.equal(find(results(filter,'aoe'),'icml'),undefined);
  assert.equal(eventDay(result.row.event,'aoe'),'2027-01-22');
  assert.equal(eventDay({precision:'minute',utc:'2026-12-31T23:30:00Z'},'Asia/Shanghai'),'2027-01-01');
  assert.deepEqual(results({...filter,to:'2027-01-01'}),[]);
});
test('date-only deadlines retain the announced day across timezones, including the end of AoE',()=>{
  const day=editionRows(getEditions('iccv')[0]).find(r=>r.event.kind==='abstract').event;
  assert.equal(eventDay(day,'Asia/Shanghai'),'2027-03-04');
  assert.match(displayEvent(day,'utc'),/AoE/);
  assert.ok(isFutureDeadline(day,Date.parse('2027-03-05T11:59:59Z')));
  assert.ok(!isFutureDeadline(day,Date.parse('2027-03-05T12:00:00Z')));
  assert.ok(!isFutureDeadline({...day,timezone:'America/Los_Angeles'},Date.parse('2027-03-05T08:00:00Z')));
});
test('date-only ICS stays all day, has stable IDs and optional alarms without guessing a zone',()=>{
  const row=editionRows(getEditions('iros')[0]).find(r=>r.event.kind==='paper');
  const sample={...row,event:{...row.event,original:'2096-02-29',title:'会议摘要'.repeat(30)}};
  const raw=calendarICS([sample],true,3);
  const ics=raw.replace(/\r\n /g,'');
  assert.match(ics,/DTSTART;VALUE=DATE:20960229/);
  assert.match(ics,/DTEND;VALUE=DATE:20960301/);
  assert.match(ics,/Official zone: not specified/);
  assert.match(ics,/TRIGGER:-P3D/);
  assert.ok(raw.split('\r\n').every(s=>Buffer.byteLength(s)<=75));
  const plain=calendarICS([sample]);
  assert.doesNotMatch(plain,/VALARM/);
  assert.equal(plain.match(/UID:.+/)[0],raw.match(/UID:.+/)[0]);
});
test('annual-only journal IDs, filters and notes survive hydration and V1 backup round trips',()=>{
  const annual='journal-abcdef0123456789ab';
  const a=normalizeAcademic({conferences:['icml'],journals:[annual,annual],compare:[annual],
    savedFilters:[{label:'ICML',historyOnly:true,track:'primary',scope:'any',status:'review'}],
    notes:{['j:'+annual]:'read first'},reminderDays:7});
  assert.deepEqual(a.journals,[annual]);
  assert.deepEqual(a.compare,[annual]);
  assert.deepEqual(parseAcademic(exportAcademic(a)),a);
  const other=normalizeAcademic({...a,conferences:['iccv'],notes:{['j:'+annual]:'old'},savedFilters:[{label:'ICCV'}]});
  const merged=mergeAcademic(a,other);
  assert.equal(merged.notes['j:'+annual],'read first');
  assert.equal(merged.savedFilters.length,2);
  assert.deepEqual(mergeAcademic(merged,other),merged);
  assert.deepEqual(merged.conferences,['icml','iccv']);
  assert.throws(()=>parseAcademic(exportAcademic({...a,journals:['invalid']})));
});
test('BibTeX sorting mirrors output and dedupe preserves balanced DOI punctuation and arXiv versions',()=>{
  assert.equal(canonicalDoi('{https://doi.org/10.1000/A(b)}'),'10.1000/a(b)');
  const parsed=parseBibtex('@article{a,year={2025},eprint={2601.01234v1}}\n@article{z,year={2026},url={https://arxiv.org/pdf/2601.01234v3.pdf}}');
  assert.deepEqual(sortedBibtex(parsed.entries).map(e=>e.key),['z','a']);
  assert.equal(analyzeBibtex(parsed).duplicateIds.length,1);
});

test('tutorial calls, author actions and USENIX review cycles keep distinct purposes',()=>{
  const cvpr=find(results({track:'special'}),'cvpr');
  assert.equal(cvpr.row.track.id,'tutorial');
  assert.equal(cvpr.row.event.utc,'2027-01-12T07:59:00.000Z');
  assert.equal(find(results({track:'primary'}),'cvpr').state,'closed');
  assert.equal(find(results({track:'primary'}),'chi').state,'closed');
  assert.equal(editionRows(getEditions('chi')[0]).filter(r=>r.event.kind==='finalization').length,3);
  for(const t of getEditions('usenix-security')[0].tracks)
    assert.equal(t.events.filter(e=>e.kind==='rebuttal').length,2);
});

test('rolling submission windows separate registered authors from future entry points',()=>{
  const vldb=find(results({track:'primary'}),'vldb');
  assert.equal(vldb.row.event.utc,'2027-01-02T01:00:00.000Z');
  assert.equal(vldb.row.track.registrationRequired,true);
  assert.equal(vldb.edition.tracks.length,12);
  const next=find(results({track:'primary',status:'entry'}),'vldb');
  assert.equal(next.row.event.utc,'2027-01-26T01:00:00.000Z');
  assert.equal(next.row.track.id,'research-2027-02');
  assert.equal(next.row.event.kind,'abstract');
  assert.equal(find(results({track:'primary',status:'entry'}),'esorics').row.track.id,'winter');
  assert.equal(find(results({track:'primary'}),'icdcs').row.event.precision,'date');
  assert.equal(find(results({track:'primary'}),'sig-metrics').row.track.id,'cycle-3');
});

test('annual CCF A review partitions the catalogue and separates undated or rolling calls',async()=>{
  const {reviewYear,annualCounts}=await load('conferenceView');
  const grouped=['dated','rolling','pending','tracking'].flatMap(review=>{
    const subset=results({review});
    assert.equal(subset.length,annualCounts[review]);
    return subset;
  });
  const ids=conferences.filter(c=>c.ccf==='A').map(c=>c.id).sort();
  assert.deepEqual(grouped.map(r=>r.conf.id).sort(),ids);
  assert.equal(annualCounts.all,ids.length);
  assert.equal(results({review:'all',historyOnly:true}).length,ids.length);
  for(const item of grouped) {
    assert.equal(item.conf.ccf,'A');
    if(item.edition)assert.equal(item.edition.year,reviewYear);
    else assert.ok(item.gap?.reason);
  }
  for(const r of results({review:'dated'}))
    assert.ok(r.events.some(e=>isSubmissionEvent(e.event) && isPrimaryTrack(e.track)));
  for(const r of results({review:'rolling'})) {
    assert.equal(r.state,'rolling');
    assert.equal(r.row,undefined);
  }
  assert.ok(!results({review:'all',grade:'B'}).length);
});

test('annual status measures evidence even when a meeting has only revisions or a special call', async()=>{
  const {reviewStatus}=await import('../src/lib/annualReview.mjs');
  const track=(role,kind,mode)=>({role,mode,events:kind?[{kind}]:[]});
  assert.equal(reviewStatus(), 'tracking');
  assert.equal(reviewStatus({tracks:[track('special','paper'),track('primary','revision')]}),'pending');
  assert.equal(reviewStatus({tracks:[track('primary',null,'rolling')]}),'rolling');
  assert.equal(reviewStatus({tracks:[track('primary','abstract'),track('primary')]}),'dated');
  assert.equal(find(results({review:'dated',track:'primary'}),'sigmod').state,'closed');
  assert.ok(!find(results({review:'dated',status:'entry',track:'primary'}),'sigmod'));
});

test('initial submission presets and ICS respect the calendar window and registration', async()=>{
  const {upcomingWindow,submissionExport}=await load('conferenceView');
  assert.equal(upcomingWindow('2028-02-01',30).to,'2028-03-01');
  assert.equal(upcomingWindow('2026-12-26',30).to,'2027-01-24');
  const period=upcomingWindow('2026-12-26',30);
  const rows=results({review:'all',...period});
  const exported=submissionExport(rows,now);
  assert.equal(find(results(),'vldb').nextEntry.track.id,'research-2027-02');
  assert.ok(!exported.some(r=>r.conference.id==='vldb' && r.track.id==='research-2027-01'));
  for(const r of exported){
    const day=eventDay(r.event,'Asia/Shanghai');
    assert.ok(day>=period.from && day<=period.to);
    assert.ok(isFutureDeadline(r.event,now) && isPrimaryTrack(r.track) && isSubmissionEvent(r.event));
  }
  const ics=calendarICS(exported,false);
  assert.equal(ics.match(/BEGIN:VEVENT/g).length,exported.length);
  assert.ok(ics.includes('ICML 2027') && !ics.includes('OpenReview'));
  const events=editionRows(getEditions('icml').find(e=>e.year===2027)).filter(r=>isPrimaryTrack(r.track));
  assert.equal(events.filter(r=>r.event.kind==='preparation').length,2);
  assert.ok(events.some(r=>r.event.kind==='payment' && !r.event.utc && r.event.original==='2027-01-28'));
  assert.equal(submissionExport([{events}],now).length,2);
});

test('review filters survive a backup, unknown presets cannot hide the catalogue',()=>{
  const backup=normalizeAcademic({savedFilters:[
    {id:'1',label:'A',review:'rolling',grade:'A',status:'rolling'},
    {id:'2',label:'B',review:'bogus'}]});
  const saved=parseAcademic(exportAcademic(backup)).savedFilters;
  assert.equal(saved[0].review,'rolling');
  assert.equal(saved[0].status,'rolling');
  assert.equal(saved[1].review,'');
});

test('overlapping calls stay searchable across years without changing annual review counts',()=>{
  const sigmod=find(results({track:'primary',status:'entry'}),'sigmod');
  assert.equal(sigmod.edition.year,2028);
  assert.equal(sigmod.row.event.utc,'2027-01-11T11:59:00.000Z');
  assert.equal(sigmod.row.track.registrationRequired,true);
  const demo=find(results({track:'special'}),'sigmod');
  assert.equal(demo.edition.year,2027);
  const multi=find(results({from:'2027-01-01',to:'2027-02-28'}),'sigmod');
  assert.ok(multi.events.some(e=>e.edition.year===2027 && e.event.kind==='revision'));
  assert.ok(multi.events.some(e=>e.edition.year===2028 && e.event.kind==='paper'));
  const locked=find(results({review:'all'}),'sigmod');
  assert.ok(locked.events.every(e=>e.edition.year===2027));
  assert.equal(find(results({track:'primary'}),'pods').row.event.original,'2027-05-26T23:59');
  assert.equal(new Set(multi.events.map(e=>[e.edition.id,e.track.id,e.event.id].join('/'))).size,multi.events.length);
});
