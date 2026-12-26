import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, FileDown, List, Search, SlidersHorizontal, BookmarkPlus, ExternalLink } from 'lucide-react';
import { FavoriteButton, GradeTag, EmptyState } from '../components/Common';
import { DirectoryViz, acceptanceSourceLabel } from '../components/ResearchCharts';
import { conferences, coverage, editions, eventMillis, isFuture, getSource, lastReviewed } from '../lib/catalog';
import { countdown, displayEvent, kindLabel, dayInZone, eventDay, monthKey, type ZoneChoice } from '../lib/time';
import type { AcademicState, DeadlineRow } from '../types';
import {isPrimaryTrack} from '../lib/deadlinePriority.mjs';
import { loadConferenceWebsites, type ConferenceWebsiteRecord } from '../lib/conferenceSites';

import { reviewLabels, type ReviewKey } from '../lib/annualReview.mjs';
import { calendarICS } from '../lib/ics';
import { downloadContent } from '../lib/storage';
import './annualReview.css';
import { annualCounts, reviewYear, submissionExport, upcomingWindow, conferenceResults, stateLabels, emptyConferenceFilters, type ConferenceFilters } from '../lib/conferenceView';
interface Props {
  filters: ConferenceFilters;
  onFilters: (filters: ConferenceFilters) => void;
  academic: AcademicState;
  toggleFavorite: (id: string) => void;
  openConference: (id: string) => void;
  zone: ZoneChoice;
  now: number;
  saveFilter: () => void;
}

export function ConferencePage({ filters, onFilters, academic, toggleFavorite, openConference, zone, now, saveFilter }: Props) {
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const todayKey = dayInZone(now,zone);
  const toMonth = (day:string) => new Date(Number(day.slice(0,4)),Number(day.slice(5,7))-1,1);
  const [month, setMonth] = useState(() => toMonth(filters.from || filters.to || todayKey));
  const [expandedDay, setExpandedDay] = useState('');
  useEffect(()=>{if(filters.from || filters.to)setMonth(toMonth(filters.from||filters.to));},[filters.from,filters.to]);
  const [limit, setLimit] = useState(18);

  const [conferenceLinks,setConferenceLinks]=useState<Map<string,ConferenceWebsiteRecord>>(new Map());
  useEffect(()=>{
    let live=true;
    loadConferenceWebsites().then(records=>{if(live)setConferenceLinks(records);})
      .catch(()=>{});
    return ()=>{live=false;};
  },[]);
  const fields = useMemo(() => [...new Set(conferences.map(c => c.field))].sort(), []);
  const change = (key: keyof ConferenceFilters, value: string) => { onFilters({ ...filters, [key]: value, review:key==='grade'?'':filters.review }); setLimit(18); };
  const filtered = useMemo(() => conferenceResults(conferences, filters, zone, now), [filters,zone,now]);
  const exportRows=useMemo(()=>submissionExport(filtered,now),[filtered,now]);
  const selectReview=(key: ReviewKey)=>{
    const reset=filters.review===key;
    onFilters(reset ? emptyConferenceFilters : {...emptyConferenceFilters,review:key,grade:'A'});
    setLimit(18);
    setView('list');
    setMonth(toMonth(todayKey));
  };
  const invalidRange = Boolean(filters.from && filters.to && filters.from>filters.to);
  const year = month.getFullYear(), monthNumber = month.getMonth();
  const firstOffset = (new Date(year, monthNumber, 1).getDay() + 6) % 7;
  const countDays = new Date(year, monthNumber + 1, 0).getDate();
  const byDay = useMemo(()=>{
    const days = new Map<number,DeadlineRow[]>();
    if(view==='calendar'){
      const rows = filtered.flatMap(item=>item.events).sort((a,b)=>eventMillis(a.event)-eventMillis(b.event));
      for(const row of rows) {
        const day = eventDay(row.event,zone);
        if(day.slice(0,7)!==monthKey(month)) continue;
        const n=Number(day.slice(8));
        days.set(n,[...(days.get(n)||[]),row]);
      }
    }
    return days;
  },[filtered,month,zone,view]);
  const [showMoreFilters,setShowMoreFilters]=useState(false);
  return <section className="page-enter content-page conference-page">
    <div className="page-intro">
      <div className="eyebrow"><CalendarDays size={15} /> CONFERENCE EXPLORER <span className="eyebrow-line" /></div>
      <h1>学术会议<span className="accent-dot">.</span></h1>
      <p>查询当届日程、投稿轨道和历年录用统计。</p>
      <div className="intro-stats"><span><b>{coverage.conferenceRows}</b> 场 CCF 评级会议</span><span><b>{coverage.fields}</b> 个研究领域</span><span><b>{new Set(editions.map(e=>e.conferenceId)).size}</b> 个会议已收录年度资料</span><span>最近更新 {lastReviewed}</span></div>
    </div>

    <section className="annual-review" aria-label="年度核验">
      <div className="review-title">
        <strong>CCF A · {reviewYear} 届</strong>
        <a href="./data/ccf-a-review.csv" download><FileDown size={14}/> 核验清单 CSV</a>
      </div>
      <div className="review-choices">{(Object.keys(reviewLabels) as ReviewKey[]).map(key=>
        <button key={key} aria-pressed={filters.review===key} onClick={()=>selectReview(key)}>
          <b>{annualCounts[key]}</b>{reviewLabels[key]}
        </button>)}</div>
      <div className="review-note">含已截止的摘要或全文。点选一组查看，再点一次恢复全部。</div>
    </section>
    <details className="catalog-breakdown"><summary>CCF 等级与研究领域分布</summary>
      <DirectoryViz type="conference" activeField={filters.field} onField={field=>change('field',field)}/>
    </details>
    <div className="explorer-layout">
      <aside className="filter-panel">
        <div className="panel-title"><SlidersHorizontal size={17} /><strong>筛选条件</strong><button onClick={() => {onFilters(emptyConferenceFilters);setLimit(18);setMonth(toMonth(todayKey));}} className="text-button">重置</button></div>
        <label className="filter-label" htmlFor="conf-query">检索会议</label>
        <div className="field-with-icon"><Search size={17} /><input id="conf-query" value={filters.keyword} onChange={e => change('keyword', e.target.value)} placeholder="会议名称 / 简称 / 领域" /></div>
        <label className="filter-label">CCF 推荐等级</label>
        <div className="chip-choice">{['', 'A', 'B', 'C'].map(g => <button key={g || 'all'} className={'chip ' + (filters.grade === g ? 'active' : '')} onClick={() => change('grade', g)}>{g ? 'CCF ' + g : '全部'}</button>)}</div>
        <button className="mobile-filters" aria-expanded={showMoreFilters} onClick={()=>setShowMoreFilters(v=>!v)}>
          {showMoreFilters?'收起更多筛选':'更多筛选 · 轨道、状态与日期'}
        </button>
        <label className="filter-label" htmlFor="conf-field">研究领域</label>
        <select id="conf-field" className="select-input" value={filters.field} onChange={e => change('field', e.target.value)}><option value="">全部领域</option>{fields.map(f => <option key={f} value={f}>{f}</option>)}</select>
        <label className="filter-label" htmlFor="conf-state">截稿状态</label>
        <select id="conf-state" className="select-input" value={filters.status} onChange={e => change('status', e.target.value)}>
          <option value="">全部状态</option><option value="entry">初投窗口 · 排除已过摘要的轮次</option><option value="recorded">已收录年度资料</option>
          {Object.entries(stateLabels).map(([value,name])=><option key={value} value={value}>{name}</option>)}
        </select>
        <label className="filter-label" htmlFor="conf-track">投稿轨道</label>
        <select id="conf-track" className="select-input" value={filters.track} onChange={e=>change('track',e.target.value)}>
          <option value="">全部轨道</option><option value="primary">主会论文</option><option value="special">专项征稿</option>
        </select>
        <label className="filter-label" htmlFor="conf-history">录用率信息</label>
        <label className="history-check"><input type="checkbox" checked={filters.historyOnly} onChange={e=>{onFilters({...filters,historyOnly:e.target.checked});setLimit(18);}} id="conf-history"/> 仅显示有来源的历年录用统计</label>
        <label className="filter-label" htmlFor="date-scope">未来截稿范围 · 所选时区</label>
        <select id="date-scope" className="select-input" value={filters.scope} onChange={e=>change('scope',e.target.value)}>
          <option value="any">区间内任一摘要或全文</option><option value="next">仅最近摘要或全文</option>
        </select>
        <div className="date-pair"><input type="date" aria-label="开始日期" value={filters.from} onChange={e => change('from', e.target.value)} /><span>至</span><input type="date" aria-label="结束日期" value={filters.to} onChange={e => change('to', e.target.value)} /></div>
        {invalidRange && <p className="range-error" role="alert">结束日期不能早于开始日期</p>}
        <button className="save-filter" disabled={invalidRange} onClick={saveFilter}><BookmarkPlus size={16} /> 保存当前筛选</button>
        <div className="filter-footnote"><span className="tiny-dot" /> 初投窗口会排除摘要或注册已过的轮次，具体投稿资格以官网为准。ARR 承诺、修订与补充材料请查看日历或详情。</div>
      </aside>

      <div className="results-panel">
        <div className="submission-tools">
          <span>初投窗口</span>
          {[30,90].map(days=><button key={days} aria-pressed={filters.from===todayKey && filters.track==='primary' && filters.status==='entry' && filters.to===upcomingWindow(todayKey,days).to}
            onClick={()=>{
              onFilters({...filters,...upcomingWindow(todayKey,days)});
              setLimit(18); setView('list');
            }}>未来 {days} 天主会</button>)}
          {(filters.from||filters.to||filters.status==='entry') && <button onClick={()=>onFilters({...filters,from:'',to:'',track:'',status:''})}>清除窗口</button>}
          <button className="export-submissions" disabled={!exportRows.length}
            title="导出筛选内所有未过期的摘要、注册与全文节点，包含尚未加载的结果"
            onClick={()=>downloadContent('elysiatools-submissions.ics',calendarICS(exportRows,false,academic.reminderDays),'text/calendar;charset=utf-8')}>
            <FileDown size={14}/> 导出截稿 ICS · {exportRows.length}
          </button>
        </div>
        <div className="results-toolbar">
          <div><strong>{filtered.length}</strong><span> 条检索结果</span><small> · {filtered.filter(item=>item.state==='upcoming').length} 个尚有投稿节点</small></div>
          <div className="view-switch" role="group" aria-label="切换会议视图"><button className={view === 'list' ? 'selected' : ''} onClick={() => setView('list')}><List size={16} /> 列表</button><button className={view === 'calendar' ? 'selected' : ''} onClick={() => setView('calendar')}><CalendarDays size={16} /> 日历</button></div>
        </div>

        {view === 'list' ? <div className="venue-list">
          {filtered.slice(0, limit).map(({conf,state,row,edition,history,gap,note,nextEntry}) => {
            const links=conferenceLinks.get(conf.id);
            const detail=conf.id+(edition?'/'+edition.year:'');
            const current=gap ? undefined : edition?.website ? {year:edition.year,url:edition.website,source:'curated-edition'}
              : links?.years?.[0];
            return <article key={conf.id} className="venue-row">
              <button className="venue-main" onClick={() => openConference(detail)}>
                <span className="venue-monogram">{conf.acronym.slice(0, 2).toUpperCase()}</span>
                <span className="venue-identity"><span className="venue-title">{conf.acronym} <GradeTag grade={conf.ccf} year={conf.ccfYear} /></span><span className="venue-subtitle">{conf.name}</span><span className="venue-field">{conf.fieldZh} {history && <span className="acceptance-tiny">· {history.year} {history.scopeLabel||'录用率'} {history.rate}% · {acceptanceSourceLabel(getSource(history.sourceId)?.kind)}</span>}</span></span>
              </button>
              <div className="deadline-wrapper"><button className="deadline-cell" onClick={() => openConference(detail+(row && state==='upcoming'?'/'+row.track.id:''))}>
                {state === 'upcoming' && row ? <>
                  <span className="deadline-main">{displayEvent(row.event, zone)}</span>
                  <span className="deadline-sub">{row.edition.year} · {isPrimaryTrack(row.track)?'主会':'专项 Track'} · {row.track.name} · {kindLabel[row.event.kind]}</span>
                  {row.event.kind==='paper' && row.track.events.some(e=>e.kind==='abstract' && !isFuture(e,now)) &&
                    <span className="deadline-sub">{row.track.registrationRequired?'仅限已登记作者':'摘要或注册已截止，请核实投稿资格'}</span>}
                  <span className="countdown-small"><Clock3 size={13} /> {row.event.precision==='minute'?countdown(row.event,now):'具体时刻待公布'}</span>
                </> : <><span className={state==='closed'?'state-closed':'state-tbd'}>{gap?reviewYear+' 届待核实':stateLabels[state]}</span>
                  <span className="deadline-sub">{edition ? edition.year+' 届 · 核验 '+edition.verifiedAt : gap ? '跟踪至 '+gap.verifiedAt : '查看官网与历年记录'}</span></>}
                {note && <span className="review-reason">{note}</span>}
              </button>
              {nextEntry && <button className="conference-year-link" onClick={()=>openConference(detail+'/'+nextEntry.track.id)}>
                下轮{kindLabel[nextEntry.event.kind]} · {displayEvent(nextEntry.event,zone)}
              </button>}
              {gap && <a className="conference-year-link" href={getSource(gap.sourceId)?.url} target="_blank" rel="noopener noreferrer">官方系列页 <ExternalLink size={12}/></a>}
              {current && <a className="conference-year-link"
                href={current.url} target="_blank" rel="noopener noreferrer">
                {current.year} 届资料 {current.source==='ccfddl'?'· 社区收录':''} <ExternalLink size={12}/>
              </a>}
              {!gap && !current && (links?.website||conf.website)&&<a className="conference-year-link"
                href={links?.website||conf.website||undefined} target="_blank" rel="noopener noreferrer">
                会议主页 <ExternalLink size={12}/>
              </a>}</div>
              <FavoriteButton active={academic.conferences.includes(conf.id)} onClick={() => toggleFavorite(conf.id)} label={conf.acronym} />
            </article>;
          })}
          {!filtered.length && <EmptyState title="没有匹配的会议" description="试试放宽筛选条件，或查看尚未公布日期的会议。" />}
          {filtered.length > limit && <button className="load-more" onClick={() => setLimit(limit + 18)}>加载更多 · 剩余 {filtered.length - limit} 条</button>}
        </div> : <div className="calendar-shell">
          <div className="calendar-toolbar"><div><strong>{year} 年 {monthNumber + 1} 月</strong><small>按当前所选时区排列</small></div><div className="month-controls"><button aria-label="上个月" onClick={() => setMonth(new Date(year, monthNumber - 1, 1))}><ChevronLeft size={18} /></button><button onClick={() => setMonth(toMonth(todayKey))}>本月</button><button aria-label="下个月" onClick={() => setMonth(new Date(year, monthNumber + 1, 1))}><ChevronRight size={18} /></button></div></div>
          <div className="calendar-grid">{['一','二','三','四','五','六','日'].map(day => <div key={day} className="calendar-weekday">周{day}</div>)}
            {Array.from({length: firstOffset}, (_, i) => <div className="calendar-day blank" key={'b' + i} />)}
            {Array.from({length: countDays}, (_, i) => { const day = i + 1; const key = monthKey(month) + '-' + String(day).padStart(2, '0'); const items = byDay.get(day) || []; return <div className={'calendar-day ' + (key === todayKey ? 'is-today' : '')} key={day}><span className="day-number">{day}</span>{items.slice(0, expandedDay===key?items.length:3).map(row => <button key={row.edition.id + row.track.id + row.event.id} title={row.edition.year+' · '+row.track.name + ' · ' + row.event.title} className={'calendar-event event-' + row.event.kind} onClick={() => openConference(row.conference.id+'/'+row.edition.year+'/'+row.track.id)}><span>{row.conference.acronym}</span><small>{row.edition.year} · {kindLabel[row.event.kind]}</small></button>)}{items.length > 3 && <button className="calendar-more" aria-expanded={expandedDay===key} onClick={()=>setExpandedDay(expandedDay===key?'':key)}>{expandedDay===key?'收起':'+'+(items.length-3)+' 个节点'}</button>}</div>; })}
          </div>
          <div className="calendar-caption"><span className="tiny-dot" /> 仅显示已记录的官方时间。仅公布日期的事件不进行跨时区推算。</div>
        </div>}
      </div>
    </div>
    <div className="data-note"><FileDown size={16} /> 覆盖 CCF 2026 全部会议推荐记录。历年录用率分别标注官方、出版社、研究机构与社区来源；主会和独立 Track 不混淆，“本站未收录”表示暂缺年度资料。“待重新核验”表示所收录的会议已结束，或待公布的节点超过 30 天未核验。请以当届官网为准。</div>
  </section>;
}
