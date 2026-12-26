#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
const conferences = load('data/conferences.json');
const editions = load('data/editions.json');
const journals = load('data/journals.json');
const sources = load('data/sources.json');
const acceptance = load('data/acceptance.json');
const coverage = load('data/ccf-coverage.json');
const check = (condition, reason) => assert.ok(condition, reason);
const grade = v => v === null || ['A','B','C'].includes(v);
const yyyyMmDd = text => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text;
};
function localClock(instant, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone, year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  });
  const p = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({type,value}) => [type,value]));
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}
const sourceIds = new Set(sources.map(x => x.id));
const confIds = new Set(conferences.map(x => x.id));
const journalIds = new Set(journals.map(x => x.id));
function validISSN(issn) {
  if (issn === null) return true;
  if (!/^\d{4}-\d{3}[\dX]$/.test(issn)) return false;
  const chars = issn.replace('-', '');
  let sum = 0;
  for (let i=0;i<8;i++) sum += (chars[i] === 'X' ? 10 : Number(chars[i])) * (8 - i);
  return sum % 11 === 0;
}
function source(id, context) { check(sourceIds.has(id), context + ': missing source ' + id); }
function unique(list, label) { check(new Set(list).size === list.length, label + ': duplicate ID'); }

unique(sources.map(x => x.id), 'source');
for (const s of sources) {
  check(s.title && s.url?.startsWith('https://'), 'source requires HTTPS URL/title: ' + s.id);
  check(yyyyMmDd(s.verifiedAt), 'source verification date invalid: ' + s.id);
}
check(confIds.size === conferences.length, 'conference IDs are not unique');
for (const c of conferences) {
  check(c.id && c.acronym && c.name && c.field && c.fieldZh, 'incomplete conference: ' + c.id);
  check(grade(c.ccf), 'bad grade: ' + c.id);
  check(c.ccfYear === 2026, 'conference CCF edition mismatch: ' + c.id);
  source(c.sourceId, c.id);
  if (c.website !== null) check(c.website.startsWith('https://'), 'invalid conference URL: ' + c.id);
}
check(journalIds.size === journals.length, 'journal IDs are not unique');
for (const j of journals) {
  check(j.id && j.acronym && j.name && j.field, 'incomplete journal: ' + j.id);
  check(grade(j.ccf), 'bad journal CCF grade: ' + j.id);
  check(j.ccf ? j.ccfYear === 2026 : j.ccfYear === null, 'journal edition/grade mismatch: ' + j.id);
  check(['open','hybrid','subscription','unknown'].includes(j.oa), 'bad OA type: ' + j.id);
  for (const issn of [j.issn,j.eissn,j.issnL]) check(validISSN(issn), 'bad ISSN: ' + j.id + ' ' + issn);
  source(j.sourceId, j.id);
  for (const i of j.indicators) {
    check(i.system && Number.isInteger(i.year) && i.year > 1950 && i.value, 'indicator needs year/system/value: ' + j.id);
    source(i.sourceId, j.id + ': indicator');
  }
}
const journalRates = load('data/journal-acceptance.json');
unique(journalRates.map(r=>r.journalId+'/'+r.year), 'journal acceptance record');
for (const row of journalRates) {
  check(journalIds.has(row.journalId) || /^journal-[0-9a-f]{18}$/.test(row.journalId), 'invalid journal identity');
  check(row.source?.trim() && row.url?.startsWith('https://') && row.scope?.trim() && yyyyMmDd(row.verifiedAt), 'missing journal acceptance evidence');
  check(row.year===null || (Number.isInteger(row.year) && row.year>=1900 && row.year<=Number(row.verifiedAt.slice(0,4))), 'invalid journal acceptance year');
  check(['annual','typical','snapshot'].includes(row.disclosure) && (row.disclosure==='annual')===(row.year!==null),
    'journal disclosure period mismatch: '+row.journalId);
  check(Number.isFinite(row.rate) && row.rate>=0 && row.rate<=100, 'invalid journal acceptance rate');
}
unique(editions.map(e => e.id), 'edition');
unique(editions.map(e => e.conferenceId + '/' + e.year), 'conference year');
let tracks = 0, events = 0, timed = 0, days = 0;
for (const e of editions) {
  check(confIds.has(e.conferenceId), 'edition references unknown conference: ' + e.id);
  check(e.id && Number.isInteger(e.year) && e.year >= 2020 && e.year <= 2035, 'bad edition: ' + e.id);
  check(yyyyMmDd(e.verifiedAt), 'edition verification invalid: ' + e.id);
  if (e.meetingStart) check(yyyyMmDd(e.meetingStart), 'bad meeting start: ' + e.id);
  if (e.meetingEnd) check(yyyyMmDd(e.meetingEnd), 'bad meeting end: ' + e.id);
  if (e.meetingStart && e.meetingEnd) check(e.meetingStart <= e.meetingEnd, 'reversed meeting dates: ' + e.id);
  source(e.sourceId, e.id);
  check(e.website?.startsWith('https://'), 'bad annual URL: ' + e.id);
  source(e.websiteSourceId, e.id + ' website');
  for (const change of e.changeLog) {
    check(yyyyMmDd(change.date) && change.date <= e.verifiedAt && change.note?.trim(), 'bad change log: ' + e.id);
    source(change.sourceId, e.id + ' change log');
  }
  unique(e.tracks.map(t => t.id), 'track in ' + e.id);
  tracks += e.tracks.length;
  for (const t of e.tracks) {
    check(['primary','special'].includes(t.role),'track requires explicit primary or special role: '+e.id+'/'+t.id);
    const key=e.id+'/'+t.id;
    check(t.mode==null || (t.mode==='rolling' && !t.events.some(ev=>['paper','abstract'].includes(ev.kind)) && t.pending.length),
      'rolling track needs a policy and cannot contain a fixed submission: '+key);
    if(t.registrationRequired) {
      const registration=t.events.find(ev=>ev.kind==='abstract');
      const paper=t.events.find(ev=>ev.kind==='paper');
      check(registration && (!paper || (registration.utc && paper.utc ? registration.utc<=paper.utc :
        registration.original.slice(0,10)<=paper.original.slice(0,10))), 'invalid registration sequence: '+key);
    }
    check(t.id && t.name && Array.isArray(t.pending) && Array.isArray(t.events), 'bad track: ' + t.id);
    check(t.events.length || t.pending.some(v => v.trim()), 'empty track needs a pending item: ' + e.id + '/' + t.id);
    if (t.sourceId) source(t.sourceId, t.id);
    unique(t.events.map(ev => ev.id), 'events in ' + e.id + '/' + t.id);
    for (const event of t.events) {
      events++;
      check(event.id && event.title && ['abstract','paper','commitment','supplement','rebuttal','notification','camera-ready','review','revision','finalization','preparation','payment'].includes(event.kind), 'bad event: ' + event.id);
      check(['minute','date'].includes(event.precision), 'missing precision: ' + event.id);
      const context = e.id + '/' + t.id + '/' + event.id;
      if (event.timezone != null) {
        try { new Intl.DateTimeFormat('en-US',{timeZone:event.timezone}); }
        catch { throw new Error('unknown IANA time zone: ' + context + ' ' + event.timezone); }
      }
      if (event.sourceId) source(event.sourceId, event.id);
      if (event.precision === 'date') {
        days++; check(yyyyMmDd(event.original) && !event.utc, 'date-only event must not have invented time: ' + event.id);
      } else {
        timed++;
        check(event.timezone && yyyyMmDd(event.original?.slice(0, 10)) && /T\d{2}:\d{2}$/.test(event.original) && event.original.length === 16,
          'precise event requires date, local clock and time zone: ' + context);
        check(/T\d{2}:\d{2}:00\.000Z$/.test(event.utc) && Number.isFinite(Date.parse(event.utc)) &&
          new Date(event.utc).toISOString() === event.utc, 'invalid UTC minute: ' + context);
        check(localClock(event.utc, event.timezone) === event.original, 'UTC conversion mismatch: ' + context);
      }
    }
  }
}
check(sources.some(s => s.id === 'ccf-2026'), 'CCF 2026 source required');
function verifyCCFEntries(venue, kind) {
  if (venue.ccf === null) {
    check((venue.ccfEntries || []).length === 0, kind + ' unranked entry cannot claim CCF category: ' + venue.id);
    return 0;
  }
  check(venue.ccfEntries?.length > 0, 'CCF entries missing from '+kind+': ' + venue.id);
  unique(venue.ccfEntries.map(v=>v.field), kind + ' CCF fields for ' + venue.id);
  for (const entry of venue.ccfEntries) {
    check(['A','B','C'].includes(entry.grade), kind + ' CCF entry grade invalid: ' + venue.id);
    check(entry.year === coverage.edition && entry.field && entry.fieldZh && Number.isInteger(entry.seq),
      kind + ' CCF entry must contain grade/year/subject/sequence: ' + venue.id);
  }
  check(venue.ccfEntries.some(entry=>entry.grade===venue.ccf),'CCF principal grade mismatch: ' + venue.id);
  return venue.ccfEntries.length;
}
const listedConferences = conferences.reduce((n,v)=>n+verifyCCFEntries(v,'conference'),0);
const listedJournals = journals.reduce((n,v)=>n+verifyCCFEntries(v,'journal'),0);
check(coverage.edition===2026 && coverage.listedRows===681 && coverage.fields===10,
  'CCF seventh edition metadata invalid');
check(conferences.length === coverage.uniqueConferences && listedConferences === coverage.conferenceRows,
  'CCF 2026 conference directory coverage incomplete');
check(journals.filter(j=>j.ccf!==null).length === coverage.uniqueCCFJournals &&
    listedJournals === coverage.journalRows,
  'CCF 2026 journal directory coverage incomplete');
check(listedConferences+listedJournals === coverage.listedRows,
  'CCF directory row count mismatch');
check(coverage.uniqueCCFJournals === 291 && coverage.journalRows === 295 &&
    journals.filter(j=>j.ccf===null).length === coverage.supplementalJournals,
  'Cross-listed journals must be deduplicated without losing subject memberships');
const approval=new Set();
for (const row of acceptance) {
  check(confIds.has(row.conferenceId),'acceptance references unknown conference: '+row.conferenceId);
  check(Number.isInteger(row.year)&&row.year>=1990&&row.year<=new Date().getUTCFullYear()+1&&row.track,
    'acceptance requires official year and track: '+row.conferenceId);
  check(typeof row.rate==='number'&&row.rate>=0&&row.rate<=100&&Number.isFinite(row.rate),
    'acceptance rate invalid: '+row.conferenceId+' '+row.year);
  source(row.sourceId, 'acceptance history');
  if(row.submissions!=null)check(Number.isInteger(row.submissions)&&row.submissions>0,
    'submissions invalid: '+row.conferenceId);
  if(row.accepted!=null)check(Number.isInteger(row.accepted)&&row.accepted>0,
    'accepted invalid: '+row.conferenceId);
  if(row.submissions!=null&&row.accepted!=null) {
    check(row.accepted<=row.submissions,'accepted exceeds submissions: '+row.conferenceId);
    check(Math.abs(100*row.accepted/row.submissions-row.rate)<=0.6,
      'acceptance numerator/denominator conflict: '+row.conferenceId+' '+row.year);
  }
  const key=[row.conferenceId,row.year,row.track].join('::');
  check(!approval.has(key),'duplicate historical acceptance row: '+key);
  approval.add(key);
}
for(const j of journals)for(const i of j.indicators){
  check(['jif','jcr','cas','xinrui','articles'].includes(i.system),
    'journal metric system not recognized: '+j.id);
  if(i.system==='jcr')check(/^Q[1-4]$/.test(i.value),'JCR quartile invalid '+j.id);
  if(i.system==='cas'||i.system==='xinrui')
    check(i.license && i.sourceId,'division record requires explicit licensed provenance '+j.id);
}
const audited = load('data/metric-source-audit.json');
check(audited.previousAudit?.referenceJournalIdentities === journals.length,
  'Original CCF journal count differs from historical audit');
check(audited.compiledPublicData?.indexedJournals >= 20000 &&
      audited.compiledPublicData?.entriesWithAnyIndicators >= 19000,
  'Annual full-journal compilation coverage unexpectedly low');
check(['cas2025','xinrui2026','jcr2025'].every(key =>
  Number.isInteger(audited.originalSourceRows?.[key]) &&
  audited.originalSourceRows[key] > 20000
), 'Expected verified annual CSV source row counts');
check(['cas','xinrui','jcr'].every(key =>
  Number.isInteger(audited.previousAudit?.approximateMatches?.[key]) &&
  audited.previousAudit.approximateMatches[key] <= journals.length
), 'Historical source matching audit is incomplete');
check(audited.rightsStatus?.includes('independent verification not recorded'),
  'The site operator permission claim must not imply verified provider licensing');
check(acceptance.length>=1000,'historical acceptance coverage unexpectedly low');
check(new Set(acceptance.map(r=>r.conferenceId)).size>=200,'too few conference histories');
const acceptanceKinds=new Set(acceptance.map(r=>sources.find(s=>s.id===r.sourceId)?.kind));
check(acceptanceKinds.has('official-history') && acceptanceKinds.has('community-history'),
  'official and community history sources must both be retained');
const xinrui=journals.filter(j=>j.indicators.some(m=>m.system==='xinrui' && m.year===2026));
check(xinrui.length>=8,'expected curated 2026 XinRui public reference facts');
for (const j of xinrui)for(const m of j.indicators.filter(x=>x.system==='xinrui')){
  check(/^[1-4]区$/.test(m.value), 'invalid XinRui division: '+j.id);
  const sr=sources.find(s=>s.id===m.sourceId);
  check(sr?.kind==='thirdparty-public-fact' && sr.url.includes('letpub.com.cn'),
    'single-journal source must not be mislabeled official: '+j.id);
}

console.log('VALID: CCF 2026 '+coverage.listedRows+' recommendation rows / '+coverage.uniqueConferences+' conferences / '+coverage.uniqueCCFJournals+' ranked journals / '+acceptance.length+' acceptance records.');
console.log('VALID: ' + conferences.length + ' conferences / ' + journals.length + ' journals / ' + editions.length + ' editions / ' + tracks + ' tracks / ' + events + ' events (' + timed + ' timed, ' + days + ' date-only).');
