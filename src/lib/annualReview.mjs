import {isPrimaryTrack, isSubmissionEvent} from './deadlinePriority.mjs';

export const reviewLabels = {
  all:'全部', dated:'有主会截稿', rolling:'滚动投稿', pending:'待核实截稿', tracking:'待核实届次'
};

// Historical evidence is independent of whether an author can still enter a round.
export function reviewStatus(edition) {
  if (!edition) return 'tracking';
  const main=edition.tracks.filter(isPrimaryTrack);
  if (main.some(t=>t.events.some(isSubmissionEvent))) return 'dated';
  if (main.some(t=>t.mode==='rolling')) return 'rolling';
  return 'pending';
}
export function reviewTotals(rows) {
  const counts={all:0,dated:0,rolling:0,pending:0,tracking:0};
  for (const {status} of rows) {
    counts.all++;
    counts[status]++;
  }
  return counts;
}
