import { useDeferredValue, useMemo, useState } from 'react';
import { ArrowUpRight, GitCompareArrows, LibraryBig, Search, SlidersHorizontal, X } from 'lucide-react';
import { EmptyState, FavoriteButton, GradeTag } from '../components/Common';
import { coverage } from '../lib/catalog';
import { DirectoryViz } from '../components/ResearchCharts';
import { MetricCoverage, useMetricCoverage } from '../components/MetricCoverage';
import { journalTierOptions, matchesJournalRankFilters, rankPreview, numericJif, compareJif, inJifRange } from '../lib/journalFilters.mjs';
import type { AcademicState, Journal } from '../types';

import { latestJournalRate, rateLabel, disclosureLabels, rateCount } from '../components/JournalAcceptance';
import './journal.css';

const metricNames = {cas:'中科院',xinrui:'新锐',jcr:'JCR',jif:'JIF'};
const systems = Object.keys(metricNames) as (keyof typeof metricNames)[];
function MetricChips({journal,tier,subject}:{journal:Journal;tier:string;subject:string}) {
  const acceptance=latestJournalRate(journal.id);
  return <span className="journal-quick-metrics">
    {systems.map(sys=>{
      const preview=rankPreview(journal,sys,tier,subject);
      return preview && <span key={sys} title={preview.title}
        className={'journal-metric-preview source-'+sys+(preview.matched?' match-highlight':'')}>
        {metricNames[sys]} {preview.value}
      </span>;
    })}
    {acceptance && <span className="journal-metric-preview" title={acceptance.scope}>录用率 · {rateLabel(acceptance)}</span>}
  </span>;
}

interface Props {
  journals: Journal[];
  loading: boolean;
  error: boolean;
  retry: () => void;
  academic: AcademicState;
  toggleFavorite: (id: string) => void;
  toggleCompare: (id: string) => void;
  openJournal: (id: string) => void;
  openComparison: () => void;
  keyword: string;
  setKeyword: (value: string) => void;
}

const oaText: Record<string, string> = { open: '开放获取', hybrid: 'Hybrid OA', subscription: '订阅', unknown: '尚未核验' };

export function JournalPage({ journals, loading, error, retry, academic, toggleFavorite, toggleCompare, openJournal, openComparison, keyword, setKeyword }: Props) {
  const stats = useMetricCoverage(journals);
  const count = (system:string)=>stats.counts[system] || 0;
  const [subject,setSubject]=useState('');
  const [indexed,setIndexed]=useState('');
  const [minJif,setMinJif]=useState('');
  const [maxJif,setMaxJif]=useState('');
  const [period,setPeriod]=useState('');
  const [hasRate,setHasRate]=useState(false);
  const [sort,setSort]=useState('ccf');
  const [grade, setGrade] = useState('');
  const [field, setField] = useState('');
  const [oa, setOa] = useState('');
  const [publisher, setPublisher] = useState('');
  const [indicator, setIndicator] = useState('');
  const [tier, setTier] = useState('');
  const [dataStatus, setDataStatus] = useState('');
  const [limit, setLimit] = useState(18);
  const tierChoices = useMemo(() => journalTierOptions(indicator), [indicator]);
  const fields = useMemo(() => [...new Set(journals.flatMap(j => [j.field, ...(j.additionalFields || [])]))].sort(), [journals]);
  const fieldTitles = useMemo(() => new Map(journals.map(j=>[j.field,j.fieldZh])), [journals]);
  const publishers = useMemo(() => [...new Set(journals.map(j => j.publisher).filter((p): p is string => Boolean(p)))].sort(), [journals]);
  const facets=useMemo(()=>{
    const subjects=new Set<string>(),indexes=new Set<string>();
    const jif=new Map<string,number|null>();
    for(const j of journals){
      jif.set(j.id,numericJif(j));
      j.indexing?.forEach(value=>indexes.add(value));
      for(const m of j.indicators){
        if(m.category && ['cas','xinrui','jcr'].includes(m.system)) subjects.add(m.system+'|'+m.category);
      }
    }
    return {jif,indexes:[...indexes].sort(),subjects:[...subjects].sort()};
  },[journals]);
  const subjectSystem=indicator || tier.split('|')[0];
  const categories=useMemo(()=>facets.subjects.filter(key=>key.startsWith(subjectSystem+'|')),[facets,subjectSystem]);
  // Normalized search once per catalogue: avoids 23k repeated concatenations.
  const searchIndex = useMemo(() => new Map(journals.map(j => [
    j.id, [j.acronym,j.name,j.field,j.fieldZh,j.publisher,...(j.additionalFields||[]),
      ...(j.aliases||[]),j.issn,j.eissn,j.issnL,...(j.extraIssns||[]), ...[j.issn,j.eissn,j.issnL,...(j.extraIssns||[])].map(id=>id?.replaceAll('-',''))]
      .filter(Boolean).join(' ').toLocaleLowerCase()
  ])), [journals]);
  const requestedQuery = keyword.trim().toLocaleLowerCase();
  const searchQuery = useDeferredValue(requestedQuery);
  const updating = searchQuery !== requestedQuery;
  // Sort only when the catalogue or sort order changes.
  const rankedJournals = useMemo(() => [...journals].sort((a,b)=>{
    if (sort==='name') return a.name.localeCompare(b.name);
    if (sort==='jif-desc' || sort==='jif-asc') {
      const byJif=compareJif(facets.jif.get(a.id) ?? null,facets.jif.get(b.id) ?? null,sort==='jif-desc');
      if(byJif) return byJif;
    }
    const order: Record<string,number> = {A:0,B:1,C:2};
    const av=a.ccf ? order[a.ccf] : 3;
    const bv=b.ccf ? order[b.ccf] : 3;
    return av-bv || a.acronym.localeCompare(b.acronym);
  }),[journals,facets,sort]);
  const filtered = useMemo(() =>
    rankedJournals.filter(j =>
      (!searchQuery || searchIndex.get(j.id)?.includes(searchQuery)) &&
      (!grade || j.ccf === grade) &&
      (!field || j.field === field || j.additionalFields?.includes(field)) &&
      (!oa || j.oa === oa) &&
      (!publisher || j.publisher === publisher) &&
      (!indexed || j.indexing?.includes(indexed)) &&
      (!hasRate || (latestJournalRate(j.id) && (!period || latestJournalRate(j.id)?.disclosure===period))) &&
      inJifRange(facets.jif.get(j.id) ?? null,minJif,maxJif) &&
      matchesJournalRankFilters(j,indicator,dataStatus,tier,subject)
    ), [rankedJournals,searchIndex,searchQuery,grade,field,oa,publisher,indicator,tier,dataStatus,indexed,hasRate,period,facets,minJif,maxJif,subject]);

  function reset() {
    setKeyword(''); setGrade(''); setField(''); setOa(''); setPublisher(''); setIndicator('');
    setTier(''); setDataStatus(''); setIndexed(''); setHasRate(false); setPeriod(''); setSubject('');
    setSort('ccf'); setMinJif(''); setMaxJif(''); setLimit(18);
  }
  const setFilter = (setter: (value: string) => void, value: string) => { setter(value); setLimit(18); };
  const selected = academic.compare.map(id => journals.find(j => j.id === id)).filter((j): j is Journal => Boolean(j));

  const [showMoreFilters,setShowMoreFilters]=useState(false);
  return <section className="page-enter content-page journal-explorer">
    <div className="page-intro">
      <div className="eyebrow"><LibraryBig size={15} /> JOURNAL EXPLORER <span className="eyebrow-line" /></div>
      <h1>学术期刊<span className="accent-dot">.</span></h1>
      <p>查询中科院历史分区、新锐分区、JCR 学科分区与影响因子，并结合 CCF 目录选择目标期刊。</p>
      <div className="intro-stats"><span><b>{loading||error?'—':journals.length.toLocaleString('zh-CN')}</b> 本期刊收录</span><span><b>{coverage.uniqueCCFJournals}</b> 本 CCF 评级期刊</span><span>中科院 2025 · 新锐 2026 · JCR 2025</span></div>
    </div>
    <details className="catalog-breakdown">
      <summary>查看 CCF 领域分布与期刊指标覆盖率</summary>
      <DirectoryViz type="journal" activeField={field} onField={value=>setFilter(setField,value)}/>
      {!error && !loading && <MetricCoverage stats={stats} total={journals.length}/>}
    </details>
    <div className="explorer-layout">
      <aside className="filter-panel">
        <div className="panel-title"><SlidersHorizontal size={17} /><strong>筛选条件</strong><button className="text-button" onClick={reset}>重置</button></div>
        <label className="filter-label" htmlFor="jour-query">检索期刊</label>
        <div className="field-with-icon"><Search size={17} /><input id="jour-query" value={keyword} onChange={e => setFilter(setKeyword, e.target.value)} placeholder="期刊、出版商或 ISSN" /></div>
        <label className="filter-label">CCF 推荐等级</label>
        <div className="chip-choice">{['','A','B','C'].map(g => <button key={g || 'all'} className={'chip ' + (grade === g ? 'active' : '')} onClick={() => setFilter(setGrade, g)}>{g ? 'CCF ' + g : '全部'}</button>)}</div>
        <button className="mobile-filters" aria-expanded={showMoreFilters} onClick={()=>setShowMoreFilters(v=>!v)}>
          {showMoreFilters?'收起更多筛选':'更多筛选 · 分区、学科与指标'}
        </button>
        <label className="filter-label" htmlFor="jour-field">研究领域</label>
        <select id="jour-field" className="select-input" value={field} onChange={e => setFilter(setField, e.target.value)}><option value="">全部领域</option>{fields.map(f => <option key={f} value={f}>{fieldTitles.get(f)||f}</option>)}</select>
        <label className="filter-label" htmlFor="jour-indicator">期刊评价体系</label>
        <select id="jour-indicator" className="select-input journal-filter-select" value={indicator} onChange={e=>{
          const next=e.target.value;
          setFilter(setIndicator,next);
          setSubject('');
          if(next && tier && !tier.startsWith(next+'|'))setTier('');
        }}>
          <option value="">不限 · 显示全部期刊</option>
          <option value="cas">中科院历史 2025 · {count('cas').toLocaleString('zh-CN')} 本</option>
          <option value="xinrui">新锐 2026 · {count('xinrui').toLocaleString('zh-CN')} 本</option>
          <option value="jcr">JCR 2025 · {count('jcr').toLocaleString('zh-CN')} 本</option>
          <option value="jif">JIF 2025 · {count('jif').toLocaleString('zh-CN')} 本</option>
        </select>
        <label className="filter-label" htmlFor="jour-data-status">年度数据状态</label>
        <select id="jour-data-status" className="select-input journal-filter-select" value={dataStatus}
          onChange={e=>setFilter(setDataStatus,e.target.value)}>
          <option value="">{indicator?'有对应指标（默认）':'全部状态（不限）'}</option>
          <option value="all">全部记录（不限状态）</option>
          <option value="available">{indicator?'该体系已有指标':'任一体系已有指标'}</option>
          <option value="source_no_metric">{indicator?'该体系收录但缺少指标':'任一体系收录但缺少指标'}</option>
          <option value="not_in_source">{indicator?'该体系来源未匹配收录':'任一体系来源未匹配收录'}</option>
          <option value="identity_review">当前体系身份待核对</option>
          <option value="issues">存在身份 / 指标核查提示</option>
        </select>
        <label className="filter-label" htmlFor="jour-tier">分区等级</label>
        <select id="jour-tier" className="select-input journal-filter-select" value={tier}
          onChange={e=>{
            const next=e.target.value;
            if(!indicator && next.split('|')[0]!==subjectSystem)setSubject('');
            setFilter(setTier,next);
          }}>
          <option value="">{indicator==='jif'?'影响因子不设分区等级':'全部分区等级（不限）'}</option>
          {[...new Set(tierChoices.map(choice=>choice.group))].map(group=>
            <optgroup label={group} key={group}>
              {tierChoices.filter(choice=>choice.group===group).map(choice=>
                <option key={choice.value} value={choice.value}>{indicator?choice.label:group+' · '+choice.label}</option>)}
            </optgroup>)}
        </select>
        {categories.length>0 && <>
          <label className="filter-label" htmlFor="jour-subject">{subjectSystem==='jcr'?'JCR 学科':'大类和小类'}</label>
          <select className="select-input" id="jour-subject" value={subject} onChange={e=>setFilter(setSubject,e.target.value)}>
            <option value="">{subjectSystem==='jcr'?'全部学科':'默认按主要大类筛选分区'}</option>
            {categories.map(key=><option key={key} value={key}>{key.slice(key.indexOf('|')+1).replace(':',' · ')}</option>)}
          </select>
        </>}
        <label className="filter-label" htmlFor="jour-min-jif">JIF 2025 范围</label>
        <div className="jif-range">
          <input id="jour-min-jif" className="select-input" type="number" min="0" step="any" aria-label="最低影响因子" placeholder="最低" value={minJif} onChange={e=>setFilter(setMinJif,e.target.value)}/>
          <span>至</span>
          <input className="select-input" type="number" min="0" step="any" aria-label="最高影响因子" placeholder="最高" value={maxJif} onChange={e=>setFilter(setMaxJif,e.target.value)}/>
        </div>
        {(minJif||maxJif)&&<p className="filter-footnote" role="status">
          {minJif && maxJif && Number(minJif)>Number(maxJif) ? '最低值超过最高值，请调整范围。':'含上下限。只筛选具有明确数值的记录。'}
        </p>}
        <label className="history-check"><input type="checkbox" checked={hasRate} onChange={e=>{setHasRate(e.target.checked);setPeriod('');setLimit(18);}}/>仅显示有官方录用率的期刊（{rateCount} 本）</label>
        {hasRate && <select className="select-input" aria-label="录用率统计口径" value={period}
          onChange={e=>{setPeriod(e.target.value);setLimit(18);}}>
          <option value="">全部披露口径</option>
          {Object.entries(disclosureLabels).map(([k,label])=><option key={k} value={k}>{label}</option>)}
        </select>}
        <details className="journal-advanced">
          <summary>收录数据库、出版商和开放获取</summary>
          <label className="filter-label" htmlFor="jour-indexed">收录数据库</label>
          <select className="select-input" id="jour-indexed" value={indexed} onChange={e=>setFilter(setIndexed,e.target.value)}>
            <option value="">全部数据库</option>
            {facets.indexes.map(key=><option key={key} value={key}>{key}</option>)}
          </select>
        <label className="filter-label" htmlFor="jour-oa">开放获取</label>
        <select id="jour-oa" className="select-input" value={oa} onChange={e => setFilter(setOa, e.target.value)}><option value="">全部类型</option>{Object.entries(oaText).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="filter-label" htmlFor="jour-publisher">出版社</label>
        <select id="jour-publisher" className="select-input" value={publisher} onChange={e=>setFilter(setPublisher,e.target.value)}><option value="">全部出版社</option>{publishers.map(p=><option key={p} value={p}>{p}</option>)}</select>
        </details>
        <div className="filter-footnote">选择分区或评价体系后可进一步筛选对应学科。录用率来自期刊或出版方，年份及统计方式见详情。</div>
      </aside>
      <div className="results-panel">
        <div className="results-toolbar"><div><strong>{loading||error?'…':filtered.length.toLocaleString('zh-CN')}</strong><span> 条检索结果</span><small role="status" aria-live="polite">{updating?' · 正在更新…':' · 最多对比 4 本'}</small></div>
          <select className="select-input journal-sort" aria-label="期刊排序" value={sort} onChange={e=>setFilter(setSort,e.target.value)}>
            <option value="ccf">CCF 等级优先</option><option value="name">期刊名称 A–Z</option>
            <option value="jif-desc">影响因子从高到低</option><option value="jif-asc">影响因子从低到高</option>
          </select></div>
        <div className="venue-list">
          {loading && <div className="metric-empty"><EmptyState title="正在加载完整期刊数据库" description="约 2.3 万种期刊的分区资料正在载入，无需下载或上传文件。"/></div>}
          {error && <div className="metric-empty"><EmptyState title="暂时无法载入完整期刊数据库" description="请检查网络后重试，当前不会将数据缺失误判为无分区。"/><button className="secondary-button" onClick={retry}>重新加载数据</button></div>}
          {!loading && !error && filtered.slice(0, limit).map(j => <article key={j.id} className="venue-row journal-row">
            <button className="venue-main" onClick={() => openJournal(j.id)}>
              <span className="venue-monogram journal-monogram">{j.acronym.slice(0, 2).toUpperCase()}</span>
              <span className="venue-identity"><span className="venue-title">{j.acronym} <GradeTag grade={j.ccf} year={j.ccfYear} /></span>{j.name!==j.acronym && <span className="venue-subtitle">{j.name}</span>}<span className="venue-field">{j.fieldZh}</span></span>
            </button>
            <button className="journal-publisher" onClick={() => openJournal(j.id)}>
              <strong>{j.publisher || '出版社待核验'}</strong>

              <small>{oaText[j.oa]}</small>
              <MetricChips journal={j} tier={tier} subject={subject}/>
            </button>
            <div className="row-actions">
              <label className={'compare-toggle ' + (academic.compare.includes(j.id) ? 'checked' : '')} title="添加期刊对比">
                <input type="checkbox" checked={academic.compare.includes(j.id)} onChange={() => toggleCompare(j.id)} /><GitCompareArrows size={15} /><span>对比</span>
              </label>
              <FavoriteButton active={academic.journals.includes(j.id)} onClick={() => toggleFavorite(j.id)} label={j.acronym} />
            </div>
          </article>)}
          {!loading && !error && !filtered.length && <div className="metric-empty">
              <EmptyState title="当前条件下没有匹配的期刊" description={indicator ? '现有公开记录中没有匹配项，可调整筛选条件，或前往相应官方平台查询。' : '调整筛选条件，或尝试使用期刊全称搜索。'}/>
              <button className="secondary-button" onClick={reset}>清除筛选，查看完整目录</button>
            </div>}
          {!loading && !error && filtered.length > limit && <button className="load-more" onClick={() => setLimit(limit + 18)}>加载更多 · 剩余 {filtered.length - limit} 条</button>}
        </div>
      </div>
    </div>
    <div className="data-note"><LibraryBig size={16} /> CCF 目录和期刊评级使用固定版本，录用率单独更新。评价数据缺失和匹配依据可在期刊详情查看。</div>
    {selected.length > 0 && <div className="compare-dock"><div className="compare-summary"><GitCompareArrows size={18} /><strong>期刊对比</strong><span>{selected.length} / 4</span></div><div className="compare-chips">{selected.map(j => <button onClick={() => toggleCompare(j.id)} key={j.id}>{j.acronym}<X size={13} /></button>)}</div><button className="primary-button" onClick={openComparison}>开始比较 <ArrowUpRight size={16} /></button></div>}
  </section>;
}
