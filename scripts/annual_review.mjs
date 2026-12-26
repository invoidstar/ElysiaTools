#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { reviewStatus, reviewLabels, reviewTotals } from '../src/lib/annualReview.mjs';
import { isPrimaryTrack, isSubmissionEvent } from '../src/lib/deadlinePriority.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../data/'+name+'.json',import.meta.url),'utf8'));
const {year,checkedAt,gaps}=read('edition-reviews');
const sources=new Map(read('sources').map(s=>[s.id,s]));
const conferenceList=read('conferences');
const covered=new Map(read('editions').filter(e=>e.year===year).map(e=>[e.conferenceId,e]));
const history=new Set(read('acceptance').map(r=>r.conferenceId));
const requested=new Set(conferenceList.filter(c=>c.ccf==='A').map(c=>c.id));
const missing=new Map(gaps.map(g=>[g.conferenceId,g]));
assert.equal(missing.size,gaps.length,'Duplicate follow-up');
assert.ok(Number.isInteger(year) && year>=2027 && year<=2035);
const validDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().slice(0,10)===d;
assert.ok(validDay(checkedAt));
for(const g of gaps) {
  assert.ok(requested.has(g.conferenceId) && !covered.has(g.conferenceId),'Invalid or obsolete gap '+g.conferenceId);
  assert.ok(g.reason?.trim() && validDay(g.verifiedAt) && g.verifiedAt<=checkedAt, 'Missing gap evidence');
  assert.equal(sources.get(g.sourceId)?.kind,'official-series');
}
const rows=conferenceList.flatMap(c=>{
  const edition=covered.get(c.id), gap=missing.get(c.id);
  if (!edition && !gap) {
    assert.ok(!requested.has(c.id),'Missing CCF A review: '+c.id);
    return [];
  }
  const status=reviewStatus(edition);
  const main=edition?.tracks.filter(isPrimaryTrack)??[];
  const source=sources.get((edition??gap).sourceId);
  const verifiedAt=(edition??gap).verifiedAt;
  assert.ok(verifiedAt<=checkedAt,'Refresh checkedAt after reviews');
  assert.ok(source?.url?.startsWith('https://'),'Missing official evidence for '+c.id);
  const notes=gap?[gap.reason]:main.flatMap(t=>t.pending);
  if (status!=='dated') assert.ok(notes.some(n=>n.trim()),'Missing explanation for '+c.id);
  const submissions=main.flatMap(t=>t.events.filter(isSubmissionEvent).map(ev=>({
    track:t.name,kind:ev.kind,original:ev.original,timezone:ev.timezone??null,precision:ev.precision,
    utc:ev.utc??null,registrationRequired:!!t.registrationRequired,
    url:sources.get(ev.sourceId??t.sourceId??edition.sourceId).url
  })));
  return [{conferenceId:c.id,acronym:c.acronym,grade:c.ccf,field:c.fieldZh,year,status,
    label:reviewLabels[status],verifiedAt,source:source.url,hasHistory:history.has(c.id),
    start:edition?.meetingStart??null,end:edition?.meetingEnd??null,submissions,notes}];
});
const summary={};
for (const grade of ['A','B','C']) {
  const subset=rows.filter(r=>r.grade===grade);
  summary[grade]={directory:conferenceList.filter(c=>c.ccf===grade).length,
    ...reviewTotals(subset),withHistory:subset.filter(r=>r.hasHistory).length};
}
assert.equal(summary.A.all,requested.size);
console.log('Annual review',year,checkedAt,JSON.stringify(summary));
if (!process.argv.includes('--check')) {
  const dir=new URL('../public/data/',import.meta.url);
  mkdirSync(dir,{recursive:true});
  const definition='已核验届次或登记待核实原因。主会截稿含已过的摘要或全文，不含专项、修订及终稿。日期未标时刻时不作时区推算。';
  writeFileSync(new URL('conference-review.json',dir),JSON.stringify({year,checkedAt,definition,summary,rows},null,2)+'\n');
  const header=['会议','研究领域','届次','核验状态','会期开始','会期结束','主会摘要或全文（含已过节点，原始时间）','日程来源','核验日期','说明'];
  const cells=rows.filter(r=>r.grade==='A').map(r=>[r.acronym,r.field,r.year,r.label,r.start,r.end,
    r.submissions.map(ev=>[ev.track,ev.kind==='abstract'?'摘要/注册':'全文',ev.original,ev.timezone].filter(Boolean).join(' ')).join(' | '),
    [...new Set([r.source,...r.submissions.map(ev=>ev.url)])].join(' | '),r.verifiedAt,r.notes.join(' | ')]);
  const quote=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
  const csv=[header,...cells].map(row=>row.map(quote).join(',')).join('\r\n');
  writeFileSync(new URL('ccf-a-review.csv',dir),'\uFEFF'+csv+'\r\n');
}
