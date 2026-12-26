import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, CalendarClock, CalendarDays, CheckCircle2, ChevronRight, Compass, LibraryBig, Search, ShieldCheck, Sparkles, Star, BookOpenText, Link2 } from 'lucide-react';
import { nextEntryAfterRegistration } from '../lib/deadlinePriority.mjs';
import { editionRows, conferences, matches, upcomingRows, coverage, lastReviewed, editions, isFuture } from '../lib/catalog';
import { countdown, displayEvent, type ZoneChoice } from '../lib/time';
import type { AcademicState, Journal } from '../types';
import { version } from '../../package.json';

interface Props {
  journalCatalogue: Journal[];
  catalogueReady: boolean;
  catalogueError: boolean;
  retry: ()=>void;
  academic: AcademicState;
  zone: ZoneChoice;
  now: number;
  onNavigate: (page: string) => void;
  onConferenceSearch: (value: string, field?: string) => void;
  onJournalSearch: (value: string) => void;
  onJournalQuery: () => void;
}

export function HomePage({ academic, zone, now, onNavigate, onConferenceSearch, onJournalSearch, onJournalQuery, journalCatalogue, catalogueReady, catalogueError, retry }: Props) {
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'all' | 'conference' | 'journal'>('all');
  const term=useDeferredValue(query.trim());
  const needJournals = query.trim().length>=2 && searchMode!=='conference';
  useEffect(()=>{
    if(!needJournals || catalogueReady || catalogueError)return;
    const delay=window.setTimeout(onJournalQuery, 220);
    return ()=>window.clearTimeout(delay);
  },[query,needJournals,catalogueReady,catalogueError,onJournalQuery]);
  const confMatches=useMemo(()=>term && searchMode!=='journal' ?
    conferences.filter(c=>matches(c,term)).slice(0,4) : [],[term,searchMode]);
  const journalMatches=useMemo(()=>{
    const list:Journal[]=[];
    if(term && searchMode!=='conference') for(const j of journalCatalogue){
      if(matches(j,term))list.push(j);
      if(list.length===4)break;
    }
    return list;
  },[term,searchMode,journalCatalogue]);
  const featured = useMemo(() => {
    const seen = new Set<string>();
    return upcomingRows(now, 60).filter(r => {
      if (seen.has(r.conference.id)) return false;
      seen.add(r.conference.id); return true;
    }).slice(0, 4);
  }, [now]);
  const eligibility=(row:(typeof featured)[number])=>{
    const next=nextEntryAfterRegistration(editionRows(row.edition),row,now);
    const notice=row.track.registrationRequired?'仅限已登记者':'摘要已截止，请核实资格';
    return next ? notice+' · 下轮 '+displayEvent(next.event,zone) : notice;
  };
  const submitSearch = () => {
    if (!query.trim()) return onNavigate(searchMode==='journal'?'journal':'conference');
    if (searchMode === 'journal' || (searchMode === 'all' && !conferences.some(c=>matches(c,query)))) onJournalSearch(query);
    else onConferenceSearch(query);
  };
  return <div className="page-enter home-page">
    <section className="home-hero">
      <div className="hero-text">
        <div className="hero-badge"><Sparkles size={15} /> ACADEMIC RESEARCH TOOLKIT <span>V{version}</span></div>
        <h1>查会议，选期刊<span className="accent-dot">.</span></h1>
        <p>追踪投稿时间，比较期刊指标，整理你的科研日程。</p>
        <div className="hero-search-box">
          <div className="search-mode">{[{id:'all',label:'全部'},{id:'conference',label:'会议'},{id:'journal',label:'期刊'}].map(mode=><button key={mode.id} className={searchMode===mode.id?'active':''} onClick={()=>setSearchMode(mode.id as 'all'|'conference'|'journal')}>{mode.label}</button>)}</div>
          <div className="hero-search-row"><Search size={21}/><input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter') submitSearch();}} placeholder="搜索会议、期刊、研究方向..." aria-label="统一搜索" /><button onClick={submitSearch} aria-label="开始搜索"><ArrowRight size={20}/></button></div>
          {query.trim() && <div className="quick-results">
            {searchMode !== 'journal' && confMatches.map(c=><button key={c.id} onClick={()=>onNavigate('conference/'+c.id)}><CalendarDays size={15}/><strong>{c.acronym}</strong><span>{c.name}</span><ChevronRight size={15}/></button>)}
            {searchMode !== 'conference' && journalMatches.map(j=><button key={j.id} onClick={()=>onNavigate('journal/'+j.id)}><LibraryBig size={15}/><strong>{j.acronym}</strong><span>{j.name}</span><ChevronRight size={15}/></button>)}
            {needJournals && !catalogueReady ? (catalogueError ?
              <button onClick={retry}>期刊目录加载失败，点击重试</button> :
              <span className="quick-empty">正在加载完整期刊目录…</span>)
              : !confMatches.length && !journalMatches.length && <span className="quick-empty">没有找到匹配条目，试试其他关键词。</span>}
          </div>}
        </div>
        <div className="popular-search"><span>试试搜索</span>{['ICML','ICCV','RA-L','TPAMI'].map(q=><button key={q} onClick={()=>setQuery(q)}>{q}<ArrowUpRight size={12}/></button>)}</div>
      </div>
      <div className="hero-visual" aria-hidden="true">
        <div className="visual-topline"><span><span className="live-dot"/> ACADEMIC NAVIGATOR</span><span>CCF {coverage.edition}</span></div>
        <div className="orbit-system"><div className="orbit-ring ring-outer"/><div className="orbit-ring ring-inner"/><div className="orbit-center"><span className="orbit-center-e">E</span><small>TOOLS</small></div><span className="orbit-node node-top"><CalendarDays size={19}/></span><span className="orbit-node node-right"><LibraryBig size={19}/></span><span className="orbit-node node-bottom"><Star size={19}/></span><span className="orbit-node node-left"><Compass size={19}/></span><span className="orbit-spark spark-one"/><span className="orbit-spark spark-two"/></div>
        <div className="visual-bottomline"><span>DISCOVER <i/> COMPARE <i/> ORGANIZE</span><span className="visual-verified"><CheckCircle2 size={13}/> SOURCE AWARE</span></div>
      </div>
    </section>
    <section className="home-section deadline-section">
      <div className="section-heading"><div><span className="section-overline">UPCOMING DEADLINES</span><h2>即将到来的截稿</h2><p>主会优先，每场展示最近的摘要、注册或全文节点。</p></div><button className="inline-link" onClick={()=>onNavigate('conference')}>查看全部会议 <ArrowRight size={17}/></button></div>
      {featured.length ? <div className="deadline-feature-grid">{featured.map((r,index)=><button className="deadline-feature" key={r.edition.id+r.track.id+r.event.id} onClick={()=>onNavigate('conference/'+r.conference.id+'/'+r.edition.year+'/'+r.track.id)}><div className="feature-deadline-top"><span>0{index+1} / {r.conference.field}</span><span className="deadline-countdown"><CalendarClock size={13}/> {r.event.precision==='date'?'仅公布日期':countdown(r.event,now)}</span></div><strong>{r.conference.acronym} <small>{r.edition.year}</small></strong><p>{r.event.title} · {r.track.name}</p>
        {r.event.kind==='paper' && r.track.events.some(e=>e.kind==='abstract' && !isFuture(e,now)) &&
          <small className="eligibility-note">{eligibility(r)}</small>}<div className="deadline-feature-bottom"><span>{displayEvent(r.event,zone)}</span><ArrowUpRight size={17}/></div></button>)}</div> : <div className="no-upcoming"><ShieldCheck size={18}/> 当前没有更多已核验的未来投稿时间，请查看会议目录和官方来源。</div>}
      <p className="section-disclaimer"><ShieldCheck size={15}/> AoE = UTC−12。精确时刻随右上角时区切换，仅有日期的节点保留官网原日。</p>
    </section>

    <section className="quick-tools">
      <button onClick={()=>onNavigate('academic')}><Star size={20}/><span><strong>我的科研</strong><small>关注 {academic.conferences.length} 场会议 · 收藏 {academic.journals.length} 本期刊</small></span><ArrowUpRight size={16}/></button>
      <button onClick={()=>onNavigate('tools/bibtex')}><BookOpenText size={20}/><span><strong>BibTeX 整理</strong><small>导入、去重与导出</small></span><ArrowUpRight size={16}/></button>
      <button onClick={()=>onNavigate('tools/identifier')}><Link2 size={20}/><span><strong>标识符直达</strong><small>DOI · arXiv · ISSN</small></span><ArrowUpRight size={16}/></button>
    </section>
    <div className="home-release"><span>CCF {coverage.edition} · {coverage.conferenceRows} 个会议 · {coverage.uniqueCCFJournals} 本评级期刊</span>
      <a href="https://github.com/invoidstar/ElysiaTools/commits/main/" target="_blank" rel="noreferrer">已收录 {editions.length} 届会议资料 · 最近日程核验 {lastReviewed} <ArrowUpRight size={14}/></a>
    </div>
  </div>;
}
