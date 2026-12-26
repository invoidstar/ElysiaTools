import conferenceData from '../../data/conferences.json';
import editionData from '../../data/editions.json';
import journalData from '../../data/journals.json';
import sourceData from '../../data/sources.json';
import acceptanceData from '../../data/acceptance.json';
import coverageData from '../../data/ccf-coverage.json';
import type { Conference, Edition, Journal, SourceRecord, DeadlineRow, DeadlineEvent, AcceptanceRecord, CCFCoverage } from '../types';
import {dateSortMillis,isFutureDeadline,upcomingMainDeadlines} from './deadlinePriority.mjs';

export const conferences = conferenceData as unknown as Conference[];
export const editions = editionData as unknown as Edition[];
export const journals = journalData as unknown as Journal[];
const annualMetricSources: SourceRecord[] = [
 {id:'showjcr-cas2025',title:'中科院 2025 历史分区（固定版本）',
  url:'https://github.com/hitfyd/ShowJCR/tree/4687a8f608f20aaf004299992f5d347dba009361/%E4%B8%AD%E7%A7%91%E9%99%A2%E5%88%86%E5%8C%BA%E8%A1%A8%E5%8F%8AJCR%E5%8E%9F%E5%A7%8B%E6%95%B0%E6%8D%AE%E6%96%87%E4%BB%B6',
  kind:'licensed-snapshot',owner:'中科院分区资料 / ShowJCR 汇编',verifiedAt:'2026-10-12'},
 {id:'showjcr-xinrui2026',title:'新锐 2026 年度分区（固定版本）',
  url:'https://www.xr-scholar.com/Journals/Search',kind:'licensed-snapshot',
  owner:'新锐期刊分区',verifiedAt:'2026-10-12'},
 {id:'showjcr-jcr2025',title:'2025 年 JCR 学科分区及 JIF（2026 年发布）',
  url:'https://clarivate.com/academia-government/scientific-and-academic-research/research-funding-analytics/journal-citation-reports/',
  kind:'licensed-snapshot',owner:'Clarivate JCR / ShowJCR 汇编',verifiedAt:'2026-10-12'}
];
export const sources = [...(sourceData as unknown as SourceRecord[]), ...annualMetricSources];
export const acceptance = acceptanceData as unknown as AcceptanceRecord[];
export const coverage = coverageData as unknown as CCFCoverage;
function indexBy<T>(items: T[], key: (item: T) => string) {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    if (!index.has(id)) index.set(id, []);
    index.get(id)!.push(item);
  }
  return index;
}
const historyByConference = indexBy([...acceptance].sort((a,b) => a.year-b.year), r=>r.conferenceId);
const editionsByConference = indexBy([...editions].sort((a,b) => b.year-a.year), e=>e.conferenceId);
export const getEditions = (id:string) => editionsByConference.get(id) ?? [];
export const getEdition = (id:string):Edition|undefined => getEditions(id)[0];
export const getAcceptance = (id:string) => historyByConference.get(id) ?? [];
export const latestAcceptance = (id:string) => getAcceptance(id).at(-1);
export const lastReviewed = editions.map(e=>e.verifiedAt).sort().at(-1);
export const journalMetric = (journal: Journal, system: string) => journal.indicators.filter(x => x.system === system).sort((a,b) => b.year - a.year)[0];
export const ccfEntries = (venue: Conference | Journal) => venue.ccfEntries?.length ? venue.ccfEntries : venue.ccf ? [{ field: venue.field,fieldZh:venue.fieldZh,grade:venue.ccf,year:venue.ccfYear || coverage.edition, seq:0 }] : [];
export const directoryGrades = (type: 'conference' | 'journal', field?: string) => {
 const venues = type === 'conference' ? conferences : journals;
 return venues.flatMap(v=>ccfEntries(v).filter(x=>!field || x.field===field)).reduce((result,entry)=>{result[entry.grade]++;return result;},{A:0,B:0,C:0});
};

const sourceById = new Map(sources.map(s => [s.id, s]));
export const getSource = (id: string) => sourceById.get(id);
export const getConference = (id: string) => conferences.find(c => c.id === id);
export const getJournal = (id: string) => journals.find(j => j.id === id);
export const matches = (venue: Conference | Journal, term: string) => {
  const query = term.trim().toLocaleLowerCase();
  if (!query) return true;
  return [venue.acronym, venue.name, venue.field, venue.fieldZh, ...(venue.aliases || []), ...('additionalFields' in venue ? (venue.additionalFields || []) : []), ...('issn' in venue ? [venue.issn, venue.eissn, venue.issnL, ...(venue.extraIssns || [])] : [])]
    .filter(Boolean).join(' ').toLocaleLowerCase().includes(query);
};

export function allDeadlineRows(): DeadlineRow[] {
  return editions.flatMap(edition => {
    const conference = getConference(edition.conferenceId);
    if (!conference) return [];
    return edition.tracks.flatMap(track =>
      track.events.map(event => ({ conference, edition, track, event }))
    );
  });
}

export const deadlineRows = allDeadlineRows();
const byEdition = indexBy(deadlineRows, r=>r.edition.id);
export const editionRows = (edition?:Edition) => edition ? byEdition.get(edition.id) ?? [] : [];
export const eventMillis = (event: DeadlineEvent): number => dateSortMillis(event);
export const isFuture = (event: DeadlineEvent, now=Date.now()): boolean => isFutureDeadline(event,now);
export function upcomingRows(now=Date.now(),limit=20): DeadlineRow[] {
  return upcomingMainDeadlines(deadlineRows,now,limit);
}
export function sourceForRow(row: DeadlineRow): SourceRecord | undefined {
  return getSource(row.event.sourceId || row.track.sourceId || row.edition.sourceId);
}
