import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowRight, CalendarDays, Check, Github, Globe2, LibraryBig, Menu, Moon, Search, Sparkles, Star, Sun, Wrench, X } from 'lucide-react';
import { HomePage } from './features/HomePage';
import { ConferencePage } from './features/ConferencePage';
import { reviewLabels, type ReviewKey } from './lib/annualReview.mjs';
import { reviewYear, emptyConferenceFilters, stateLabels, type State, type ConferenceFilters } from './lib/conferenceView';
import { AcademicPage } from './features/AcademicPage';
import { ToolsPage } from './features/ToolsPage';
import { calendarICS } from './lib/ics';
import { deadlineRows, isFuture, journals as baselineJournals } from './lib/catalog';
import { loadJournalUniverse } from './lib/journalUniverse';
import { downloadContent, exportAcademic, favoriteLimit, mergeAcademic, parseAcademic, readAcademic, writeAcademic } from './lib/storage';
import { localZone, type ZoneChoice } from './lib/time';
import type { AcademicState, Journal } from './types';

const BibtexToolPage=lazy(()=>import('./features/BibtexToolPage').then(m=>({default:m.BibtexToolPage})));
const JournalPage=lazy(()=>import('./features/JournalPage').then(m=>({default:m.JournalPage})));
const IdentifierToolPage=lazy(()=>import('./features/IdentifierToolPage').then(m=>({default:m.IdentifierToolPage})));
const JournalCompare=lazy(()=>import('./components/JournalCompare').then(m=>({default:m.JournalCompare})));
const DetailDrawer=lazy(()=>import('./components/DetailDrawer').then(m=>({default:m.DetailDrawer})));
const menu = [
  { id: 'home', title: '首页', icon: Sparkles },
  { id: 'conference', title: '学术会议', icon: CalendarDays },
  { id: 'journal', title: '学术期刊', icon: LibraryBig },
  { id: 'academic', title: '我的科研', icon: Star },
  { id: 'tools', title: '科研工具', icon: Wrench }
];

function initialRoute(): string {
  try { return decodeURIComponent(window.location.hash.replace(/^#\/?/, '')) || 'home'; }
  catch { return 'home'; }
}
function initialTheme(): 'light' | 'dark' {
  try { return localStorage.getItem('elysiatools-theme') === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}
function initialZone(): ZoneChoice {
  try {
    const value = localStorage.getItem('elysiatools-zone');
    if (value && ['local', 'aoe', 'utc', 'Asia/Shanghai', 'Asia/Singapore', 'America/Los_Angeles', 'Europe/London'].includes(value)) return value as ZoneChoice;
  } catch { /* fall back to browser timezone */ }
  return 'local';
}

export default function App() {
  const [route, setRoute] = useState(initialRoute);
  const [academic, setAcademic] = useState<AcademicState>(readAcademic);
  const [theme, setTheme] = useState<'light' | 'dark'>(initialTheme);
  const [zone, setZone] = useState<ZoneChoice>(initialZone);
  const [now, setNow] = useState(Date.now);
  const [confFilters, setConfFilters] = useState<ConferenceFilters>(emptyConferenceFilters);
  const [journalKeyword, setJournalKeyword] = useState('');
  const [journalList, setJournalList] = useState<Journal[]>(baselineJournals);
  const [journalStatus, setJournalStatus] = useState<'idle'|'loading'|'ready'|'error'>('idle');
  const [journalFetchTick, setJournalFetchTick] = useState(0);
  const [homeJournalSearch, setHomeJournalSearch] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [toast, setToast] = useState('');

  const activePage = route.split('/')[0] || 'home';
  const [,detailId,third,fourth] = route.split('/');
  const explicitYear = /^\d{4}$/.test(third||'') ? Number(third) : undefined;

  useEffect(() => {
    const listener = () => { setRoute(initialRoute()); setMobileMenu(false); };
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [backup,setBackup]=useState<AcademicState|null>(null);
  const [saveFailed,setSaveFailed]=useState(false);
  const [seed,setSeed]=useState<{kind:'doi'|'arxiv'; value:string}>();
  const lastWritten=useRef(academic);
  useEffect(()=>{
    if(lastWritten.current===academic)return;
    const saved=writeAcademic(academic);
    setSaveFailed(!saved);
    if(saved)lastWritten.current=academic;
  },[academic]);
  useEffect(()=>{if(route!=='tools/bibtex')setSeed(undefined);},[route]);
  useEffect(() => {
    const shouldLoad = activePage==='journal' || (activePage==='home' && homeJournalSearch) ||
      (activePage==='academic' && (academic.journals.length>0 || academic.compare.length>0)) || compareOpen;
    if(!shouldLoad || journalList!==baselineJournals)return;
    let alive=true;
    setJournalStatus('loading');
    loadJournalUniverse().then(rows=>{
      if(alive){setJournalList(rows);setJournalStatus('ready');}
    }).catch(error=>{
      if(alive){console.warn('Journal catalogue request failed:',error);setJournalStatus('error');}
    });
    return ()=>{alive=false;};
  },[activePage,academic.journals.length,academic.compare.length,compareOpen,homeJournalSearch,journalFetchTick]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('elysiatools-theme', theme); } catch { /* disabled storage */ }
  }, [theme]);
  useEffect(() => {
    try { localStorage.setItem('elysiatools-zone', zone); } catch { /* disabled storage */ }
  }, [zone]);
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (backup) setBackup(null);
      else if (compareOpen) setCompareOpen(false);
      else if (detailId && activePage!=='tools') navigate(activePage);
      else if (mobileMenu) setMobileMenu(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function navigate(path: string) {
    window.location.hash = '#' + path;
    setRoute(path);
    setMobileMenu(false);
    if(activePage!==path.split('/')[0] || activePage==='tools')window.scrollTo({top:0,behavior:'auto'});
  }
  function toggleFavorite(kind: 'conference' | 'journal', id: string) {
    const key = kind === 'conference' ? 'conferences' : 'journals';
    if(!academic[key].includes(id) && academic[key].length>=favoriteLimit){
      setToast('最多收藏 '+favoriteLimit+' 项，请先整理已有收藏'); return;
    }
    setAcademic(prev => {
      const updated = prev[key].includes(id) ? prev[key].filter(x => x !== id) : [...prev[key], id];
      return { ...prev, [key]: updated };
    });
  }
  function toggleCompare(id: string) {
    setAcademic(prev => {
      if (prev.compare.includes(id)) return { ...prev, compare: prev.compare.filter(x => x !== id) };
      if (prev.compare.length >= 4) { setToast('最多同时对比 4 本期刊'); return prev; }
      return { ...prev, compare: [...prev.compare, id] };
    });
  }
  function saveFilter() {
    const f = confFilters;
    if(academic.savedFilters.length>=20){setToast('已保存 20 组条件，请先删除不再使用的筛选');return;}
    const label = [f.keyword || '会议', f.review ? reviewYear+' '+reviewLabels[f.review as ReviewKey] : '', f.grade ? 'CCF ' + f.grade : '', f.field, f.status==='entry'?'排除已过摘要的轮次':f.status==='recorded' ? '有年度资料' : stateLabels[f.status as State],f.track==='primary'?'主会':f.track==='special'?'专项':'',f.scope==='next'?'最近节点':'',f.historyOnly?'有录用统计':'',f.from,f.to].filter(Boolean).join(' · ').slice(0, 60);
    setAcademic(prev => ({ ...prev, savedFilters: [...prev.savedFilters, { ...f,id: String(Date.now()), label }] }));
    setToast('已保存当前会议筛选');
  }
  function restoreFilter(id: string) {
    const filter = academic.savedFilters.find(f => f.id === id);
    if (!filter) return;
    setConfFilters({ ...emptyConferenceFilters, keyword: filter.keyword, grade: filter.grade, field: filter.field, status: filter.status || '', from: filter.from || '', to: filter.to || '',review:filter.review||'',historyOnly:!!filter.historyOnly,track:filter.track||'',scope:filter.scope||'next' });
    navigate('conference');
  }
  function exportCalendar() {
    const rows = deadlineRows.filter(r => academic.conferences.includes(r.conference.id) && isFuture(r.event));
    if (!rows.length) { setToast('关注的会议暂无可导出的未来节点'); return; }
    downloadContent('elysiatools-my-deadlines.ics', calendarICS(rows, true,academic.reminderDays), 'text/calendar;charset=utf-8');
    setToast('已生成日历文件');
  }
  function importData(text: string) {
    try { setBackup(parseAcademic(text)); }
    catch (error) { setToast(error instanceof Error ? error.message : '导入失败，请检查文件格式'); }
  }
  function conferenceSearch(value: string, field = '') {
    setConfFilters({ ...emptyConferenceFilters, keyword: value, field });
    navigate('conference');
  }
  function journalSearch(value: string) {
    setJournalKeyword(value);
    navigate('journal');
  }

  return <div className="site-shell">
    <header className="site-header"><div className="header-inner">
      <a href="#home" className="brand" onClick={e => { e.preventDefault(); navigate('home'); }} aria-label="ElysiaTools 首页">
        <span className="brand-mark"><span>E</span><i /></span><span className="brand-copy"><strong>Elysia<span>Tools</span></strong><small>ACADEMIC RESEARCH TOOLKIT</small></span>
      </a>
      <nav className={'desktop-nav ' + (mobileMenu ? 'show-mobile' : '')} aria-label="主导航">
        {menu.map(item => <button key={item.id} onClick={() => navigate(item.id)} className={activePage === item.id ? 'nav-active' : ''}><item.icon size={16}/>{item.title}</button>)}
      </nav>
      <div className="header-actions">
        <div className="zone-picker"><Globe2 size={15}/><select value={zone} onChange={e => setZone(e.target.value as ZoneChoice)} aria-label="显示时区">
          <option value="local">本地 · {localZone()}</option><option value="aoe">AoE · UTC−12</option><option value="utc">UTC</option><option value="Asia/Shanghai">北京 · UTC+8</option><option value="Asia/Singapore">新加坡 · UTC+8</option><option value="America/Los_Angeles">洛杉矶</option><option value="Europe/London">伦敦</option>
        </select></div>
        <button className="icon-button theme-toggle" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? '切换深色模式' : '切换浅色模式'} title="切换主题">{theme === 'light' ? <Moon size={19}/> : <Sun size={19}/>}</button>
        <a className="header-github" href="https://github.com/invoidstar/ElysiaTools" target="_blank" rel="noopener noreferrer" title="GitHub repository" aria-label="GitHub"><Github size={20}/></a>
        <button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(v => !v)} aria-label={mobileMenu?'关闭导航':'打开导航'} aria-expanded={mobileMenu}>{mobileMenu ? <X size={22}/> : <Menu size={22}/>}</button>
      </div>
    </div></header>
    <main className="main-container">
      {saveFailed && <p role="alert" className="range-error">本地保存失败。请在“我的科研”导出备份后再离开页面。</p>}
      <Suspense fallback={<p className="body-muted" role="status">正在加载…</p>}>
      {activePage === 'home' && <HomePage academic={academic} zone={zone} now={now} onNavigate={navigate} onConferenceSearch={conferenceSearch} onJournalSearch={journalSearch} onJournalQuery={()=>setHomeJournalSearch(true)} journalCatalogue={journalList} catalogueReady={journalStatus==='ready'} catalogueError={journalStatus==='error'} retry={()=>setJournalFetchTick(t=>t+1)}/>}
      {activePage === 'conference' && <ConferencePage filters={confFilters} onFilters={setConfFilters} academic={academic} toggleFavorite={id=>toggleFavorite('conference',id)} openConference={id=>navigate('conference/'+id)} zone={zone} now={now} saveFilter={saveFilter}/>}
      {activePage === 'journal' && <JournalPage journals={journalList} loading={journalStatus==='loading'||journalStatus==='idle'} error={journalStatus==='error'} retry={()=>setJournalFetchTick(t=>t+1)} academic={academic} toggleFavorite={id=>toggleFavorite('journal',id)} toggleCompare={toggleCompare} openJournal={id=>navigate('journal/'+id)} openComparison={()=>setCompareOpen(true)} keyword={journalKeyword} setKeyword={setJournalKeyword}/>}
      {activePage === 'academic' && <AcademicPage onEdit={setAcademic} loading={journalStatus==='loading'} failed={journalStatus==='error'} retry={()=>setJournalFetchTick(t=>t+1)} journals={journalList} academic={academic} zone={zone} now={now} toggleFavorite={toggleFavorite} openConference={id=>navigate('conference/'+id)} openJournal={id=>navigate('journal/'+id)} exportData={()=>{downloadContent('elysiatools-backup.json',exportAcademic(academic),'application/json');setToast('备份已导出');}} importData={importData} exportCalendar={exportCalendar} restoreFilter={restoreFilter} removeFilter={id=>setAcademic(prev=>({...prev,savedFilters:prev.savedFilters.filter(x=>x.id!==id)}))} openComparison={()=>setCompareOpen(true)}/>}
      {activePage === 'tools' && !detailId && <ToolsPage onNavigate={navigate}/>}
      {activePage === 'tools' && detailId === 'identifier' && <IdentifierToolPage onBack={()=>navigate('tools')} onBibtex={value=>{setSeed(value);navigate('tools/bibtex');}}/>}
      {activePage === 'tools' && detailId === 'bibtex' && <BibtexToolPage seed={seed} onBack={()=>navigate('tools')}/>}
      {activePage === 'tools' && detailId && !['identifier','bibtex'].includes(detailId) &&
        <section className="unknown-route"><Search size={30}/><h2>暂未找到该科研工具</h2>
          <button className="primary-button" onClick={()=>navigate('tools')}>返回科研工具 <ArrowRight size={16}/></button>
        </section>}
      {!menu.some(item=>item.id===activePage) && <section className="unknown-route"><Search size={30}/><h2>暂未找到该页面</h2><button className="primary-button" onClick={()=>navigate('home')}>返回首页 <ArrowRight size={16}/></button></section>}
      </Suspense>
    </main>
    <footer className="site-footer"><div className="footer-inner"><div className="footer-identity"><span className="footer-mark">E.</span><div><strong>ElysiaTools</strong><small>Research, Made Easier.</small></div></div><div className="footer-links"><button onClick={()=>navigate('conference')}>Conferences</button><button onClick={()=>navigate('journal')}>Journals</button><button onClick={()=>navigate('academic')}>My Academic</button><a href="https://www.ccf.org.cn/Academic_Evaluation/By_category/" target="_blank" rel="noopener noreferrer">CCF Source</a><a href="https://github.com/invoidstar/ElysiaTools" target="_blank" rel="noopener noreferrer">GitHub</a></div><div className="footer-bottom"><span>© 2026 ElysiaTools · v2.0.0</span><span><Check size={14}/> GitHub Pages · Static &amp; Privacy-first</span></div></div></footer>
    {backup && <div className="drawer-backdrop"><section className="import-preview" role="dialog" aria-modal="true" aria-label="确认导入">
      <h2>导入科研备份</h2>
      <p>备份含 {backup.conferences.length} 场会议、{backup.journals.length} 本期刊、{backup.compare.length} 本对比和 {backup.savedFilters.length} 组筛选。</p>
      <p>合并会保留现有备注，自动去重，优先保留当前对比清单的前 4 本。替换会覆盖全部本地收藏和设置。</p>
      <div><button className="secondary-button" onClick={()=>setBackup(null)}>取消</button>
        <button className="secondary-button" onClick={()=>{if(window.confirm('确认用备份替换当前收藏、备注和筛选？')){setAcademic(backup);setBackup(null);}}}>替换</button>
        <button className="primary-button" onClick={()=>{setAcademic(prev=>mergeAcademic(prev,backup));setBackup(null);setToast('已合并备份');}}>合并备份</button></div>
    </section></div>}
    <Suspense fallback={null}>
    {((activePage === 'conference' || activePage === 'journal') && detailId) && <DetailDrawer key={route} initialYear={explicitYear} initialTrack={explicitYear ? fourth : third} journalRecord={activePage==='journal'?journalList.find(j=>j.id===detailId):undefined} kind={activePage} id={detailId} onClose={()=>navigate(activePage)} academic={academic} toggleFavorite={toggleFavorite} toggleCompare={toggleCompare} zone={zone} now={now}/>}
    {compareOpen && <JournalCompare journals={journalList} academic={academic} toggleCompare={toggleCompare} onClose={()=>setCompareOpen(false)}/>}
    </Suspense>
    {toast && <div className="toast" role="status"><Check size={17}/>{toast}</div>}
  </div>;
}

