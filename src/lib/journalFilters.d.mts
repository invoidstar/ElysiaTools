export interface JournalTierOption {value:string;label:string;group:string}
export interface JournalFilterable {
  indicators:Array<{system:string;value:string;category?:string}>;
  diagnostic?:{status?:Record<string,string>;issues?:string[]};
}
export const RATING_SYSTEMS:string[];
export function journalTierOptions(system?:string):JournalTierOption[];
export function matchesJournalRankFilters(journal:JournalFilterable,system?:string,status?:string,tier?:string,subject?:string):boolean;
export function rankPreview(journal:JournalFilterable,system:string,tier?:string,subject?:string):{value:string;title:string;matched:boolean}|null;
export function numericJif(journal:JournalFilterable):number|null;
export function compareJif(a:number|null,b:number|null,descending:boolean):number;
export function inJifRange(value:number|null,min:string,max:string):boolean;
