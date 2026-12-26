import { Archive, CalendarDays, Clock3, Download, FileDown, FolderHeart, GitCompareArrows, Import, Star, Trash2, Upload } from 'lucide-react';
import { EmptyState, GradeTag } from '../components/Common';
import { conferences, deadlineRows, eventMillis, getConference, isFuture, sourceForRow } from '../lib/catalog';
import { countdown, displayEvent, eventDay, kindLabel, type ZoneChoice } from '../lib/time';
import type { AcademicState, Journal } from '../types';
import {useMemo, useState, type ChangeEvent, type Dispatch, type SetStateAction} from 'react';

interface Props {
  journals: Journal[];
  onEdit: Dispatch<SetStateAction<AcademicState>>;
  loading:boolean;
  failed:boolean;
  retry:()=>void;
  academic: AcademicState;
  zone: ZoneChoice;
  now: number;
  toggleFavorite: (kind: 'conference' | 'journal', id: string) => void;
  openConference: (id: string) => void;
  openJournal: (id: string) => void;
  exportData: () => void;
  importData: (text: string) => void;
  exportCalendar: () => void;
  restoreFilter: (id: string) => void;
  removeFilter: (id: string) => void;
  openComparison: () => void;
}

export function AcademicPage({ journals, academic, onEdit, loading, failed, retry, zone, now, toggleFavorite, openConference, openJournal, exportData, importData, exportCalendar, restoreFilter, removeFilter, openComparison }: Props) {
  const favorites = academic.conferences.map(getConference).filter((c): c is (typeof conferences)[number] => Boolean(c));
  const [showAll,setShowAll]=useState(false);
  const byID=useMemo(()=>new Map(journals.map(j=>[j.id,j])),[journals]);
  const note=(key:string,title:string)=><input className="academic-note" value={academic.notes[key]||''} placeholder="添加投稿计划或备注"
    maxLength={300} aria-label={title+' 备注'} onChange={e=>{
      const value=e.target.value;
      onEdit(prev=>({...prev,notes:{...prev.notes,[key]:value}}));
    }}/>;
  const pendingCompare = academic.compare.filter(id=>!byID.has(id));
  const upcoming = deadlineRows.filter(r => academic.conferences.includes(r.conference.id) && isFuture(r.event, now))
    .sort((a, b) => eventMillis(a.event) - eventMillis(b.event));

  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) { alert('备份文件不能超过 5 MB'); return; }
      try { importData(await file.text()); } catch { alert('文件读取失败'); }
    }
    e.target.value = '';
  }

  return <section className="page-enter content-page academic-page">
    <div className="page-intro">
      <div className="eyebrow"><FolderHeart size={16} /> MY ACADEMIC <span className="eyebrow-line" /></div>
      <h1>我的科研工作台<span className="accent-dot">.</span></h1>
      <p>收藏重要的学术目标，把分散的信息组织成自己的研究视野。</p>
      <div className="intro-stats"><span>无需账号</span><span>浏览器本地保存</span><span>支持 JSON / iCalendar 导出</span></div>
    </div>

    <div className="academic-stats">
      <div><Star size={20} /><strong>{favorites.length}</strong><span>关注会议</span></div>
      <div><Archive size={20} /><strong>{academic.journals.length}</strong><span>收藏期刊</span></div>
      <div><Clock3 size={20} /><strong>{upcoming.length}</strong><span>近期时间节点</span></div>
      <div><GitCompareArrows size={20} /><strong>{academic.compare.length}</strong><span>期刊对比清单</span></div>
    </div>

    <div className="academic-layout">
      <div className="academic-main">
        <section className="surface-section">
          <div className="section-heading"><div><span className="section-overline">01 / TRACKING</span><h2>我的截稿日历</h2></div><button className="secondary-button" disabled={!upcoming.length} onClick={exportCalendar}><FileDown size={16} /> 导出 .ics</button></div>
          <label className="export-reminder">导出日历提醒
            <select aria-label="导出日历提醒" className="select-input" value={academic.reminderDays} onChange={e=>{
              const reminderDays=Number(e.target.value);
              onEdit(prev=>({...prev,reminderDays}));
            }}>
              <option value={0}>不提醒</option>{[1,3,7,14,30].map(d=><option key={d} value={d}>提前 {d} 天</option>)}
            </select><small>导入 .ics 后由日历应用提醒，日程更新后需重新导入。</small>
          </label>
          {upcoming.length>12 && <button className="text-button" onClick={()=>setShowAll(!showAll)}>{showAll?'收起':'显示全部 '+upcoming.length+' 个节点'}</button>}
          {upcoming.length ? <div className="personal-deadlines">{upcoming.slice(0,showAll?undefined:12).map(r => <button key={r.edition.id + r.track.id + r.event.id} onClick={() => openConference(r.conference.id+'/'+r.edition.year+'/'+r.track.id)} className="personal-deadline"><div className="personal-date">{eventDay(r.event,zone).slice(5, 10).replace('-', '/')}<small>{eventDay(r.event,zone).slice(0, 4)}</small></div><div className="personal-detail"><strong>{r.conference.acronym} · {r.event.title}</strong><span>{r.edition.year} / {r.track.name} / {kindLabel[r.event.kind]}</span><small>{displayEvent(r.event, zone)}{r.event.precision === 'minute' && ' · '+countdown(r.event, now)}</small></div><span className="personal-source">{sourceForRow(r)?.owner || 'Official'}</span></button>)}</div> :
            <EmptyState title="暂无即将到来的关注节点" description="在会议列表中点击星标，即可将会议日程汇总到这里。" />}
        </section>
        <section className="surface-section">
          <div className="section-heading"><div><span className="section-overline">02 / FAVORITES</span><h2>关注的会议</h2></div><span className="section-count">{favorites.length} 场</span></div>
          {favorites.length ? <div className="saved-venue-list">{favorites.map(c=><div className="saved-venue" key={c.id}><button onClick={()=>openConference(c.id)}><strong>{c.acronym}</strong><span>{c.name}</span></button><GradeTag grade={c.ccf}/><button className="icon-button" aria-label={'取消收藏 ' + c.acronym} onClick={()=>toggleFavorite('conference', c.id)}><Trash2 size={16}/></button>{note('c:'+c.id,c.acronym)}</div>)}</div> :
            <EmptyState title="还没有收藏会议" description="寻找你正在关注的投稿目标，使用星标将其加入这里。" />}
        </section>
        <section className="surface-section">
          <div className="section-heading"><div><span className="section-overline">03 / JOURNALS</span><h2>收藏的期刊</h2></div><span className="section-count">{academic.journals.length} 本</span></div>
          {failed && <p role="alert">完整期刊目录加载失败，收藏仍保留。 <button className="text-button" onClick={retry}>重试</button></p>}
          {academic.journals.length ? <div className="saved-venue-list">{academic.journals.map(id=>{
            const j=byID.get(id);
            return <div className="saved-venue" key={id}>
              {j ? <><button onClick={()=>openJournal(id)}><strong>{j.acronym}</strong><span>{j.name}</span></button><GradeTag grade={j.ccf}/></> :
                <span>{loading?'正在加载…':'待匹配 · '+id}</span>}
              <button className="icon-button" aria-label={'取消收藏 '+(j?.acronym||id)} onClick={()=>toggleFavorite('journal',id)}><Trash2 size={16}/></button>
              {note('j:'+id,j?.acronym||id)}
            </div>;
          })}</div> :
            <EmptyState title="还没有收藏期刊" description="浏览期刊目录，把备选投稿目标保存在这里。" />}
          {!!pendingCompare.length && !loading && pendingCompare.map(id=>
            <button key={id} className="text-button" onClick={()=>onEdit(prev=>({...prev,compare:prev.compare.filter(k=>k!==id)}))}>移出待匹配的对比项 · {id}</button>)}
          {!!academic.compare.length && <button className="secondary-button compare-from-academic" onClick={openComparison}><GitCompareArrows size={16}/> 查看期刊比较清单（{academic.compare.length}）</button>}
        </section>
      </div>
      <aside className="academic-aside">
        <section className="surface-section"><div className="section-heading"><div><span className="section-overline">MY WORKSPACE</span><h2>数据与备份</h2></div></div>
          <p className="body-muted">你的收藏、对比列表及筛选偏好只存放在当前浏览器，不会发送到服务器。建议定期导出备份。</p>
          <div className="backup-actions"><button className="primary-button" onClick={exportData}><Download size={16} /> 导出 JSON 备份</button><label className="secondary-button upload-label"><Upload size={16} /> 导入 JSON 备份<input type="file" accept=".json,application/json" onChange={handleImport} /></label></div>
          <div className="privacy-tip"><Import size={15} /> 导入时可选择合并或替换，备注与提醒设置也会备份。</div>
        </section>
        <section className="surface-section"><div className="section-heading"><div><span className="section-overline">QUICK ACCESS</span><h2>保存的筛选</h2></div></div>
          {academic.savedFilters.length ? <div className="saved-filters">{academic.savedFilters.map(f=><div key={f.id}><button onClick={()=>restoreFilter(f.id)}><span>{f.label}</span><small>一键恢复筛选</small></button><button className="icon-button" onClick={()=>removeFilter(f.id)} title="删除筛选"><Trash2 size={15}/></button></div>)}</div> : <p className="body-muted">在学术会议页保存常用检索条件。</p>}
        </section>
        <section className="workspace-quote"><CalendarDays size={23} /><h3>Less searching.<br/>More researching.</h3><p>掌握重要日期，把时间留给真正的研究。</p></section>
      </aside>
    </div>
  </section>;
}
