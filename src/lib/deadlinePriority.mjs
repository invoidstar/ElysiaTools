/** Source-backed deadlines: distinguish main submissions from separate calls. */
const submissionKinds=new Set(['abstract','paper']);
export const isSubmissionEvent=event=>submissionKinds.has(event.kind);
export const isPrimaryTrack=track=>{
  if(track.role)return track.role==='primary';
  // Fallback only for callers supplying an older, unclassified track.
  const id=String(track.id||'').toLowerCase();
  const name=String(track.name||'').toLowerCase();
  if(/workshop|tutorial|industry|applied|\barts?\b|demo|competition|community/.test(id+' '+name))
    return false;
  if(/^(main|papers|technical|research(?:-|$)|cycle[-_]\d)/.test(id))
    return true;
  return /main conference|main technical|main track|technical papers|research track|full papers|contributed papers/.test(name);
};
export const dateSortMillis=event=>event.utc
  ? Date.parse(event.utc) : Date.parse(event.original+'T12:00:00Z');
// A date is a calendar day in the announced zone, never an invented deadline instant.
// A missing zone keeps the day visible until that date has passed everywhere.
const dayFormatters=new Map();
function sourceDay(timezone, now){
  const zone=timezone||'Etc/GMT+12';
  let format=dayFormatters.get(zone);
  if(!format){
    format=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
    dayFormatters.set(zone,format);
  }
  const parts=format.formatToParts(now);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');
}
export const isFutureDeadline=(event,now=Date.now())=> event.precision==='date'
  ? event.original>=sourceDay(event.timezone,now)
  : Number.isFinite(dateSortMillis(event))&&dateSortMillis(event)>=now;
export const hasUpcomingDeadline=(rows,now=Date.now())=>
  rows.some(row=>isSubmissionEvent(row.event)&&isFutureDeadline(row.event,now));
const byDate=(a,b)=>dateSortMillis(a.event)-dateSortMillis(b.event);
export function pickNextDeadline(rows,now=Date.now()){
  const eligible=rows.filter(row=>isSubmissionEvent(row.event));
  const future=eligible.filter(row=>isFutureDeadline(row.event,now));
  if(future.length){
    const main=future.filter(row=>isPrimaryTrack(row.track));
    return [...(main.length?main:future)].sort(byDate)[0];
  }
  const historicalMain=eligible.filter(row=>isPrimaryTrack(row.track));
  return [...(historicalMain.length?historicalMain:eligible)]
    .sort((a,b)=>dateSortMillis(b.event)-dateSortMillis(a.event))[0];
}
export function upcomingMainDeadlines(rows,now=Date.now(),limit=20){
  const filtered=rows.filter(row=>isSubmissionEvent(row.event)&&isFutureDeadline(row.event,now));
  const main=filtered.filter(row=>isPrimaryTrack(row.track));
  // Showcase focuses on main conference when available, never calls a workshop
  // an ordinary main-conference paper deadline.
  return [...(main.length?main:filtered)].sort(byDate).slice(0,limit);
}

// When a later round remains open, keep it visible to authors who missed registration.
export function nextEntryAfterRegistration(rows,current,now=Date.now()){
  if(current.event.kind!=='paper' || !current.track.events.some(e=>e.kind==='abstract' && !isFutureDeadline(e,now)))return;
  return pickNextDeadline(rows.filter(r=>r.edition.id===current.edition.id &&
    isPrimaryTrack(r.track) && r.track!==current.track && isFutureDeadline(r.event,now) &&
    !r.track.events.some(e=>e.kind==='abstract' && !isFutureDeadline(e,now))),now);
}
