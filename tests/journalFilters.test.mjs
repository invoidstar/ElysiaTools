import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {journalTierOptions,matchesJournalRankFilters,rankPreview,numericJif,compareJif,inJifRange} from '../src/lib/journalFilters.mjs';
const rated={
  indicators:[
    {system:'cas',value:'1区',category:'工程技术'},
    {system:'cas',value:'2区',category:'小类:ROBOTICS'},
    {system:'xinrui',value:'3区',category:'医学'},
    {system:'xinrui',value:'1区',category:'第二大类:工程技术'},
    {system:'jcr',value:'Q2',category:'ROBOTICS'},
    {system:'jif',value:'6.1'}
  ],
  diagnostic:{status:{cas:'available',xinrui:'available',jcr:'available',jif:'available'},issues:[]}
};
const unrated={
  indicators:[],
  diagnostic:{status:{cas:'not_in_source',xinrui:'source_no_metric',jcr:'not_in_source',jif:'not_in_source'},issues:['title_issn_conflict']}
};
test('independent grade dropdown has 12 categorized options without first choosing a rating system',()=>{
  const options=journalTierOptions();
  assert.equal(options.length,12);
  for(const code of ['cas|1区','xinrui|1区','jcr|Q1'])
    assert.ok(options.some(x=>x.value===code));
  assert.deepEqual(journalTierOptions('jif'),[]);
});
test('rank filtering does not confuse JCR quartiles with CAS/XinRui major and subcategories',()=>{
  assert.equal(matchesJournalRankFilters(rated,'','','cas|1区'),true);
  assert.equal(matchesJournalRankFilters(rated,'','','xinrui|1区'),false);
  assert.equal(matchesJournalRankFilters(rated,'','','jcr|Q2'),true);
  assert.equal(matchesJournalRankFilters(rated,'','','cas|2区'),false);
  assert.equal(matchesJournalRankFilters(rated,'cas','','jcr|Q2'),false);
  assert.equal(matchesJournalRankFilters(rated,'jcr','','jcr|Q2'),true);
});
test('data status can be selected without choosing a rating system first',()=>{
  assert.equal(matchesJournalRankFilters(unrated,'','source_no_metric'),true);
  assert.equal(matchesJournalRankFilters(unrated,'cas','source_no_metric'),false);
  assert.equal(matchesJournalRankFilters(unrated,'xinrui','source_no_metric'),true);
  assert.equal(matchesJournalRankFilters(unrated,'','not_in_source'),true);
  assert.equal(matchesJournalRankFilters(unrated,'','issues'),true);
  assert.equal(matchesJournalRankFilters(unrated,'','available'),false);
  assert.equal(matchesJournalRankFilters(rated,'','available'),true);
  assert.equal(matchesJournalRankFilters(rated,'jif','available'),true);
  assert.equal(matchesJournalRankFilters(unrated,'cas','all'),true);
});
test('default filters preserve the complete journal list, while chosen evaluation requires metrics',()=>{
  assert.equal(matchesJournalRankFilters(unrated),true);
  assert.equal(matchesJournalRankFilters(rated),true);
  assert.equal(matchesJournalRankFilters(unrated,'cas'),false);
  assert.equal(matchesJournalRankFilters(rated,'cas'),true);
});

test('the displayed JCR quartile reflects the matching discipline and tier',()=>{
  const journal={indicators:[...rated.indicators,
    {system:'jcr',value:'Q1',category:'AI'},
    {system:'jcr',value:'Q2',category:'ALGORITHMS'}]};
  assert.equal(rankPreview(journal,'jcr').value,'Q1 / Q2');
  assert.equal(rankPreview(journal,'jcr','jcr|Q2').value,'Q2 / Q1');
  assert.equal(rankPreview(journal,'jcr','','jcr|ROBOTICS').value,'Q2');
  assert.equal(matchesJournalRankFilters(journal,'jcr','','jcr|Q2','jcr|AI'),false);
  assert.equal(matchesJournalRankFilters(journal,'jcr','','jcr|Q1','jcr|AI'),true);
  assert.equal(matchesJournalRankFilters(journal,'','','jcr|Q1','cas|工程技术'),false);
});
test('subcategories and secondary majors can be explicitly selected',()=>{
  const secondary='xinrui|第二大类:工程技术';
  const sub='cas|小类:ROBOTICS';
  assert.equal(matchesJournalRankFilters(rated,'cas','','cas|2区',sub),true);
  assert.equal(matchesJournalRankFilters(rated,'xinrui','','xinrui|1区',secondary),true);
  assert.equal(rankPreview(rated,'xinrui').value,'3区');
  assert.equal(rankPreview(rated,'xinrui','xinrui|1区',secondary).value,'1区');
  assert.equal(rankPreview(rated,'cas','cas|2区',sub).matched,true);
  assert.equal(rankPreview(unrated,'jcr'),null);
});
test('JIF ranges are inclusive and preserve zero, without interpreting non-numeric bounds as exact data',()=>{
  assert.equal(numericJif(rated),6.1);
  assert.equal(numericJif(unrated),null);
  assert.equal(numericJif({indicators:[{system:'jif',value:'<0.1'}]}),null);
  assert.equal(numericJif({indicators:[{system:'jif',value:'0.0'}]}),0);
  assert.equal(inJifRange(0,'0','0'),true);
  assert.equal(inJifRange(null,'',''),true);
  assert.equal(inJifRange(null,'0',''),false);
  assert.equal(inJifRange(6.1,'6.1','6.1'),true);
  assert.equal(inJifRange(6.1,'6.2','6.1'),false);
});
test('JIF sorting handles numeric order and places gaps last in both directions',()=>{
  const values=[null,1.1,0,11.2,null,6.6];
  assert.deepEqual([...values].sort((a,b)=>compareJif(a,b,true)),[11.2,6.6,1.1,0,null,null]);
  assert.deepEqual([...values].sort((a,b)=>compareJif(a,b,false)),[0,1.1,6.6,11.2,null,null]);
});
test('acceptance data is independently dated, explicitly scoped and deduplicated by journal and period',()=>{
  const load=name=>JSON.parse(readFileSync(new URL('../data/'+name+'.json',import.meta.url),'utf8'));
  const ids=new Set(load('journals').map(j=>j.id));
  const seen=new Set();
  const rows=load('journal-acceptance');
  assert.ok(rows.length);
  for(const r of rows){
    const key=r.journalId+'|'+r.year;
    assert.ok(ids.has(r.journalId) || /^journal-[a-f0-9]{18}$/.test(r.journalId),key);
    assert.ok(!seen.has(key),key);
    seen.add(key);
    assert.match(r.verifiedAt,/^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Date(r.verifiedAt).toISOString().slice(0,10),r.verifiedAt);
    assert.ok(r.year===null || Number.isInteger(r.year) && r.year>=1900 && r.year<=Number(r.verifiedAt.slice(0,4)),key);
    assert.ok(Number.isFinite(r.rate) && r.rate>=0 && r.rate<=100,key);
    assert.ok(r.scope.trim() && r.source.trim(),key);
    assert.equal(new URL(r.url).protocol,'https:');
    if(r.year===null) assert.match(r.scope,/典型|未注明/);
  }
});

test('journal yearly figures, editorial estimates and undated metric snapshots remain separate',()=>{
  const rates=JSON.parse(readFileSync(new URL('../data/journal-acceptance.json',import.meta.url),'utf8'));
  assert.ok(new Set(rates.map(r=>r.journalId)).size>=22);
  for(const r of rates){
    assert.ok(['annual','snapshot','typical'].includes(r.disclosure));
    assert.equal(r.disclosure==='annual',Number.isInteger(r.year));
  }
  assert.ok(rates.some(r=>r.journalId==='ral' && r.disclosure==='annual'));
  assert.ok(rates.some(r=>r.journalId==='tasae' && r.disclosure==='typical'));
  assert.ok(rates.some(r=>r.journalId==='iet-cvi' && r.disclosure==='snapshot'));
});
