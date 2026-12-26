/**
 * Independent, source-aware journal ranking filters.
 * Each selector remains usable without a prior evaluation-system selection.
 * Prefixes prevent CAS 1区, XinRui 1区 and JCR Q1 from being conflated.
 */
export const RATING_SYSTEMS = ['cas','xinrui','jcr','jif'];
const tiers = {
  cas: ['1区','2区','3区','4区'],
  xinrui: ['1区','2区','3区','4区'],
  jcr: ['Q1','Q2','Q3','Q4']
};
const labels = {
  cas: '中科院 2025',
  xinrui: '新锐 2026',
  jcr: 'JCR 2025'
};
export function journalTierOptions(system='') {
  return (system ? [system] : ['cas','xinrui','jcr']).flatMap(k=>
    (tiers[k]||[]).map(value=>({value:k+'|'+value,label:value,group:labels[k]})));
}
// The same row must satisfy category and tier. Without an explicit category,
// CAS/XinRui tiers refer to the primary major only, while JCR checks all subjects.
function primary(metric) {
  return !/^(小类|第二大类):/.test(metric.category || '');
}
export function matchesJournalRankFilters(journal,system='',status='',tier='',subject='') {
  if (!system && !status && !tier && !subject) return true;
  const metrics=journal.indicators||[];
  const systems=system?[system]:RATING_SYSTEMS;
  const hasMetric=systems.some(key=>metrics.some(m=>m.system===key));
  let valid=true;
  if(status==='' && system)valid=hasMetric;
  else if(status==='available')valid=hasMetric;
  else if(status==='issues')valid=Boolean(journal.diagnostic?.issues?.length);
  else if(status && status!=='all')
    valid=systems.some(key=>journal.diagnostic?.status?.[key]===status);
  if(!valid)return false;
  if (!tier && !subject) return true;
  const [rankSystem,grade] = tier.split('|');
  if (tier && (!grade || !tiers[rankSystem]?.includes(grade))) return false;
  if (system && tier && system !== rankSystem) return false;
  return metrics.some(m =>
    (!system || system === m.system) &&
    (!subject || subject === m.system + '|' + m.category) &&
    (!tier || (m.system === rankSystem && m.value === grade &&
      (subject || rankSystem === 'jcr' || primary(m)))));
}

// List cards emphasize the matching quartile and preserve all the other
// quartiles. Comparisons and details can show every associated discipline.
export function rankPreview(journal, system, tier='', subject='') {
  const rows = journal.indicators.filter(m => m.system === system);
  const focused = subject.startsWith(system + '|');
  const relevant = focused ? rows.filter(m => subject === system + '|' + m.category)
    : ['cas','xinrui'].includes(system) ? rows.filter(primary) : rows;
  if (!relevant.length) return null;
  const values = [...new Set(relevant.map(m => m.value))].sort();
  const hit = values.find(v => system + '|' + v === tier);
  const title = relevant.map(m => [m.category,m.value].filter(Boolean).join(' · ')).join(' / ');
  return {value:(hit ? [hit,...values.filter(v=>v!==hit)] : values).join(' / '),
    title, matched:!!hit || focused};
}

export function numericJif(journal) {
  const raw = journal.indicators.find(m=>m.system==='jif')?.value?.trim();
  if (!raw || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return null;
  return Number.isFinite(Number(raw)) ? Number(raw) : null;
}
export function compareJif(a,b,descending) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return descending ? b-a : a-b;
}
export function inJifRange(value,min,max) {
  if (!min && !max) return true;
  return value != null && (!min || value >= Number(min)) && (!max || value <= Number(max));
}
