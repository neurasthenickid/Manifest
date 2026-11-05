import {setAttribute,liveText,currentLocale} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setText as uiSetText,setAttribute as uiSetAttr} from '../i18n';
import {t as i18nT,message as i18nMessage} from '../i18n';
import {message,LANGUAGES,LANGUAGE_NAMES,type LanguageSetting} from '../i18n';
import type {HeaderCollection} from '../headers/collection';
import {renderHeaderCollection} from './header-collection';
import {renderAreaSettings} from './area-settings';
import {preserveViewport} from './stability';
import { button,el,field,select } from './elements';
import {defaultSettings,PERIOD_TYPES,PERIOD_TITLES,type PlannerSettings} from '../settings';
import {periodModules} from './modules';
import {today} from '../periods';
import {Forms} from './forms';
import type {PlannerStore,PeriodType} from '../model';


import {availablePresets,FONT_OPTIONS,localImagePath,type NoteStyle,type UserCover} from '../appearance';
import type {CalendarConnection} from '../integrations/connection';

import type {TaskConnection} from '../integrations/task-connection';
import {disposeTaskConnection} from './task-connection';
import type {CloudConnection,CloudAutoSync} from '../integrations/cloud-connection';
import {renderCloudPanel,disposeCloudPanel} from './cloud-connection';
export const MODULE_TITLES:Record<string,import('../i18n').TextSource>={navigation:i18nMessage("modules.navigation"),calendar:i18nMessage("calendar.title"),tasks:i18nMessage("tasks.title"),plans:i18nMessage("modules.tasksByArea"),'day-rating':i18nMessage("ratings.day"),'area-ratings':i18nMessage("modules.areaRatings"),habits:i18nMessage("habits.title"),morning:i18nMessage("routines.morning"),evening:i18nMessage("routines.evening"),workout:i18nMessage("workouts.workout"),overview:i18nMessage("modules.overview"),'day-stats':i18nMessage("modules.dayStatistics"),'area-stats':i18nMessage("modules.areaStatistics"),'task-stats':i18nMessage("statistics.tasksTitle"),'habit-stats':i18nMessage("statistics.habitsTitle"),'routine-stats':i18nMessage("statistics.routinesTitle"),'workout-stats':i18nMessage("statistics.workoutsTitle"),tools:i18nMessage("modules.tools")};
export interface SettingsActions {headers?:HeaderCollection;get:()=>PlannerSettings;save:(settings:PlannerSettings)=>Promise<void>;connectDailyNotes?:()=>Promise<void>;template:(type:PeriodType)=>Promise<void>;preview:(type:PeriodType)=>void;openCalendar:()=>Promise<void>;sync:()=>Promise<unknown>;export:()=>Promise<void>;recover:()=>Promise<void>;store:PlannerStore;calendarConnection?:CalendarConnection;taskConnection?:TaskConnection;cloudConnection?:CloudConnection;cloudAuto?:CloudAutoSync;openArea?:(id:string)=>Promise<void>}
const SETTINGS_SECTIONS={periods:'settings.periods',calendar:'calendar.title',cloud:'settings.cloud',areas:'areas.title',daily:'settings.daily',appearance:'settings.appearance',data:'settings.data'} as const;
type SettingsSection=keyof typeof SETTINGS_SECTIONS;
const subscriptions=new WeakMap<HTMLElement,()=>void>();
export function disposeSettingsPanel(host:HTMLElement){subscriptions.get(host)?.();subscriptions.delete(host);for(const panel of host.querySelectorAll<HTMLElement>('.lp-task-connection'))disposeTaskConnection(panel);for(const panel of host.querySelectorAll<HTMLElement>('.lp-cloud-connection'))disposeCloudPanel(panel);}
/** Shared production renderer; the browser harness can exercise the exact settings UI. */
export function renderSettingsPanel(host:HTMLElement,actions:SettingsActions,section:SettingsSection='periods',selectedType:PeriodType='day'){
 setAttribute(host,'lang',liveText(()=>currentLocale()));disposeSettingsPanel(host);host.replaceChildren();host.classList.add('life-planner','lp-settings');const error=el('p',host,'','lp-error');error.setAttribute('role','status');
 const run=(f:()=>Promise<unknown>)=>{void f().catch(e=>{uiSetText(error,uiLiveText(()=>uiReadText(String(e instanceof Error?e.message:e))));});};
 const update=(edit:(s:PlannerSettings)=>void)=>run(async()=>{const restore=preserveViewport(host),next=structuredClone(actions.get());edit(next);await actions.save(next);renderSettingsPanel(host,actions,section,selectedType);restore();});
 el('h2',host,uiLiveText(()=>uiReadText('Manifest')));const language=select(host,uiLiveText(()=>uiReadText(message('language.title'))),[{id:'auto',title:message('language.auto')},...LANGUAGES.map(id=>({id,title:LANGUAGE_NAMES[id]}))],actions.get().language);el('small',host,uiLiveText(()=>uiReadText(message('language.help'))));language.addEventListener('change',()=>run(()=>actions.save({...actions.get(),language:language.value as LanguageSetting})));const nav=el('nav',host,undefined,'lp-settings-tabs');
 for(const id of Object.keys(SETTINGS_SECTIONS) as SettingsSection[]){const b=button(nav,uiLiveText(()=>uiReadText(message(SETTINGS_SECTIONS[id]))),()=>renderSettingsPanel(host,actions,id,selectedType));b.setAttribute('aria-pressed',String(id===section));}
 const s=actions.get(),body=el('div',host,undefined,'lp-settings-body');el('h3',body,uiLiveText(()=>uiReadText(message(SETTINGS_SECTIONS[section]))));
 const toggle=(name:import('../i18n').TextSource,value:boolean,edit:(s:PlannerSettings,v:boolean)=>void)=>{const row=el('label',body,undefined,'lp-setting-row');el('span',row,uiLiveText(()=>uiReadText(name)));const input=el('input',row);input.type='checkbox';input.checked=value;input.addEventListener('change',()=>update(s=>edit(s,input.checked)));return input;};
 const number=(name:import('../i18n').TextSource,value:number,min:number,max:number,edit:(s:PlannerSettings,v:number)=>void)=>{const input=field(body,uiLiveText(()=>uiReadText(name)),String(value),'number');input.min=String(min);input.max=String(max);input.addEventListener('change',()=>{if(!input.checkValidity()){input.reportValidity();return;}update(s=>edit(s,Number(input.value)));});};
 if(section==='cloud'){if(actions.cloudConnection)renderCloudPanel(el('div',body),actions.cloudConnection,c=>actions.save({...actions.get(),cloudConnection:c}),actions.cloudAuto,actions.recover);else el('p',body,uiLiveText(()=>uiReadText(i18nT("settings.previewUnavailable"))));} else if(section==='periods'){
  const type=select(body,uiLiveText(()=>uiReadText(i18nT("settings.noteType"))),PERIOD_TYPES.map(id=>({id,title:PERIOD_TITLES[id]})),selectedType);
  type.addEventListener('change',()=>renderSettingsPanel(host,actions,section,type.value as PeriodType));
  const folder=field(body,uiLiveText(()=>uiReadText(i18nT("settings.noteFolder"))),s.folders[selectedType]);el('small',body,uiLiveText(()=>uiReadText(i18nT("settings.folderHelp"))));
  folder.addEventListener('change',()=>{if(!folder.value.trim()||/[\\/:*?"<>|]/.test(folder.value)||/[. ]$/.test(folder.value)||['.','..'].includes(folder.value)||new Set(Object.entries(s.folders).filter(([t])=>t!==selectedType).map(([,f])=>f.toLocaleLowerCase())).has(folder.value.toLocaleLowerCase())){uiSetText(error,uiLiveText(()=>uiReadText(i18nT("settings.invalidFolder"))));return;}update(s=>{s.folders[selectedType]=folder.value;});});
  el('h4',body,uiLiveText(()=>uiReadText(i18nT("settings.widgetOrder"))));
  const layout=s.layouts[selectedType],available=[...layout,...periodModules(selectedType).filter(m=>!layout.includes(m))];for(const module of available){
   const enabled=layout.includes(module),index=layout.indexOf(module),row=el('div',body,undefined,'lp-setting-row');el('strong',row,uiLiveText(()=>uiReadText(MODULE_TITLES[module]??module)));
   for(const [direction,title] of [[-1,'↑'],[1,'↓']] as const){const b=button(row,uiLiveText(()=>uiReadText(title)),()=>update(s=>{const list=s.layouts[selectedType];[list[index],list[index+direction]]=[list[index+direction],list[index]];}));b.disabled=!enabled||index+direction<0||index+direction>=layout.length;uiSetAttr(b,'aria-label',uiLiveText(()=>uiReadText(i18nT(direction===-1?'common.upNamed':'common.downNamed',{p0:uiReadText(MODULE_TITLES[module])}))));}
   const label=el('label',row,undefined,'lp-switch-hit'),input=el('input',label);input.type='checkbox';input.className='lp-toggle';input.setAttribute('role','switch');uiSetAttr(input,'aria-label',uiLiveText(()=>uiReadText(i18nT("settings.showWidget",{p0:uiReadText(MODULE_TITLES[module])}))));input.checked=enabled;
   input.addEventListener('change',()=>update(s=>{s.layouts[selectedType]=input.checked?[...s.layouts[selectedType],module]:s.layouts[selectedType].filter(m=>m!==module);}));
  }
  el('p',body,uiLiveText(()=>uiReadText(i18nT("settings.layoutHelp"))),'lp-muted');
  button(body,uiLiveText(()=>uiReadText(i18nT("settings.editTemplate"))),()=>run(()=>actions.template(selectedType)));
  button(body,uiLiveText(()=>uiReadText(i18nT("settings.preview"))),()=>actions.preview(selectedType));
  button(body,uiLiveText(()=>uiReadText(i18nT("settings.applyLayout"))),()=>run(actions.sync));
  button(body,uiLiveText(()=>uiReadText(i18nT("settings.resetLayout"))),()=>update(s=>{s.layouts[selectedType]=defaultSettings().layouts[selectedType];}));
 }else if(section==='calendar'){
  el('h4',body,uiLiveText(()=>uiReadText('Daily Notes')));
  el('p',body,uiLiveText(()=>uiReadText(s.dailyNotes==='enabled'?i18nT("settings.dailyConnected"):s.dailyNotes==='disabled'?i18nT("settings.dailyDisabled"):i18nT("settings.dailyOptional"))));
  el('small',body,uiLiveText(()=>uiReadText(i18nT("settings.dailyConnectHelp"))));
  if(actions.connectDailyNotes)button(body,uiLiveText(()=>uiReadText(i18nT("settings.connectDaily"))),()=>run(async()=>{await actions.connectDailyNotes!();renderSettingsPanel(host,actions,section,selectedType);}));
  button(body,uiLiveText(()=>uiReadText(i18nT("settings.skipDaily"))),()=>update(s=>{s.dailyNotes='disabled';}));
  number(uiLiveText(()=>i18nT("settings.firstHour")),s.calendar.startHour,0,23,(s,v)=>{s.calendar.startHour=v;s.calendar.endHour=Math.max(s.calendar.endHour,v+1);});
  number(uiLiveText(()=>i18nT("settings.endHour")),s.calendar.endHour,s.calendar.startHour+1,24,(s,v)=>{s.calendar.endHour=v;});
  number(uiLiveText(()=>i18nT("settings.hourHeight")),s.calendar.hourHeight,24,72,(s,v)=>{s.calendar.hourHeight=v;});
  el('p',body,uiLiveText(()=>uiReadText(i18nT("settings.hoursHelp"))),'lp-muted');
  button(body,uiLiveText(()=>uiReadText(i18nT("settings.fullDay"))),()=>update(s=>{s.calendar.startHour=0;s.calendar.endHour=24;}));
  toggle(uiLiveText(()=>i18nT("settings.sidebarStartup")),s.sidebar.enabled,(s,v)=>{s.sidebar.enabled=v;});
  toggle(uiLiveText(()=>i18nT("settings.sidebarFollow")),s.sidebar.follow,(s,v)=>{s.sidebar.follow=v;});
  const side=select(body,uiLiveText(()=>uiReadText(i18nT("settings.sidebarSide"))),[{id:'left',title:i18nMessage("settings.left")},{id:'right',title:i18nMessage("settings.right")}],s.sidebar.side);side.addEventListener('change',()=>update(s=>{s.sidebar.side=side.value as 'left'|'right';}));
  button(body,uiLiveText(()=>uiReadText(i18nT("commands.openCalendar"))),()=>run(actions.openCalendar));
  button(body,uiLiveText(()=>uiReadText(i18nT("settings.resetCalendar"))),()=>update(s=>{s.calendar=defaultSettings().calendar;s.sidebar=defaultSettings().sidebar;}));
 }else if(section==='areas'){
  renderAreaSettings(body,s.areas,edit=>update(next=>edit(next.areas)),error,actions.openArea,run);
 }else if(section==='daily'){
  const panel=el('div',body),forms=new Forms(panel,actions.store,undefined,()=>actions.get().areas);
  button(body,uiLiveText(()=>uiReadText(i18nT("habits.add"))),()=>forms.habit(today()));
  for(const kind of ['morning','evening'] as const)button(body,uiLiveText(()=>uiReadText(kind==='morning'?i18nT("routines.addMorning"):i18nT("routines.addEvening"))),()=>forms.routineItems(today(),kind,actions.store.all('definition').find(d=>d.type===kind)));
  button(body,uiLiveText(()=>uiReadText(i18nT("workouts.addWorkoutProgram"))),()=>forms.definition(today(),'workout'));
  const definitions=el('div',body);const refresh=()=>{definitions.replaceChildren();for(const def of actions.store.all('definition'))button(definitions,uiLiveText(()=>uiReadText(i18nT("common.editNamed",{p0:def.versions.at(-1)!.title}))),()=>forms.definitionVersion(today(),def));};refresh();subscriptions.set(host,actions.store.subscribe(refresh));
  el('p',body,uiLiveText(()=>uiReadText(i18nT("lists.versionsHelp"))),'lp-muted');
 }else if(section==='appearance'){
  if(actions.headers)subscriptions.set(host,renderHeaderCollection(el('div',body),actions.headers));
  toggle(uiLiveText(()=>i18nT("appearance.coverStyles")),s.decoration.enabled,(s,v)=>{s.decoration.enabled=v;});
  el('p',body,uiLiveText(()=>uiReadText(i18nT("appearance.staticHelp"))),'lp-muted');
  const kind=select(body,uiLiveText(()=>uiReadText(i18nT("appearance.period"))),PERIOD_TYPES.map(id=>({id,title:PERIOD_TITLES[id]})),selectedType);kind.addEventListener('change',()=>renderSettingsPanel(host,actions,section,kind.value as PeriodType));
  const mode=select(body,uiLiveText(()=>uiReadText(i18nT("appearance.headerSelection"))),[{id:'auto',title:i18nMessage("appearance.automaticByDate")},{id:'fixed',title:i18nMessage("appearance.fixedForPeriod")}],s.decoration.modes?.[selectedType]??'auto');mode.addEventListener('change',()=>update(s=>{s.decoration.modes={...s.decoration.modes,[selectedType]:mode.value as 'auto'|'fixed'};}));
  const cover=select(body,uiLiveText(()=>uiReadText(i18nT("appearance.periodNotesStyle"))),availablePresets(s.decoration.collection,s.decoration.covers),s.decoration.defaults[selectedType].preset);cover.addEventListener('change',()=>update(s=>{s.decoration.defaults[selectedType].preset=cover.value as NoteStyle['preset'];s.decoration.defaults[selectedType].bannerPath='';}));
  const font=select(body,uiLiveText(()=>uiReadText(i18nT("appearance.periodFont"))),FONT_OPTIONS,s.decoration.defaults[selectedType].font);font.addEventListener('change',()=>update(s=>{s.decoration.defaults[selectedType].font=font.value as NoteStyle['font'];}));
  const custom=field(body,uiLiveText(()=>uiReadText(i18nT("appearance.periodCustomFont"))),s.decoration.defaults[selectedType].customFont);custom.addEventListener('change',()=>{if(custom.value.length>80||!/^[\p{L}\p{N} _-]*$/u.test(custom.value)){uiSetText(error,uiLiveText(()=>uiReadText(i18nT("appearance.enterFontName"))));return;}update(s=>{s.decoration.defaults[selectedType].customFont=custom.value.trim();});});
  el('small',body,uiLiveText(()=>uiReadText(i18nT("appearance.selectionHelp"))));
  el('h4',body,uiLiveText(()=>uiReadText(i18nT("appearance.customCovers"))));el('small',body,uiLiveText(()=>uiReadText(i18nT("appearance.addCoverHelp"))));
  for(const c of s.decoration.covers??[]){const row=el('div',body,undefined,'lp-setting-row');el('span',row,uiLiveText(()=>uiReadText(c.title+' · '+c.path)));button(row,uiLiveText(()=>uiReadText(i18nT("appearance.removeCover"))),()=>update(s=>{s.decoration.covers=s.decoration.covers?.filter(v=>v.id!==c.id);}));}
  const name=field(body,uiLiveText(()=>uiReadText(i18nT("appearance.coverName"))),''),path=field(body,uiLiveText(()=>uiReadText(i18nT("appearance.coverPath"))),'');
  const season=select(body,uiLiveText(()=>uiReadText(i18nT("appearance.coverSeason"))),[{id:'any',title:i18nMessage("appearance.anySeason")},{id:'spring',title:i18nMessage("season.spring")},{id:'summer',title:i18nMessage("season.summer")},{id:'autumn',title:i18nMessage("season.autumn")},{id:'winter',title:i18nMessage("season.winter")}],'any');
  const daypart=select(body,uiLiveText(()=>uiReadText(i18nT("appearance.coverDaypart"))),[{id:'any',title:i18nMessage("appearance.anyDaypart")},{id:'morning',title:i18nMessage("routines.morning")},{id:'day',title:i18nMessage("period.day")},{id:'evening',title:i18nMessage("routines.evening")},{id:'night',title:i18nMessage("daypart.night")}],'any');
  button(body,uiLiveText(()=>uiReadText(i18nT("appearance.addCover"))),()=>{if(!name.value.trim()||name.value.length>120||!localImagePath(path.value.trim())){uiSetText(error,uiLiveText(()=>i18nT("appearance.invalidCover")));return;}update(s=>{s.decoration.covers=[...(s.decoration.covers??[]),{id:crypto.randomUUID(),title:name.value.trim(),path:path.value.trim(),season:season.value as UserCover['season'],daypart:daypart.value as UserCover['daypart']}];});});
   const theme=select(body,uiLiveText(()=>uiReadText(i18nT("appearance.interfaceStyle"))),[{id:'concept',title:i18nMessage("appearance.originalDesign")},{id:'obsidian',title:i18nMessage("appearance.obsidianTheme")}],s.theme);theme.addEventListener('change',()=>update(s=>{s.theme=theme.value as PlannerSettings['theme'];}));
  number(uiLiveText(()=>i18nT("appearance.maxWidth")),s.width,720,2000,(s,v)=>{s.width=v;});
  const accent=field(body,uiLiveText(()=>uiReadText(i18nT("appearance.accent"))),s.accent,'color');accent.addEventListener('change',()=>update(s=>{s.accent=accent.value;}));
  const bg=field(body,uiLiveText(()=>uiReadText(i18nT("appearance.widgetBackground"))),s.background||'#ffffff','color');bg.addEventListener('change',()=>update(s=>{s.background=bg.value;}));
  button(body,uiLiveText(()=>uiReadText(i18nT("appearance.useThemeBackground"))),()=>update(s=>{s.background='';}));
  button(body,uiLiveText(()=>uiReadText(i18nT("appearance.reset"))),()=>update(s=>{s.theme=defaultSettings().theme;s.accent=defaultSettings().accent;s.background='';s.width=1400;s.density='compact';s.decoration=defaultSettings().decoration;}));
 }else{
  el('p',body,uiLiveText(()=>uiReadText(i18nT("export.locationHelp"))),'lp-muted');
  el('p',body,uiLiveText(()=>uiReadText(i18nT("export.notFullBackup"))),'lp-muted');
  button(body,uiLiveText(()=>uiReadText(i18nT("commands.exportData"))),()=>run(actions.export));button(body,uiLiveText(()=>uiReadText(i18nT("recovery.restoreRecord"))),()=>run(actions.recover));
  el('p',body,uiLiveText(()=>uiReadText(i18nT("export.recoveryHelp"))),'lp-muted');
 }
}
