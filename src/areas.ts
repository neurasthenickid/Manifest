import {message,type TextSource} from './i18n';
import {localizedError as i18nError} from './i18n';
import {t as i18nT,message as i18nMessage} from './i18n';
import {object} from './json';
import {AREAS,type LifeArea} from './model';
import {translate,type Language} from './i18n';
export const AREA_ICONS=[{id:'heart',title:i18nMessage("icons.heart")},{id:'house',title:i18nMessage("icons.house")},{id:'briefcase-business',title:i18nMessage("areas.work")},{id:'book-open',title:i18nMessage("icons.book")},{id:'user-round',title:i18nMessage("icons.person")},{id:'star',title:i18nMessage("icons.star")},{id:'leaf',title:i18nMessage("icons.leaf")},{id:'sun',title:i18nMessage("icons.sun")},{id:'globe',title:i18nMessage("icons.world")},{id:'music',title:i18nMessage("icons.music")},{id:'bike',title:i18nMessage("icons.sport")},{id:'wallet',title:i18nMessage("icons.finance")},{id:'coffee',title:i18nMessage("icons.rest")},{id:'palette',title:i18nMessage("icons.creativity")},{id:'circle',title:i18nMessage("icons.circle")}] as const;
export const validAreaId=(value:unknown):value is string=>typeof value==='string'&&value!=='all'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,239}$/.test(value);
export const defaultAreas=(language:Language='ru'):LifeArea[]=>AREAS.map(a=>({...a,title:translate(language,`areas.${a.id}`),enabled:true,titleHistory:[]}));
/** The list lives in vault-local plugin settings. An empty array is intentional. */
export function normalizeAreas(value:unknown):LifeArea[]{
 if(!Array.isArray(value))return defaultAreas();
 const result:LifeArea[]=[];
 for(const raw of value){const a=object(raw);if(!a||!validAreaId(a.id)||result.some(r=>r.id===a.id)||typeof a.title!=='string'||!a.title.trim()||a.title.trim().length>120)continue;
  result.push({id:a.id,title:a.title.trim(),color:typeof a.color==='string'&&/^#[0-9a-f]{6}$/i.test(a.color)?a.color:'#8873bf',icon:AREA_ICONS.find(i=>i.id===a.icon)?.id??'circle',enabled:a.enabled!==false,titleHistory:Array.isArray(a.titleHistory)?a.titleHistory.map(object).flatMap(h=>typeof h.title==='string'&&h.title.length<=120&&typeof h.at==='string'?[{title:h.title,at:h.at}]:[]):[]});
 }return result;
}
export const enabledAreas=(areas:readonly LifeArea[])=>areas.filter(a=>a.enabled);
export function areaById(areas:readonly LifeArea[],id:string):LifeArea{return areas.find(a=>a.id===id)??{id,title:id===''?i18nT("areas.none"):AREAS.find(a=>a.id===id)?.title??id,color:id===''?'#8a929d':'#8873bf',icon:'circle',enabled:false,titleHistory:[]};}
/** Include a disabled/unknown selection only when editing that existing record. */
export function areaOptions(areas:readonly LifeArea[],existing?:string){const options:Array<Omit<LifeArea,'title'>&{title:TextSource}>=enabledAreas(areas).map(a=>({...a}));if(existing&&!options.some(a=>a.id===existing)){const a=areaById(areas,existing);options.push({...a,title:message('areas.disabledTitle',{title:a.title})});}return options;}
export function assertAreaSelection(areas:readonly LifeArea[],chosen:string,existing?:string){if(chosen&&chosen===existing)return;if(!areas.some(a=>a.id===chosen&&a.enabled))throw i18nError(i18nMessage("areas.selectEnabled"));}
export function renameArea(area:LifeArea,title:string):LifeArea{const value=title.trim();if(!value||value.length>120)throw i18nError(i18nMessage("areas.titleLength"));return value===area.title?area:{...area,title:value,titleHistory:[...(area.titleHistory??[]),{title:area.title,at:new Date().toISOString()}]};}
export const areaNoteFile=(area:LifeArea)=>(AREAS.find(a=>a.id===area.id)?.title??area.id)+'.md';
export const areaStatisticsView=(count:number)=>count>=3&&count<=8?'wheel':'bars';
