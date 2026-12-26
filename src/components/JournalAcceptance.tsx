import { ExternalLink } from 'lucide-react';
import records from '../../data/journal-acceptance.json';
import type { Journal } from '../types';

type Rate = (typeof records)[number];
const byJournal = new Map<string, Rate[]>();
for (const row of records) {
  const history = byJournal.get(row.journalId) ?? [];
  history.push(row);
  byJournal.set(row.journalId, history);
}
for (const history of byJournal.values()) history.sort((a,b) => (b.year ?? 0) - (a.year ?? 0));

export const disclosureLabels = {annual:'年度统计', snapshot:'官网指标 · 年份未注明', typical:'编辑部约数'};
export const rateCount = byJournal.size;
export const latestJournalRate = (id: string) => byJournal.get(id)?.[0];
export const rateLabel = (r: Rate) => r.year == null
  ? (r.disclosure==='snapshot' ? r.rate + '% · 年份未注明' : '约 ' + r.rate + '% · 典型值')
  : r.year + ' 年 · ' + r.rate + '%';

export function JournalAcceptance({journal, compact=false}: {journal: Journal; compact?: boolean}) {
  const history = byJournal.get(journal.id);
  const content = history
    ? <div className="comparison-metric">{(compact ? history.slice(0,1) : history).map(r=>
        <div key={r.year ?? r.disclosure}>
          <strong className="metric-known">{rateLabel(r)}</strong>
          <p className="small-note">{r.scope}</p>
          <a className="micro-link" href={r.url} target="_blank" rel="noopener noreferrer">
            {r.source} · {r.verifiedAt} 核验 <ExternalLink size={12}/>
          </a>
        </div>)}</div>
    : <span className="small-note">暂无可核验的官方录用率</span>;
  if (compact) return content;
  return <section className="drawer-section">
    <h3>期刊录用率 <span>ACCEPTANCE RATE</span></h3>
    {content}
    <p className="small-note">录用率按出版方口径独立更新。缺失时不从发文量、分区或影响因子推算。</p>
  </section>;
}
