import type { Conference, DeadlineRow, Edition } from '../types';
import { isPrimaryTrack, isSubmissionEvent, pickNextDeadline } from './deadlinePriority.mjs';
import { eventDay, type ZoneChoice } from './time';
import { editionRows, eventMillis, getEdition, isFuture, latestAcceptance, matches } from './catalog';

export interface ConferenceFilters {
  keyword: string; grade: string; field: string; status: string; from: string; to: string;
  historyOnly: boolean; track: string; scope: string;
}
export const emptyConferenceFilters: ConferenceFilters = {
  keyword: '', grade: '', field: '', status: '', from: '', to: '',
  historyOnly: false, track: '', scope: 'any'
};
export const stateLabels = {
  upcoming:'尚有摘要或全文节点', tbd:'官方待公布', review:'待重新核验', closed:'本轮摘要和全文已截止', untracked:'本站未收录日程'
};
export type State = keyof typeof stateLabels;
const order: Record<State, number> = {upcoming:0, tbd:1, review:2, closed:3, untracked:4};

function stateFor(edition:Edition|undefined, rows:DeadlineRow[], now:number): State {
  if (!edition) return 'untracked';
  if (rows.some(r=>isFuture(r.event,now))) return 'upcoming';
  // A finished meeting needs a new edition check. Stale gaps are not proof of an unpublished date.
  const ended = edition.meetingEnd && Date.parse(edition.meetingEnd+'T23:59:59Z') < now;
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
    const edition = getEdition(conf.id);
    const tracks = edition?.tracks.filter(t=>{
      if (track && isPrimaryTrack(t)!==(track==='primary')) return false;
      if (status==='entry' && t.events.some(e=>e.kind==='abstract' && !isFuture(e,now))) return false;
      return true;
    }) ?? [];
    if (track && !tracks.length) return [];
    const events = editionRows(edition).filter(r=>tracks.includes(r.track));
    const submissions = events.filter(r=>isSubmissionEvent(r.event));
    const state = stateFor(edition ? {...edition,tracks} : undefined,submissions,now);
    if (status && (status==='recorded' ? !edition : status==='entry' ? state!=='upcoming' : status!==state)) return [];
    let row = pickNextDeadline(submissions,now);
    const inRange = (r:DeadlineRow) => {
      const day = eventDay(r.event,zone);
      return (!from || day>=from) && (!to || day<=to);
    };
    if (from || to) {
      if (scope==='next') {
        if (state!=='upcoming' || !row || !inRange(row)) return [];
      } else {
        const eligible = submissions.filter(r=>inRange(r)&&isFuture(r.event,now));
        row = pickNextDeadline(eligible,now);
        if (!row) return [];
      }
    }
    return [{conf,edition,history,state,row,events: from||to ? events.filter(inRange) : events}];
  }).sort((a,b)=>order[a.state]-order[b.state] ||
      (a.state==='upcoming' ? eventMillis(a.row!.event)-eventMillis(b.row!.event) : 0) ||
      a.conf.acronym.localeCompare(b.conf.acronym));
}
