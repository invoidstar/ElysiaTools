import type { AcademicState } from '../types';
import { conferences, journals } from './catalog';

const KEY = 'elysiatools-academic-v1';
const conferenceIds = new Set(conferences.map(x => x.id));
const journalIds = new Set(journals.map(x => x.id));
export const favoriteLimit = 200;
export const emptyAcademic: AcademicState = {
  conferences: [], journals: [], compare: [], savedFilters: [], notes: {}, reminderDays: 0
};
// The annual catalogue is loaded on demand. Never prune its IDs against the smaller CCF index.
const journalKey = (id:string) => journalIds.has(id) || /^journal-[a-f0-9]{18}$/.test(id);
const unique = (ids:string[])=>[...new Set(ids)];
const list = (value:unknown, allowed:(id:string)=>boolean):string[] =>
  Array.isArray(value) ? unique(value.filter((id):id is string=>typeof id==='string' && allowed(id))) : [];

export function normalizeAcademic(input: unknown): AcademicState {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const filters = Array.isArray(raw.savedFilters) ? raw.savedFilters.flatMap((v: unknown,i) => {
    if (!v || typeof v !== 'object') return [];
    const item = v as Record<string, unknown>;
    if (typeof item.label !== 'string') return [];
    return [{
      id: String(item.id ?? 'import-'+i).slice(0, 60),
      label: item.label.slice(0, 100),
      keyword: String(item.keyword ?? '').slice(0, 150),
      grade: String(item.grade ?? '').slice(0, 8),
      field: String(item.field ?? '').slice(0, 100),
      review: ['all','dated','rolling','pending','tracking'].includes(String(item.review)) ? String(item.review) : '',
      status: ['rolling','upcoming','closed','tbd','untracked','review','recorded','entry'].includes(String(item.status)) ? String(item.status) : '',
      from: /^\d{4}-\d{2}-\d{2}$/.test(String(item.from)) ? String(item.from) : '',
      to: /^\d{4}-\d{2}-\d{2}$/.test(String(item.to)) ? String(item.to) : '',
      historyOnly: item.historyOnly===true,
      track: ['primary','special'].includes(String(item.track)) ? String(item.track) : '',
      scope: item.scope==='any' ? 'any' : 'next'
    }];
  }) : [];
  const notes = Object.fromEntries(Object.entries(raw.notes ?? {}).filter(([key,v])=>
    typeof v==='string' && v.trim() && (conferenceIds.has(key.slice(2)) && key.startsWith('c:') ||
    journalKey(key.slice(2)) && key.startsWith('j:'))).map(([key,v])=>[key,String(v).slice(0,300)]));
  return {
    conferences: list(raw.conferences, id=>conferenceIds.has(id)),
    journals: list(raw.journals, journalKey), compare: list(raw.compare,journalKey).slice(0,4),
    savedFilters: filters, notes,
    reminderDays: [1,3,7,14,30].includes(Number(raw.reminderDays)) ? Number(raw.reminderDays) : 0
  };
}

export function mergeAcademic(current:AcademicState, incoming:AcademicState):AcademicState {
  const filters = new Map(current.savedFilters.map(f=>[f.id,f]));
  for(const f of incoming.savedFilters){
    let id=f.id;
    let suffix=1;
    while(filters.has(id) && JSON.stringify({...filters.get(id),id:f.id})!==JSON.stringify(f)) id=f.id.slice(0,50)+'-'+suffix++;
    filters.set(id,{...f,id});
  }
  return {
    conferences:unique([...current.conferences,...incoming.conferences]),
    journals:unique([...current.journals,...incoming.journals]),
    compare:unique([...current.compare,...incoming.compare]).slice(0,4),
    savedFilters:[...filters.values()], notes:{...incoming.notes,...current.notes},
    reminderDays:current.reminderDays || incoming.reminderDays
  };
}
export function readAcademic(): AcademicState {
  try { const raw = localStorage.getItem(KEY); return raw ? normalizeAcademic(JSON.parse(raw)) : emptyAcademic; }
  catch { return emptyAcademic; }
}
export function writeAcademic(value: AcademicState): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(value)); return true; }
  catch { return false; }
}
export function exportAcademic(value: AcademicState): string {
  return JSON.stringify({ format: 'elysiatools-academic', version: 1, exportedAt: new Date().toISOString(), data: value }, null, 2);
}
export function parseAcademic(text: string): AcademicState {
  const item = JSON.parse(text);
  if (item?.format !== 'elysiatools-academic' || item.version !== 1 ||
      !['conferences','journals','compare','savedFilters'].every(k=>Array.isArray(item.data?.[k])))
    throw new Error('无效的 ElysiaTools V1 备份文件');
  const data=normalizeAcademic(item.data);
  if (data.conferences.length!==new Set(item.data.conferences).size ||
      data.journals.length!==new Set(item.data.journals).size || data.compare.length!==new Set(item.data.compare).size ||
      data.savedFilters.length!==item.data.savedFilters.length)
    throw new Error('备份包含无法识别的条目，已保留现有数据。请检查备份版本。');
  return data;
}
export function downloadContent(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}
