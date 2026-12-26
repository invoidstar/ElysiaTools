import type { Conference, DeadlineRow, Edition } from '../types';
import { nextEntryAfterRegistration, isPrimaryTrack, isSubmissionEvent, pickNextDeadline } from './deadlinePriority.mjs';
import { eventDay, type ZoneChoice } from './time';
import { editionRows, eventMillis, getEditions, conferences, isFuture, latestAcceptance, matches } from './catalog';

import review from '../../data/edition-reviews.json';
import { reviewStatus, reviewTotals } from './annualReview.mjs';

export const reviewYear=review.year;
export const reviewGap=(id:string)=>review.gaps.find(g=>g.conferenceId===id);
const reviewed=new Map(conferences.filter(c=>c.ccf==='A').map(c=>{
  const edition=getEditions(c.id).find(e=>e.year===reviewYear);
  return [c.id,{edition,status:reviewStatus(edition)}];
}));
export const annualCounts=reviewTotals([...reviewed.values()]);

export interface ConferenceFilters {
  keyword: string; grade: string; field: string; status: string; from: string; to: string;
  review: string; historyOnly: boolean; track: string; scope: string;
}
export const emptyConferenceFilters: ConferenceFilters = {
  keyword: '', grade: '', field: '', status: '', from: '', to: '',
  review: '', historyOnly: false, track: '', scope: 'any'
};
export const stateLabels = {
  upcoming:'尚有摘要或全文节点', rolling:'滚动投稿 · 无固定截稿', tbd:'日程待核实', review:'待重新核验', closed:'本轮摘要和全文已截止', untracked:'本站未收录日程'
};
export type State = keyof typeof stateLabels;
const order: Record<State, number> = {upcoming:0, rolling:1, tbd:2, review:3, closed:4, untracked:5};

function stateFor(edition:Edition|undefined, rows:DeadlineRow[], now:number): State {
  if (!edition) return 'untracked';
  if (rows.some(r=>isFuture(r.event,now))) return 'upcoming';
  // A finished meeting needs a new edition check. Stale gaps are not proof of an unpublished date.
  const ended = edition.meetingEnd && Date.parse(edition.meetingEnd+'T23:59:59Z') < now;
  if (!ended && edition.tracks.some(t=>t.mode==='rolling')) return 'rolling';
  const pending = edition.tracks.some(t=>t.events.length===0 && t.pending.length);
  if (ended || (!rows.length && !pending) || ((!rows.length || pending) && now-Date.parse(edition.verifiedAt)>30*86400000)) return 'review';
  return !rows.length || pending ? 'tbd' : 'closed';
}

export function conferenceResults(items: Conference[], filters: ConferenceFilters, zone:ZoneChoice, now:number) {
  const {from,to,track,scope,status} = filters;
  return items.flatMap(conf=>{
    const history = latestAcceptance(conf.id);
    if ((filters.historyOnly && !history) || !matches(conf,filters.keyword) ||
        (filters.grade && conf.ccf!==filters.grade) || (filters.field && conf.field!==filters.field)) return [];
    const audit=reviewed.get(conf.id);
    if (filters.review && (!audit || (filters.review!=='all' && audit.status!==filters.review))) return [];
    // The review panel is locked to one season. In regular search a later
    // edition can start accepting papers before the current one has finished.
    const editions=filters.review ? (audit?.edition?[audit.edition]:[]) : getEditions(conf.id);
    const tracks = editions.flatMap(e=>e.tracks).filter(t=>{
      if (track && isPrimaryTrack(t)!==(track==='primary')) return false;
      if (status==='entry' && t.events.some(e=>e.kind==='abstract' && !isFuture(e,now))) return false;
      return true;
    });
    if (track && !tracks.length) return [];
    const events = editions.flatMap(editionRows).filter(r=>tracks.includes(r.track));
    const submissions = events.filter(r=>isSubmissionEvent(r.event));
    let row = pickNextDeadline(submissions.filter(r=>isFuture(r.event,now)),now);
    const inRange = (r:DeadlineRow) => {
      const day = eventDay(r.event,zone);
      return (!from || day>=from) && (!to || day<=to);
    };
    if (from || to) {
      if (scope==='next') {
        if (!row || !inRange(row)) return [];
      } else {
        const eligible = submissions.filter(r=>inRange(r)&&isFuture(r.event,now));
        row = pickNextDeadline(eligible,now);
        if (!row) return [];
      }
    }
    const edition=row?.edition ?? editions.find(e=>e.tracks.some(t=>tracks.includes(t))) ?? editions[0];
    const focused=submissions.filter(r=>r.edition===edition);
    const state=stateFor(edition ? {...edition,tracks:edition.tracks.filter(t=>tracks.includes(t))} : undefined,focused,now);
    if (status && (status==='recorded' ? !edition : status==='entry' ? state!=='upcoming' : status!==state)) return [];
    row ??=pickNextDeadline(focused,now);
    const gap=!edition ? reviewGap(conf.id) : undefined;
    const main=edition?.tracks.filter(isPrimaryTrack)??[];
    const pendingMain=main.find(t=>!t.events.length && t.mode!=='rolling');
    const note=gap?.reason || pendingMain?.pending[0] ||
      (row && !isPrimaryTrack(row.track) && main.length && main.some(t=>t.events.some(isSubmissionEvent))
        && !main.some(t=>t.events.some(e=>isSubmissionEvent(e) && isFuture(e,now))) ? '已收录的主会投稿节点均已过期' : '');
    const nextEntry=state==='upcoming' && row && isPrimaryTrack(row.track) && !from && !to
      ? nextEntryAfterRegistration(submissions,row,now) : undefined;
    return [{conf,edition,history,state,row,note,gap,nextEntry,events: from||to ? events.filter(inRange) : events}];
  }).sort((a,b)=>order[a.state]-order[b.state] ||
      (a.state==='upcoming' ? eventMillis(a.row!.event)-eventMillis(b.row!.event) : 0) ||
      a.conf.acronym.localeCompare(b.conf.acronym));
}

// Calendar helpers use civil days in the selected display zone, including across DST changes.
export function upcomingWindow(today:string, days:number) {
  const end=new Date(today+'T00:00:00Z');
  end.setUTCDate(end.getUTCDate()+days-1);
  return {from:today,to:end.toISOString().slice(0,10),track:'primary',status:'entry',scope:'any'};
}
export function submissionExport(results: ReturnType<typeof conferenceResults>, now:number) {
  return results.flatMap(r=>r.events).filter(r=>isSubmissionEvent(r.event) && isFuture(r.event,now));
}
