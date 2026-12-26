import {printDialog} from './day-print';
import {displayNumber,refreshLocalized} from '../i18n';
import {weekdayLabels} from '../i18n';
import {localizedError as i18nError} from '../i18n';
import {displayPeriod} from '../i18n';
import {displayDate as formatDate} from '../i18n';
import {currentLocale} from '../i18n';
import {setText as i18nText} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setText as uiSetText,setAttribute as uiSetAttr,setProperty as uiSetProperty} from '../i18n';
import {t as i18nT,message as i18nMessage,setAttribute as i18nAttribute} from '../i18n';
import {trackPlannerChrome} from './planner-chrome';
import {ActivitySelections} from '../activity-statistics';
import {renderActivityStatistics} from './activity-statistics';
import {canonicalModule,canonicalLayout} from './modules';
import {claimStatistics} from './statistics-owner';
import type {HeaderCollection} from '../headers/collection';
import {StatisticsDay} from '../statistics-day';
import {bindCalendarViewport,type CalendarViewportState} from './calendar-viewport';
import {watchHeaderClock} from './header-clock-watch';
import {enabledAreas,areaById,areaStatisticsView} from '../areas';
import {preserveViewport} from './stability';
import {setIcon} from 'obsidian';
import {resolveNoteAppearance,resetAutomaticHeader,noteStyle,styleKey,styleFont,styleCaption,styleAccent,periodAccent,randomStyle,availablePresets,STYLE_PRESETS,FONT_OPTIONS,type NoteStyle} from '../appearance';
import {defaultSettings,type PlannerSettings} from '../settings';
import {PlannerViewState} from '../view-state';
import {renderMiniCalendar} from './mini-calendar';
import {renderMonthCards} from './month-cards';
import {taskDisplay,renderTaskTitle,sortTasksByArea} from './task-display';

import {taskStateBefore} from '../task-history';
import {dailyTasks,ownPlanTasks,parentPlanTasks,planFor,nextPlan} from '../task-planning';
import {weeklyCalendarTasks} from '../weekly-calendar-tasks';
import {PERIOD_TITLES} from '../settings';
import {selectedTaskStatistics,statisticsLevels,type TaskStatistics} from '../task-statistics';
import {miniCalendarRange} from './mini-calendar';
import type {RecordKind,RecordOf,StoreChange,LifeArea} from '../model';
import {type CalendarEvent,type EventFields,type EventOccurrence,type Checkin,type Definition,type Period,type PeriodType,type PlannerRecord,type PlannerStore,type Task} from '../model';
import { adjacent, addDays, dates, period, today, weekday } from '../periods';
import { dailyAreaRatingId, base, changeTask, checkinId, dayRatingId, definitionAt, newCheckin, taskCategory, visibilityId } from '../domain';
import { dailyAreaRatingSeries, dailyAreaSummary, dayRatingSeries, summarize,observationWindow } from '../analytics';
import {detachedEl, button, el, field, formatPercent, section, select } from './elements';
import { Forms } from './forms';
import { renderKanban } from './kanban';
import {TASK_COLUMNS} from './kanban';
import {observeCompact,compactLayout} from './compact';
import {headerFocus} from './header-framing';
import {bindTouchRange} from './touch-range';
import {orderedDefinitions} from '../definition-order';
import type {TaskStatus} from '../model';
import { occurrences, overlapsPeriod,occurrenceFor } from '../recurrence';
import {projectEventTime} from '../event-time';
import type { WidgetModule } from './modules';
import { bindSelection, bindEventGesture } from './calendar-gestures';

export interface WidgetActions {
  headerCollection?:Pick<HeaderCollection,'state'|'subscribe'>;
  view?:PlannerViewState;
  saveSettings?:(settings:PlannerSettings)=>Promise<void>;
  savePrint?:(date:string,bytes:ArrayBuffer)=>Promise<string>;
  readPrintImage?:(file:string,builtin:boolean)=>Promise<ArrayBuffer>;
  resolveMedia?:(file:string,builtin:boolean)=>string|undefined;
  settings?:()=>PlannerSettings;
  openPeriod(type: PeriodType, date: string): Promise<void>;
  openNote(path: string): Promise<void>;
  openArea(id: string): Promise<void>;
  exportData(): Promise<void>;
  recover(): Promise<void>;
  issues(): string[];
}
const PERIOD_NAMES: Record<PeriodType,import('../i18n').TextSource> = {day:i18nMessage("period.day"),week:i18nMessage("period.week"),month:i18nMessage("period.month"),quarter:i18nMessage("period.quarter"),year:i18nMessage("period.year")};
const TASK_GROUPS = {today:i18nMessage("tasks.onDay"),overdue:i18nMessage("tasks.overdueDeadline"),past:i18nMessage("tasks.fromPastDays"),backlog:i18nMessage("tasks.noPlannedDay"),future:i18nMessage("tasks.plannedLater"),done:i18nMessage("tasks.done")};
const overlaps = (e: EventOccurrence, date: string) => overlapsPeriod(e,date,addDays(date,1));
const areaIcons:Record<string,string>={all:'layers',family:'heart',home:'house',work:'briefcase-business',study:'book-open',self:'user-round'};
function navigationIcon(parent:HTMLElement,name:string){const icon=el('span');icon.className='lp-navigation-icon';icon.dataset.icon=name;icon.setAttribute('aria-hidden','true');setIcon(icon,name);parent.prepend(icon);}

export class PlannerWidget {
  private content: HTMLElement;
  private panel: HTMLElement;
  private status: HTMLElement;
  private forms: Forms;
  private issuePanel:HTMLElement;
  private unsubscribe: () => void;
  private view:PlannerViewState;
  private unsubscribeView:()=>void;
  private calendarViewport?:CalendarViewportState;
  private monthSelected='';
  private statisticsDay:StatisticsDay;
  private activitySelections=new ActivitySelections();
  private taskStatsFilter='enabled';
  private statisticsOwner?:ReturnType<typeof claimStatistics>;
  private taskView: 'list'|'kanban' = 'list';
  private disposed = false;
  private areaStatsFilter='enabled';
  private ratingQueue:Promise<unknown>=Promise.resolve();
  private ratingBindings=new Map<string,()=>void>();
  private gestureCleanups: (()=>void)[] = [];
  private undoPanel: HTMLElement;
  private undo?: {record: CalendarEvent; version: number};
  private chrome:ReturnType<typeof trackPlannerChrome>;
  private observedToday=today();private clockCleanup:()=>void=()=>{};
  private compactCleanup:()=>void=()=>{};
  private kanbanStatus:TaskStatus='todo';
  private taskStatusQueue=new Map<string,Promise<unknown>>();
  constructor(private host: HTMLElement, private store: PlannerStore, private context: Period, private actions: WidgetActions, private module:WidgetModule='all') {
    this.module=canonicalModule(module);this.view=actions.view??new PlannerViewState();this.statisticsDay=new StatisticsDay(context,today());
    uiSetAttr(host,'lang',uiLiveText(()=>currentLocale()));host.classList.add('life-planner');host.dataset.module=this.module;this.chrome=trackPlannerChrome(host);
    this.compactCleanup=observeCompact(host);this.status=el('div',host,undefined,'lp-status');this.status.setAttribute('role','status');
    this.issuePanel=el('div',host,undefined,'lp-issues');this.undoPanel=el('div',host,undefined,'lp-undo-panel');this.panel=el('div',host);this.content=el('div',host);this.forms=new Forms(this.panel,store,(record,saved)=>{this.undo={record,version:saved.version};this.renderUndo();},()=>this.catalogue(),()=>this.settings.definitionOrder??{},async(type,ids)=>{const next=structuredClone(this.settings);next.definitionOrder={...next.definitionOrder,[type]:ids};await this.actions.saveSettings?.(next);});
    this.unsubscribe=store.subscribe(change=>this.recordsChanged(change));this.unsubscribeView=this.view.subscribe(()=>{if(this.renderedArea===this.view.area)this.replaceModules(['plans','task-stats','overview']);else this.render(true);});
    const doc=host.ownerDocument,win=doc.defaultView!;const refreshDay=()=>{if(!this.disposed&&!doc.hidden&&this.observedToday!==today())this.render(true);},timer=win.setInterval(refreshDay,60000),close=()=>this.destroy();win.addEventListener('focus',refreshDay);doc.addEventListener('visibilitychange',refreshDay);win.addEventListener('pagehide',close);this.clockCleanup=()=>{win.clearInterval(timer);win.removeEventListener('focus',refreshDay);doc.removeEventListener('visibilitychange',refreshDay);win.removeEventListener('pagehide',close);};if(this.module==='all'||this.module==='task-stats')this.statisticsOwner=claimStatistics(host,styleKey(context),()=>!this.disposed&&context.type!=='day'&&this.layout().includes('task-stats'),()=>{if(!this.disposed)this.render(true);},this.view);this.render();
  }
  destroy(){if(this.disposed)return;this.disposed=true;this.chrome.dispose();this.statisticsOwner?.release();this.clockCleanup();this.compactCleanup();this.forms.destroy();this.unsubscribe();this.unsubscribeView();for(const cleanup of this.gestureCleanups)cleanup();this.gestureCleanups=[];this.host.replaceChildren();}
  private renderUndo(){if(this.disposed)return;this.undoPanel.replaceChildren();if(!this.undo)return;const undo=this.undo;button(this.undoPanel,uiLiveText(()=>uiReadText(i18nT("common.undoDelete"))),()=>this.run(async()=>{await this.store.save({...undo.record,version:undo.version},undo.version);this.undo=undefined;this.renderUndo();}));}
  private run(action:()=>Promise<unknown>,quiet=true){
    this.status.classList.remove('lp-error');uiSetText(this.status,uiLiveText(()=>uiReadText(quiet?'':i18nT("common.working"))));
    void action().then(()=>{if(!this.disposed)this.status.textContent='';}).catch(e=>{if(!this.disposed){this.recordsChanged();uiSetText(this.status,uiLiveText(()=>uiReadText(e instanceof Error?e.message:String(e))));this.status.classList.add('lp-error');}});
  }
  private go(type:PeriodType,date:string){this.view.setDate(date);this.run(()=>this.actions.openPeriod(type,date));}
  private get settings(){return this.actions.settings?.()??defaultSettings();}
  private layout(){return canonicalLayout(this.settings.layouts[this.context.type]);}
  private get selectedArea(){return this.view.area;}
  private catalogue(){return this.settings.areas;}
  private area(id:string){return areaById(this.catalogue(),id);}
  private areas(){return this.selectedArea==='all'?enabledAreas(this.catalogue()):[this.area(this.selectedArea)];}
  private historyAreas(){const list=[...this.catalogue()];for(const kind of ['task','event','area-rating','daily-area-rating'] as const)for(const r of this.store.all(kind))if(r.areaId&&!list.some(a=>a.id===r.areaId))list.push({...this.area(r.areaId),title:'areaTitle' in r?r.areaTitle:this.area(r.areaId).title});return list;}
  private all<K extends RecordKind>(kind:K):RecordOf<K>[] {const records=this.store.all(kind);if(this.selectedArea==='all')return records;return records.filter(r=>'areaId' in r?r.areaId===this.selectedArea:!(['day-rating','definition','checkin'] as string[]).includes(kind));}
  private renderIssues(){this.issuePanel.replaceChildren();for(const issue of this.actions.issues())el('p',this.issuePanel,uiLiveText(()=>uiReadText(issue)),'lp-error');if(this.actions.issues().length)button(this.issuePanel,uiLiveText(()=>uiReadText(i18nT("recovery.title"))),()=>this.run(()=>this.actions.recover()));}
  private moduleCleanups=new Map<WidgetModule,(()=>void)[]>();
  private renderedArea='all';
  private recordsChanged(change?:StoreChange){
    if(this.disposed)return;
    this.renderIssues();
    if(!change){for(const binding of this.ratingBindings.values())binding();this.replaceModules(['calendar','tasks','plans','task-stats','overview','habits','morning','evening','workout','habit-stats','routine-stats','workout-stats','day-stats','area-stats']);return;}
    const names=new Set<WidgetModule>();
    for(const record of change.records){
      if(['day-rating','daily-area-rating','area-rating'].includes(record.kind)){for(const binding of this.ratingBindings.values())binding();for(const n of ['day-stats','area-stats','overview'] as const)names.add(n);}
      else if(record.kind==='task'){for(const n of ['tasks','plans','task-stats','overview','calendar'] as const)names.add(n);}
      else if(record.kind==='event')names.add('calendar');
      else if(record.kind==='visibility'){names.add('tasks');names.add('calendar');}
      else if(record.kind==='definition'||record.kind==='checkin'){
        const saved=this.store.get(record.id),type=saved?.kind==='definition'?saved.type:saved?.kind==='checkin'?saved.definitionType:undefined;
        if(type){names.add(type==='habit'?'habits':type);names.add(type==='habit'?'habit-stats':type==='workout'?'workout-stats':'routine-stats');names.add('overview');}
        else for(const n of ['habits','morning','evening','workout','habit-stats','routine-stats','workout-stats','overview'] as const)names.add(n);
      }
    }
    this.replaceModules([...names]);
  }
  private renderModule(name:WidgetModule,parent:HTMLElement){
    const root=this.content,target=detachedEl(root,'div'),start=this.gestureCleanups.length;this.content=target;
    try{
      if(name==='navigation')this.navigation();else if(name==='calendar')this.calendar();else if(name==='tasks')this.tasks();
      else if(name==='day-rating')this.dailyRating();else if(name==='area-ratings')this.areaRatings();
      else if(['habits','morning','evening','workout'].includes(name))this.checklists(name==='habits'?'habit':name as 'morning'|'evening'|'workout');
      else if(name.endsWith('-stats')||name==='overview')this.statisticModule(name);
      for(const node of [...target.children]){(node as HTMLElement).dataset.renderModule=name;parent.append(node);}
      this.moduleCleanups.set(name,this.gestureCleanups.slice(start));
    }finally{this.content=root;}
  }
  private replaceModules(names:WidgetModule[]){
    if(this.disposed)return;const restore=preserveViewport(this.host);
    for(const name of canonicalLayout(names)){
      const old=[...this.content.querySelectorAll<HTMLElement>(`[data-render-module="${name}"]`)];if(!old.length)continue;
      const scrolls=old.flatMap(node=>[...node.querySelectorAll<HTMLElement>('.lp-calendar-scroll,.lp-chart-scroll,.lp-kanban')]).map(n=>({className:n.className,left:n.scrollLeft,top:n.scrollTop}));
      const details=old.flatMap(node=>[...node.querySelectorAll<HTMLDetailsElement>('details')]).map(d=>({key:d.className+'|'+(d.querySelector('summary')?.textContent??'').replace(/\d+/g,''),open:d.open}));
      const cleanups=this.moduleCleanups.get(name)??[];for(const cleanup of cleanups)cleanup();this.gestureCleanups=this.gestureCleanups.filter(c=>!cleanups.includes(c));
      const target=detachedEl(this.content,'div');this.renderModule(name,target);
      for(const node of [...target.children])old[0].before(node);for(const node of old)node.remove();
      const remaining=[...details];for(const d of this.content.querySelectorAll<HTMLDetailsElement>(`[data-render-module="${name}"] details`)){const key=d.className+'|'+(d.querySelector('summary')?.textContent??'').replace(/\d+/g,'');const index=remaining.findIndex(v=>v.key===key);if(index>=0){d.open=remaining[index].open;remaining.splice(index,1);}}
      const fresh=[...this.content.querySelectorAll<HTMLElement>(`[data-render-module="${name}"] .lp-calendar-scroll,[data-render-module="${name}"] .lp-chart-scroll,[data-render-module="${name}"] .lp-kanban`)];for(let i=0;i<scrolls.length;i++){const node=fresh[i],before=scrolls[i];if(node?.className===before.className){node.scrollLeft=before.left;node.scrollTop=before.top;}}
    }
    restore();
  }
  render(keepNavigation=false){
    const restore=preserveViewport(this.host,false);this.renderedArea=this.view.area;this.observedToday=today();
    if(this.disposed)return;
    // Area filtering changes content and capsule selection, not the header image.
    const retained=keepNavigation?[...this.content.children].filter(n=>(n as HTMLElement).dataset.renderModule==='navigation'):[];
    const retainedCleanups=retained.length?this.moduleCleanups.get('navigation')??[]:[];
    for(const cleanup of this.gestureCleanups)if(!retainedCleanups.includes(cleanup))cleanup();this.gestureCleanups=[...retainedCleanups];this.moduleCleanups.clear();if(retained.length)this.moduleCleanups.set('navigation',retainedCleanups);this.ratingBindings.clear();
    for(const child of [...this.content.children])if(!retained.includes(child))child.remove();
    const general=['day-rating','habits','morning','evening','workout','day-stats','habit-stats','routine-stats','workout-stats'];
    this.host.hidden=this.module!=='all'&&(this.context.type==='day'&&['task-stats','plans'].includes(this.module)||!this.layout().includes(this.module)||(this.selectedArea!=='all'&&general.includes(this.module)));
    this.host.classList.toggle('lp-comfortable',this.settings.density==='comfortable');
    this.host.classList.toggle('lp-concept',this.settings.theme==='concept');this.chrome.concept(this.settings.theme==='concept');
    this.host.style.setProperty('--lp-accent',this.settings.accent);this.host.style.setProperty('--lp-background',this.settings.background);
    this.host.style.setProperty('--lp-note-width',this.settings.width+'px');
    this.host.closest<HTMLElement>('.lp-wide-note')?.style.setProperty('--lp-note-width',this.settings.width+'px');
    const skin=noteStyle(this.settings.decoration,this.context);this.host.dataset.style=skin.preset;this.host.style.setProperty('--lp-font',styleFont(skin));this.host.closest<HTMLElement>('.lp-wide-note')?.style.setProperty('--lp-note-font',styleFont(skin));
    const accent=styleAccent((this.settings.decoration.notes[styleKey(this.context)]??this.settings.decoration.defaults[this.context.type]).preset);if(accent)this.host.style.setProperty('--lp-accent',accent);
    this.host.closest<HTMLElement>('.lp-wide-note')?.style.setProperty('--lp-note-accent',accent||this.settings.accent);
    if(this.host.hidden)return;
    const active=(name:WidgetModule)=>this.layout().includes(name)&&(this.module==='all'||this.module===name)&&(name!=='task-stats'||this.statisticsOwner?.owns()!==false)&&(this.selectedArea==='all'||!general.includes(name));
    const root=this.content;
    this.renderIssues();
    const groups=new Map<string,HTMLElement>();
    const groupFor=(name:WidgetModule)=>['calendar','tasks'].includes(name)?(['agenda',i18nMessage("sections.calendarTasks")] as const):['plans','task-stats','overview'].includes(name)?(['results',i18nMessage("sections.taskResults")] as const):['day-rating','area-ratings','day-stats','area-stats'].includes(name)?(['ratings',i18nMessage("sections.ratingsAreas")] as const):['habits','morning','evening','habit-stats','routine-stats'].includes(name)?(['rhythm',i18nMessage("sections.habitsRoutines")] as const):['workout','workout-stats'].includes(name)?(['workouts',i18nMessage("sections.workouts")] as const):undefined;
    try{for(const name of this.layout()){
      if(!active(name)||this.context.type==='day'&&['task-stats','plans'].includes(name))continue;
      const group=groupFor(name);this.content=root;
      if(name==='navigation'&&retained.length){if(root.lastElementChild!==retained.at(-1))for(const node of retained)root.append(node);for(const b of root.querySelectorAll<HTMLElement>('.lp-sphere-tab'))b.setAttribute('aria-pressed',String(b.dataset.area===this.selectedArea));for(const b of root.querySelectorAll<HTMLElement>('.lp-week-strip [data-date]'))b.classList.toggle('is-today',b.dataset.date===today());if(this.context.type==='day'){root.querySelector('.lp-period h2')?.classList.toggle('is-today',this.context.start===today());const hint=root.querySelector('.lp-period-heading .lp-muted');if(hint)uiSetText(hint,uiLiveText(()=>uiReadText(this.context.start===today()?i18nT('calendar.weekdayToday',{p0:formatDate(this.context.start,{weekday:'long'})}):formatDate(this.context.start,{weekday:'long'}))));}continue;}
      if(this.module==='all'&&group){let target=groups.get(group[0]);if(!target){target=el('section',root,undefined,'lp-space lp-space-'+group[0]);target.dataset.space=group[0];el('h2',target,uiLiveText(()=>uiReadText(group[1])),'lp-space-title');groups.set(group[0],target);}this.content=target;}
      this.renderModule(name,this.content);
    }}finally{this.content=root;}
    restore();
  }
  private navigation(){
    const resolve=()=>resolveNoteAppearance(this.settings.decoration,this.context,new Date(),(file,builtin)=>!!this.actions.resolveMedia?.(file,builtin));
    const initial=resolve(),skin=initial.style;
    const header=el('div',this.content,undefined,'lp-header-layout');
    const saved=this.settings.decoration.notes[styleKey(this.context)],automatic=(!saved||saved.headerMode==='auto')&&(this.settings.decoration.modes?.[this.context.type]??'auto')==='auto';
    if(this.settings.decoration.enabled&&(initial.media||skin.preset!=='plain'||automatic)){
      const banner=el('div',header,undefined,'lp-note-banner'),img=el('img',banner),caption=el('small',header,'','lp-banner-caption');
      img.alt='';img.decoding='async';
      let active=true,generation=0,current='',currentUrl='',displayed=skin;
      const placeholder=el('span',banner,uiLiveText(()=>uiReadText(i18nT("headers.noCompatible"))),'lp-image-error');
      const message=()=>{const state=this.actions.headerCollection?.state;return state?.phase==='checking'?i18nT("headers.checkingCollection"):state?.phase==='downloading'?i18nT("headers.loadingCollection"):state?.phase==='error'?state.message:i18nT("headers.noCompatible");};
      const show=(next:ReturnType<typeof resolve>,url:string|undefined)=>{
        uiSetText(placeholder,uiLiveText(()=>uiReadText(message())));placeholder.setAttribute('role','status');
        displayed=next.style;current=url?(next.media?.file??''):'';currentUrl=url??'';caption.dataset.file=current;
        banner.style.setProperty('--lp-mobile-focus',headerFocus(displayed.preset,this.settings.mobileHeaderFocus)+'%');
        i18nText(caption,uiLiveText(()=>displayed.bannerPath?i18nT("headers.customCover"):this.settings.decoration.covers?.find(c=>displayed.preset===`user:${c.id}`)?.title??(next.media?styleCaption(displayed.preset):'')));
        img.hidden=!url;placeholder.hidden=!!url;banner.classList.toggle('lp-banner-error',!url);
        if(url){img.src=url;banner.setAttribute('role','button');banner.tabIndex=0;uiSetAttr(banner,'aria-label',uiLiveText(()=>uiReadText(i18nT("headers.openFull"))));}
        else{img.removeAttribute('src');banner.removeAttribute('role');banner.removeAttribute('tabindex');}
      };
      const urlFor=(next:ReturnType<typeof resolve>)=>next.media?this.actions.resolveMedia?.(next.media.file,next.media.builtin):undefined;
      show(initial,urlFor(initial));
      img.addEventListener('error',()=>{uiSetText(placeholder,uiLiveText(()=>uiReadText(i18nT("headers.fileUnavailable"))));current='';img.hidden=true;placeholder.hidden=false;banner.classList.add('lp-banner-error');banner.removeAttribute('role');banner.removeAttribute('tabindex');});
      const full=()=>{if(!compactLayout(this.host)||img.hidden)return;this.forms.custom(uiLiveText(()=>i18nT("headers.fullImage")),(parent,close)=>{el('h3',parent,uiLiveText(()=>uiReadText(styleCaption(displayed.preset)||i18nT("headers.fullImage"))));button(parent,uiLiveText(()=>uiReadText(i18nT("headers.closeFull"))),close,'lp-frame-close');const fullImage=el('img',parent);fullImage.src=img.src;i18nAttribute(fullImage,'alt',styleCaption(displayed.preset));},'frame');};
      banner.addEventListener('click',full);banner.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();full();}});
      const refresh=()=>{
        const next=resolve(),file=next.media?.file??'',url=urlFor(next),token=++generation;if(!file)uiSetText(placeholder,uiLiveText(()=>uiReadText(message())));if(file===current&&(url??'')===currentUrl)return;
        if(!url){show(next,undefined);return;}
        // Decode before swapping: old correct image remains until its successor
        // is ready. A late result cannot overwrite a newer clock/render.
        const pending=new Image();pending.src=url;
        void pending.decode().then(()=>{if(active&&token===generation)show(next,url);}).catch(()=>{if(active&&token===generation)show(next,undefined);});
      };
      const uncollection=this.actions.headerCollection?.subscribe(refresh);refresh();
      const unwatch=watchHeaderClock(refresh,banner);this.gestureCleanups.push(()=>{active=false;generation++;unwatch();uncollection?.();});
    }
    if(this.actions.saveSettings){const tools=el('div',header,undefined,'lp-style-tools');button(tools,uiLiveText(()=>uiReadText(i18nT("appearance.randomTheme"))),()=>this.randomizeStyle(),'lp-style-button lp-style-random');button(tools,uiLiveText(()=>uiReadText(i18nT("appearance.configureTheme"))),()=>this.changeStyle(),'lp-style-button');
      if(this.context.type==='day')button(tools,i18nMessage('print.go'),()=>this.forms.custom(i18nMessage('print.day'),
        (parent,close)=>this.forms.onClose(printDialog(parent,close,this.store,this.settings,this.context,this.actions)),'frame'),'lp-style-button lp-day-print');
    }
    const p=this.context,nav=el('nav',this.content,undefined,'lp-nav'),periods=el('div',nav,undefined,'lp-period-tabs');periods.setAttribute('role','group');uiSetAttr(periods,'aria-label',uiLiveText(()=>uiReadText(i18nT("navigation.notePeriod"))));
    for(const type of Object.keys(PERIOD_NAMES) as PeriodType[]){const date=this.view.dateFor(p,today()),color=periodAccent(type);const tab=button(periods,uiLiveText(()=>uiReadText(PERIOD_NAMES[type])),()=>this.go(type,date),`lp-tab lp-${type}${type===p.type?' is-active':''}`);tab.style.setProperty('--lp-period-color',color);tab.dataset.period=type;tab.setAttribute('aria-pressed',String(type===p.type));}
    const todayGroup=el('div',nav,undefined,'lp-today-group'),divider=el('span',todayGroup,undefined,'lp-nav-divider');divider.setAttribute('aria-hidden','true');const todayButton=button(todayGroup,uiLiveText(()=>uiReadText(i18nMessage("common.today"))),()=>this.go('day',today()),'lp-today-button');navigationIcon(todayButton,'calendar-check');

    const row=el('div',this.content,undefined,'lp-period');row.style.setProperty('--lp-period-color',periodAccent(p.type));row.dataset.period=p.type;
    const previous=adjacent(p,-1), next=adjacent(p,1);
    const prev=button(row,'',()=>this.go(p.type,this.view.adjacentDate(p,-1,today())),'lp-period-arrow');uiSetAttr(prev,'aria-label',uiLiveText(()=>uiReadText(i18nT("navigation.previousPeriod",{p0:displayPeriod(previous)}))));navigationIcon(prev,'chevron-left');
    const label=uiLiveText(()=>displayPeriod(p));
    const heading=el('div',row,undefined,'lp-period-heading');el('span',heading,uiLiveText(()=>uiReadText(PERIOD_NAMES[p.type])),'lp-eyebrow');const title=el('h2',heading,uiLiveText(()=>uiReadText(label)));if(p.type==='day'){this.markDate(title,p.start);el('div',heading,uiLiveText(()=>uiReadText(p.start===today()?i18nT('calendar.weekdayToday',{p0:formatDate(p.start,{weekday:'long'})}):formatDate(p.start,{weekday:'long'}))),'lp-muted');}else if(p.type!=='year')el('div',heading,uiLiveText(()=>uiReadText(`${formatDate(p.start)} — ${formatDate(addDays(p.end,-1))}`)),'lp-muted');
    const forward=button(row,'',()=>this.go(p.type,this.view.adjacentDate(p,1,today())),'lp-period-arrow');uiSetAttr(forward,'aria-label',uiLiveText(()=>uiReadText(i18nT("navigation.nextPeriod",{p0:displayPeriod(next)}))));navigationIcon(forward,'chevron-right');
    const links=el('div',this.content,undefined,'lp-links');
    links.setAttribute('role','group');i18nAttribute(links,'aria-label',i18nMessage("areas.title"));
    const all=button(links,'',()=>this.view.setArea('all'),'lp-sphere-tab');navigationIcon(all,areaIcons.all);el('span',all,uiLiveText(()=>uiReadText(i18nMessage("common.all"))));all.dataset.area='all';all.setAttribute('aria-pressed',String(this.selectedArea==='all'));
    for(const area of enabledAreas(this.catalogue())){const b=button(links,'',()=>this.view.setArea(area.id),'lp-sphere-tab');navigationIcon(b,area.icon);el('span',b,uiLiveText(()=>uiReadText(area.title)));b.style.setProperty('--lp-area',area.color);b.dataset.area=area.id;b.setAttribute('aria-pressed',String(this.selectedArea===area.id));}
    if(p.type==='day'||p.type==='week'){
      const week=period('week',p.start), strip=el('div',this.content,undefined,'lp-week-strip');
      for(const d of dates(week.start,week.end)){const b=button(strip,uiLiveText(()=>uiReadText(formatDate(d,{weekday:'short',day:'2-digit',month:'2-digit'}))),()=>this.go('day',d));b.dataset.date=d;this.markDate(b,d);}
    }
  }
  private randomizeStyle(){
    const next=structuredClone(this.settings);next.decoration.enabled=true;
    next.decoration.notes[styleKey(this.context)]=randomStyle(resolveNoteAppearance(this.settings.decoration,this.context,new Date(),(file,builtin)=>!!this.actions.resolveMedia?.(file,builtin)).style,next.decoration.collection,Math.random,next.decoration.covers,new Date(),this.context,(file,builtin)=>!!this.actions.resolveMedia?.(file,builtin));
    this.run(async()=>this.actions.saveSettings!(next));
  }
  private changeStyle(){
    this.forms.custom(uiLiveText(()=>i18nT("appearance.noteStyle")),(parent,close)=>{const form=el('div',parent,undefined,'lp-form lp-style-form');form.setAttribute('role','dialog');uiSetAttr(form,'aria-label',uiLiveText(()=>uiReadText(i18nT("appearance.noteStyle"))));el('h3',form,uiLiveText(()=>uiReadText(i18nT("appearance.noteStyle"))));
    const saved=this.settings.decoration.notes[styleKey(this.context)],s=saved&&saved.headerMode!=='auto'?saved:(this.settings.decoration.modes?.[this.context.type]==='fixed'?noteStyle(this.settings.decoration,this.context):resolveNoteAppearance(this.settings.decoration,this.context,new Date(),(file,builtin)=>!!this.actions.resolveMedia?.(file,builtin)).style),collectionGroup=el('div',form,undefined,'lp-theme-collection');collectionGroup.setAttribute('role','group');uiSetAttr(collectionGroup,'aria-label',uiLiveText(()=>uiReadText(i18nT("appearance.themeCollection"))));
    let collection=this.settings.decoration.collection;
    const all=button(collectionGroup,uiLiveText(()=>uiReadText(i18nT("appearance.allThemes"))),()=>setCollection('all'),'lp-theme-collection-button'),strict=button(collectionGroup,uiLiveText(()=>uiReadText(i18nT("appearance.calmThemes"))),()=>setCollection('strict'),'lp-theme-collection-button');
    const covers=this.settings.decoration.covers??[],preset=select(form,uiLiveText(()=>uiReadText(i18nMessage("settings.appearance"))),availablePresets(collection,covers),s.preset),font=select(form,uiLiveText(()=>uiReadText(i18nT("appearance.font"))),FONT_OPTIONS,s.font);
    const selectedPreset=():NoteStyle['preset']=>preset.value==='saved-cover'?s.preset:preset.value as NoteStyle['preset'];
    const focus=field(form,uiLiveText(()=>uiReadText(i18nT("appearance.mobileCrop"))),String(headerFocus(s.preset,this.settings.mobileHeaderFocus)),'range');focus.min='0';focus.max='100';focus.step='1';focus.classList.add('lp-header-focus-range');preset.addEventListener('change',()=>{focus.value=String(headerFocus(selectedPreset(),this.settings.mobileHeaderFocus));});el('small',form,uiLiveText(()=>uiReadText(i18nT("appearance.cropHelp"))));
    let focusStart=focus.value;this.forms.onClose(bindTouchRange(focus,()=>{focusStart=focus.value;},()=>{focus.value=focusStart;}));
    if(s.bannerPath){const option=el('option',preset,uiLiveText(()=>uiReadText(i18nT("appearance.savedCustom"))));option.value='saved-cover';preset.value='saved-cover';}else if(s.preset==='plain'){preset.value=this.settings.decoration.defaults[this.context.type].preset;if(!preset.value)preset.selectedIndex=0;}else if(![...preset.options].some(o=>o.value===s.preset)){const option=el('option',preset,uiLiveText(()=>uiReadText(STYLE_PRESETS.find(p=>p.id===s.preset)?.title??i18nT("appearance.savedStyle"))));option.value=s.preset;preset.value=s.preset;}
    function setCollection(value:typeof collection){collection=value;const chosen=preset.value,items=availablePresets(value,covers);preset.replaceChildren();for(const item of items){const option=el('option',preset,uiLiveText(()=>uiReadText(item.title)));option.value=item.id;}if(chosen==='saved-cover'&&s.bannerPath){const option=el('option',preset,uiLiveText(()=>uiReadText(i18nT("appearance.savedCustom"))));option.value=chosen;}else if(!items.some(item=>item.id===chosen)&&chosen===s.preset){const option=el('option',preset,uiLiveText(()=>uiReadText(i18nT("appearance.savedStyle"))));option.value=chosen;}preset.value=[...preset.options].some(item=>item.value===chosen)?chosen:items[0].id;all.setAttribute('aria-pressed',String(value==='all'));strict.setAttribute('aria-pressed',String(value==='strict'));}
    setCollection(collection);
    el('small',form,uiLiveText(()=>uiReadText(i18nT("appearance.customHelp"))));el('p',form,'','lp-error');
    let headerEdited=false;preset.addEventListener('change',()=>{headerEdited=true;});
    button(form,uiLiveText(()=>uiReadText(i18nT("common.apply"))),()=>{const next=structuredClone(this.settings);next.decoration.enabled=true;next.decoration.collection=collection;next.mobileHeaderFocus={...next.mobileHeaderFocus,[selectedPreset()]:Number(focus.value)};next.decoration.notes[styleKey(this.context)]={preset:selectedPreset(),font:font.value as NoteStyle['font'],customFont:font.value===s.font?s.customFont:'',bannerPath:preset.value==='saved-cover'?s.bannerPath:'',motion:false,...(!headerEdited&&(!this.settings.decoration.notes[styleKey(this.context)]||this.settings.decoration.notes[styleKey(this.context)].headerMode==='auto')&&(this.settings.decoration.modes?.[this.context.type]??'auto')==='auto'?{headerMode:'auto' as const}:{})};this.run(async()=>{await this.actions.saveSettings!(next);close();});});
    button(form,uiLiveText(()=>uiReadText(i18nT("appearance.resetAuto"))),()=>this.run(async()=>{const next=structuredClone(this.settings);resetAutomaticHeader(next.decoration,this.context);next.decoration.modes={...next.decoration.modes,[this.context.type]:'auto'};await this.actions.saveSettings!(next);close();}));
    button(form,uiLiveText(()=>uiReadText(i18nT("appearance.periodDefault"))),()=>this.run(async()=>{const next=structuredClone(this.settings);delete next.decoration.notes[styleKey(this.context)];await this.actions.saveSettings!(next);close();}));button(form,uiLiveText(()=>uiReadText(i18nMessage("common.cancel"))),()=>close());});
  }
  private markDate(node:HTMLElement,date:string,selected=this.context.start){if(date===today())node.classList.add('is-today');if(date===selected)node.classList.add('is-selected');}
  private calendar(){
    const p=this.context;
    if(p.type==='quarter'||p.type==='year'){
      const s=section(this.content,uiLiveText(()=>uiReadText(i18nMessage("calendar.title")))),cards=el('div',s,undefined,'lp-mini-months');
      this.gestureCleanups.push(renderMonthCards(cards,p.start,p.end,(type,date)=>this.go(type,date),this.view.dateFor(p,today())));
      return;
    }
    const s=section(this.content,uiLiveText(()=>uiReadText(i18nMessage("calendar.title"))));button(s,uiLiveText(()=>uiReadText(i18nT("events.add"))),()=>this.forms.event(this.view.dateFor(p,today()),undefined,'10:00',undefined,this.selectedArea==='all'?undefined:{areaId:this.selectedArea}), 'lp-primary');
    let projected: EventOccurrence[];
    try { projected=occurrences(this.all('event'),p.start,p.end,'Europe/Moscow'); }
    catch(error){el('p',s,uiLiveText(()=>uiReadText(error instanceof Error?error.message:String(error))),'lp-error');return;}
    if(p.type==='month'){this.monthCalendar(s,p,projected);return;}
    const hours=this.settings.calendar,startMinute=hours.startHour*60,endMinute=hours.endHour*60,height=hours.hourHeight;
    const range=dates(p.start,p.end);const scroller=el('div',s,undefined,'lp-calendar-scroll');scroller.setAttribute('tabindex','0');uiSetAttr(scroller,'aria-label',uiLiveText(()=>uiReadText(i18nT("calendar.scrollHelp"))));
    const grid=el('div',scroller,undefined,`lp-calendar-grid ${p.type==='week'?'lp-seven':''}`);
    const axis=el('div',grid,undefined,'lp-time-axis');el('div',axis,uiLiveText(()=>uiReadText(i18nMessage("common.time"))),'lp-axis-heading');const ticks=el('div',axis,undefined,'lp-axis-hours');ticks.style.height=((hours.endHour-hours.startHour)*height)+'px';for(let h=hours.startHour;h<=hours.endHour;h++){const tick=el('span',ticks,uiLiveText(()=>uiReadText(`${String(h).padStart(2,'0')}:00`)));tick.style.top=`${(h-hours.startHour)*height}px`;if(h===hours.endHour)tick.className='lp-axis-end';}
    for(const date of range){
      const column=el('div',grid,undefined,'lp-day-column');column.dataset.date=date;const day=button(column,'',()=>this.go('day',date),'lp-day-heading'),caption=el('span',day);uiSetText(caption,uiLiveText(()=>formatDate(date)));this.markDate(day,date,this.view.dateFor(p,today()));
      const timeline=el('div',column,undefined,'lp-timeline');timeline.dataset.date=date;timeline.dataset.startMinute=String(startMinute);timeline.dataset.endMinute=String(endMinute);timeline.dataset.hourHeight=String(height);timeline.style.height=((hours.endHour-hours.startHour)*height)+'px';this.gestureCleanups.push(bindSelection(timeline,date,fields=>this.forms.event(date,undefined,fields.start.slice(11,16),undefined,{...fields,...(this.selectedArea==='all'?{}:{areaId:this.selectedArea})})));
      for(let h=hours.startHour;h<hours.endHour;h++){const slot=button(timeline,'',()=>this.forms.event(date,undefined,`${String(h).padStart(2,'0')}:00`,undefined,this.selectedArea==='all'?undefined:{areaId:this.selectedArea}),'lp-hour');slot.style.top=`${(h-hours.startHour)*height}px`;slot.style.height=height+'px';slot.style.minHeight=height+'px';uiSetAttr(slot,'aria-label',uiLiveText(()=>uiReadText(i18nT("events.createAt",{p0:formatDate(date),p1:h}))));}
      const events=projected.filter(e=>!e.allDay&&overlaps(e,date));
      const lanes: number[]=[];
      const placed=events.map(event=>{const minutes=(stamp:string)=>stamp.slice(0,10)<date?0:stamp.slice(0,10)>date?1440:Number(stamp.slice(11,13))*60+Number(stamp.slice(14,16));const start=minutes(event.start), end=minutes(event.end);let lane=lanes.findIndex(n=>n<=start);if(lane<0)lane=lanes.length;lanes[lane]=end;return{event,start,end,lane};});
      for(const{event,start,end,lane}of placed.filter(e=>e.end>startMinute&&e.start<endMinute)){const b=button(timeline,'',()=>this.editOccurrence(event),'lp-event');b.dataset.occurrenceKey=event.key;b.style.top=`${(Math.max(start,startMinute)-startMinute)*height/60}px`;b.style.height=`${Math.max(18,(Math.min(end,endMinute)-Math.max(start,startMinute))*height/60)}px`;b.classList.toggle('lp-event-short',(Math.min(end,endMinute)-Math.max(start,startMinute))*height/60<32);b.classList.toggle('lp-event-continues',end>endMinute||start<startMinute);b.style.setProperty('--lp-area',this.area(event.areaId)?.color??'var(--lp-accent)');b.style.left=`calc(100% * ${lane}/${lanes.length})`;b.style.width=`calc(100% / ${lanes.length})`;uiSetAttr(b,'aria-label',uiLiveText(()=>uiReadText(`${event.title} · ${event.start.slice(11,16)}–${event.end.slice(11,16)}`)));uiSetProperty(b,"title",uiLiveText(()=>uiReadText(`${event.title} · ${this.area(event.areaId).title} · ${event.timezone}`)));el('strong',b,uiLiveText(()=>uiReadText(event.title+(!this.area(event.areaId).enabled?' · '+this.area(event.areaId).title:''))),'lp-event-title');el('span',b,uiLiveText(()=>uiReadText(`${event.start.slice(11,16)}–${event.end.slice(11,16)}`)),'lp-event-time');const resize=el('span',b,undefined,'lp-resize-handle');resize.setAttribute('aria-hidden','true');uiSetProperty(resize,"title",uiLiveText(()=>uiReadText(i18nT("events.resizeHelp"))));this.gestureCleanups.push(bindEventGesture(b,event,grid,fields=>this.editOccurrence(event,fields),error=>{uiSetText(this.status,uiLiveText(()=>uiReadText(String(error))));this.status.classList.add('lp-error');}));}
    }
    scroller.scrollTop=0;
    const scope=(tasks:Task[])=>sortTasksByArea(tasks.filter(t=>this.selectedArea==='all'||t.areaId===this.selectedArea),this.catalogue());
    const weekTasks=p.type==='week'?weeklyCalendarTasks(this.store.all('task'),p,today()):undefined;
    const hidden=this.all('visibility').filter(v=>v.hidden);
    const dayTasks=(date:string)=>scope(weekTasks?.byDay.get(date)??[]).filter(t=>!hidden.some(v=>v.taskId===t.id&&v.noteDate===date));
    const weekPlans=scope(weekTasks?.undated??[]),allDay=projected.filter(e=>e.allDay&&range.some(date=>overlaps(e,date)));
    if(allDay.length||range.some(date=>dayTasks(date).length)||weekPlans.length){
      grid.classList.add('has-untimed');el('span',axis,uiLiveText(()=>uiReadText(i18nMessage("calendar.untimed"))),'lp-untimed-axis');
      for(const date of range){const column=grid.querySelector<HTMLElement>(`.lp-day-column[data-date="${date}"]`)!,col=el('div',column,undefined,'lp-untimed-day');col.dataset.date=date;uiSetAttr(col,'aria-label',uiLiveText(()=>uiReadText(i18nT("calendar.untimedDate",{p0:formatDate(date)}))));
        for(const event of allDay.filter(e=>overlaps(e,date))){const b=button(col,uiLiveText(()=>uiReadText(event.title+(!this.area(event.areaId).enabled?' · '+this.area(event.areaId).title:''))),()=>this.editOccurrence(event));b.dataset.occurrenceKey=event.key;uiSetProperty(b,"title",uiLiveText(()=>uiReadText(event.title)));b.style.setProperty('--lp-area',this.area(event.areaId).color);}
        for(const task of dayTasks(date))this.calendarTask(col,task,date);
      }
      if(weekPlans.length){const plans=el('div',grid,undefined,'lp-untimed-week'),body=el('div',plans,undefined,'lp-untimed-week-body');el('strong',body,uiLiveText(()=>uiReadText(i18nT("tasks.weekNoDay"))));for(const task of weekPlans)this.calendarTask(body,task);const fit=()=>plans.style.setProperty('--lp-calendar-visible-width',scroller.clientWidth+'px'),observer=new ResizeObserver(fit);observer.observe(scroller);fit();this.gestureCleanups.push(()=>observer.disconnect());}
    }
    if(p.type==='week'){
      const key=styleKey(p);if(this.calendarViewport?.key!==key)this.calendarViewport={key};
      const anchor=range.includes(today())?today():this.view.dateFor(p,today());
      this.gestureCleanups.push(bindCalendarViewport(scroller,this.calendarViewport,range.includes(anchor)?anchor:p.start));
    }
    const minutes=(stamp:string,date:string)=>stamp.slice(0,10)<date?0:stamp.slice(0,10)>date?1440:Number(stamp.slice(11,13))*60+Number(stamp.slice(14,16));
    const outside=projected.filter(e=>!e.allDay&&range.some(date=>overlaps(e,date)&&(minutes(e.start,date)<startMinute||minutes(e.end,date)>endMinute)));
    if(outside.length){const list=el('div',s,undefined,'lp-outside-hours');el('strong',list,uiLiveText(()=>uiReadText(i18nT("calendar.outsideHours"))));for(const e of outside)button(list,uiLiveText(()=>uiReadText(e.start.slice(11,16)+'–'+e.end.slice(11,16)+' '+e.title+(!this.area(e.areaId).enabled?' · '+this.area(e.areaId).title:''))),()=>this.editOccurrence(e));}
    if(p.type==='day')this.taskShortcut(s,p.start);
  }
  private calendarTask(parent:HTMLElement,task:Task,date?:string){
    const row=el('div',parent,undefined,'lp-calendar-task'+(task.status==='done'?' is-complete':''));row.dataset.taskId=task.id;row.style.setProperty('--lp-area',this.area(task.areaId).color);
    const hit=el('label',row,undefined,'lp-calendar-task-check'),checkbox=el('input',hit);checkbox.type='checkbox';checkbox.checked=task.status==='done';uiSetAttr(checkbox,'aria-label',uiLiveText(()=>uiReadText(i18nT("tasks.completedNamed",{p0:task.title}))));checkbox.disabled=this.context.end<=today();
    checkbox.addEventListener('change',()=>{checkbox.disabled=true;this.run(async()=>{await this.commitTaskStatus(task.id,checkbox.checked?'done':'todo',date);if(checkbox.isConnected)this.replaceModules(['calendar']);});});
    const edit=button(row,uiLiveText(()=>uiReadText(task.title+(!this.area(task.areaId).enabled?' · '+this.area(task.areaId).title:''))),()=>{const current=this.store.get(task.id);if(current?.kind==='task'&&!current.archived)this.forms.task(date??this.view.dateFor(this.context,today()),current);});uiSetProperty(edit,"title",uiLiveText(()=>uiReadText(task.title+' · '+this.area(task.areaId).title)));uiSetAttr(edit,'aria-label',uiLiveText(()=>uiReadText(i18nT("tasks.editNamed",{p0:task.title}))));
  }
  private taskShortcut(parent:HTMLElement,date:string){
    const summary=el('div',parent,undefined,'lp-task-shortcut');summary.hidden=true;
    const scope=this.host.closest<HTMLElement>('.lp-wide-note')??this.host;
    const target=()=>[...scope.querySelectorAll<HTMLElement>('.lp-section[data-task-note]')].find(s=>s.dataset.taskNote===date&&!s.closest<HTMLElement>('.life-planner')?.hidden);
    const jump=button(summary,'',()=>{const list=target();if(!list)return;list.focus({preventScroll:true});list.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});},'lp-task-jump');
    navigationIcon(jump,'list-checks');const caption=el('span',jump),arrow=el('span',jump,undefined,'lp-navigation-icon');setIcon(arrow,'arrow-down');arrow.setAttribute('aria-hidden','true');
    const sync=()=>{
      const list=target(),count=list?.querySelectorAll('.lp-task-row,.lp-kanban-card').length??0;summary.hidden=!list||count===0;
      if(!list||!count)return;
      const below=!!(summary.compareDocumentPosition(list)&Node.DOCUMENT_POSITION_FOLLOWING),board=!!list.querySelector('.lp-kanban');
      const text=uiLiveText(()=>i18nT(board?(below?'tasks.jump.boardBelow':'tasks.jump.boardAbove'):(below?'tasks.jump.listBelow':'tasks.jump.listAbove'),{count}));if(caption.textContent!==uiReadText(text))uiSetText(caption,text);arrow.style.transform=below?'':'rotate(180deg)';
    };
    // Sibling Markdown widgets may mount later. Observe their displayed rows, not records.
    const observer=new MutationObserver(sync);observer.observe(scope,{childList:true,subtree:true});this.gestureCleanups.push(()=>observer.disconnect());sync();
  }
  private editOccurrence(occurrence:EventOccurrence,preset?:Partial<EventFields>){const record=this.store.get(occurrence.eventId);if(record?.kind!=='event')return;try{if(preset&&record.version!==occurrence.sourceVersion)throw i18nError(i18nMessage("events.changedDuringGesture"));const proposed=preset?.start&&preset.end?projectEventTime({...occurrence,...preset},occurrenceFor(record,occurrence.originalDate)?.timezone??record.timezone):preset;this.forms.event(occurrence.start.slice(0,10),record,'10:00',occurrence.originalDate,proposed);}catch(error){uiSetText(this.status,uiLiveText(()=>uiReadText(error instanceof Error?error.message:String(error))));this.status.classList.add('lp-error');}}
  private monthCalendar(parent:HTMLElement,p:Period,projected:EventOccurrence[]){
    this.compactMonth(parent,p,projected);
    const scroll=el('div',parent,undefined,'lp-month-scroll');scroll.setAttribute('tabindex','0');uiSetAttr(scroll,'aria-label',uiLiveText(()=>uiReadText(i18nT("calendar.monthWeekNumbers"))));
    const grid=el('div',scroll,undefined,'lp-month-grid');for(const d of ['№',...weekdayLabels()])el('span',grid,uiLiveText(()=>uiReadText(d)),'lp-muted');
    const range=miniCalendarRange(p.start);
    for(let start=range.start;start<range.end;start=addDays(start,7)){
      const week=period('week',start),w=button(grid,uiLiveText(()=>uiReadText(week.key.split('-W')[1])),()=>this.go('week',start),'lp-month-week');uiSetAttr(w,'aria-label',uiLiveText(()=>uiReadText(i18nT("calendar.weekNamed",{p0:week.key}))));
      for(const date of dates(start,addDays(start,7))){
        if(date<p.start||date>=p.end){el('div',grid,undefined,'lp-month-outside');continue;}
        const cell=el('div',grid,undefined,'lp-month-cell');cell.dataset.date=date;const day=button(cell,uiLiveText(()=>uiReadText(displayNumber(Number(date.slice(8))))),()=>this.go('day',date));this.markDate(day,date);
        const events=projected.filter(e=>e.featured===true&&overlaps(e,date));
        for(const event of events.slice(0,1)){const b=button(cell,uiLiveText(()=>uiReadText('★ '+event.title+(!this.area(event.areaId).enabled?' · '+this.area(event.areaId).title:''))),()=>this.editOccurrence(event),'lp-month-event');b.dataset.occurrenceKey=event.key;uiSetProperty(b,"title",uiLiveText(()=>uiReadText((event.allDay?i18nT("events.allDay"):event.start.slice(11,16))+' '+event.title+' · '+this.area(event.areaId).title)));b.style.setProperty('--lp-area',this.area(event.areaId).color);uiSetAttr(b,'aria-label',uiLiveText(()=>uiReadText(event.title)));}
        const tasks=this.tasksOn(date).filter(t=>t.featured===true&&(t.status==='done'?(t.completedDate??t.completedAt?.slice(0,10))===date:(t.plannedDate??t.planPeriod?.date??t.dueDate)===date));
        if(!events.length)for(const task of tasks.slice(0,1)){const b=button(cell,uiLiveText(()=>uiReadText('★ '+(task.status==='done'?'✓ ':'')+task.title)),()=>this.go('day',date),'lp-month-task lp-month-event');b.dataset.taskId=task.id;uiSetAttr(b,'aria-label',uiLiveText(()=>uiReadText(task.title)));uiSetProperty(b,"title",uiLiveText(()=>uiReadText(task.title)));}
        const count=events.length+tasks.length;if(count>1)button(cell,uiLiveText(()=>uiReadText(i18nT('calendar.moreFavorites',{count:count-1}))),()=>this.go('day',date),'lp-month-more');
      }
    }
  }
  private compactMonth(parent:HTMLElement,p:Period,projected:EventOccurrence[]){
    const box=el('div',parent,undefined,'lp-month-compact');
    if(this.monthSelected<p.start||this.monthSelected>=p.end)this.monthSelected=today()>=p.start&&today()<p.end?today():p.start;
    const monthTasks=(date:string)=>this.tasksOn(date).filter(t=>[t.plannedDate,t.dueDate,t.planPeriod?.type==='day'?t.planPeriod.date:undefined,t.status==='done'?t.completedDate??t.completedAt?.slice(0,10):undefined].includes(date));
    const choose=(date:string)=>{this.monthSelected=date;renderDetails();};
    const calendar=renderMiniCalendar(box,p.start,(type,date)=>{if(type==='day'&&date>=p.start&&date<p.end)choose(date);else this.go(type,date);},this.monthSelected);
    const details=el('section',box,undefined,'lp-month-details');uiSetAttr(details,'aria-label',uiLiveText(()=>uiReadText(i18nT("calendar.selectedDayEntries"))));
    for(const day of calendar.querySelectorAll<HTMLButtonElement>('.lp-mini-date')){
      const date=day.dataset.date!,events=projected.filter(e=>overlaps(e,date)),tasks=monthTasks(date);
      if(events.length||tasks.length){el('span',day,undefined,'lp-month-indicator');uiSetAttr(day,'aria-label',uiLiveText(()=>uiReadText(i18nT("calendar.dayCounts",{p0:formatDate(date),p1:events.length,p2:tasks.length}))));}
    }
    const renderDetails=()=>{
      const date=this.monthSelected;for(const b of calendar.querySelectorAll<HTMLElement>('.lp-mini-date')){const selected=b.dataset.date===date;b.classList.toggle('is-selected',selected);b.setAttribute('aria-pressed',String(selected));}
      details.replaceChildren();el('h4',details,uiLiveText(()=>uiReadText(formatDate(date))));button(details,uiLiveText(()=>uiReadText(i18nT("calendar.openDayAll"))),()=>this.go('day',date));
      const events=projected.filter(e=>overlaps(e,date)),tasks=monthTasks(date);
      if(!events.length&&!tasks.length)el('p',details,uiLiveText(()=>uiReadText(i18nT("calendar.dayEmpty"))),'lp-empty');
      for(const event of events){const b=button(details,'',()=>this.editOccurrence(event),'lp-month-detail');b.dataset.occurrenceKey=event.key;el('strong',b,uiLiveText(()=>uiReadText(event.title)));el('small',b,uiLiveText(()=>uiReadText((event.allDay?i18nT("calendar.untimed"):`${event.start.slice(11,16)}–${event.end.slice(11,16)}`)+' · '+this.area(event.areaId).title)));b.style.setProperty('--lp-area',this.area(event.areaId).color);}
      for(const task of tasks){const b=button(details,'',()=>{const latest=this.store.get(task.id);if(latest?.kind==='task')this.forms.task(date,latest);},'lp-month-detail');b.dataset.taskId=task.id;el('strong',b,uiLiveText(()=>uiReadText((task.status==='done'?'✓ ':'')+task.title)));el('small',b,uiLiveText(()=>uiReadText(i18nT("tasks.taskNamed",{p0:this.area(task.areaId).title}))));b.style.setProperty('--lp-area',this.area(task.areaId).color);}
    };renderDetails();
  }
  private tasksOn(date:string):Task[]{return sortTasksByArea(dailyTasks(this.store.all('task'),date,today()).filter(t=>this.selectedArea==='all'||t.areaId===this.selectedArea),this.catalogue());}
  private tasks(){
    const s=section(this.content,uiLiveText(()=>uiReadText(i18nMessage("tasks.title"))));s.dataset.taskNote=this.context.start;s.tabIndex=-1;const header=el('div',s,undefined,'lp-widget-header');header.append(s.querySelector('h3')!);const toolbar=el('div',header,undefined,'lp-actions lp-task-toolbar');button(toolbar,uiLiveText(()=>uiReadText(i18nT("tasks.add"))),()=>this.forms.task(this.view.dateFor(this.context,today()),undefined,this.selectedArea==='all'?undefined:this.selectedArea,undefined,planFor(this.context.type,this.context.start)),'lp-primary');
    for(const [mode,title]of [(['list',i18nMessage("tasks.list")] as const),(['kanban',i18nMessage("tasks.kanban")] as const)] as const){const tab=button(toolbar,uiLiveText(()=>uiReadText(title)),()=>{this.taskView=mode;this.replaceModules(['tasks']);});tab.setAttribute('aria-pressed',String(this.taskView===mode));}
    const filter=select(toolbar,uiLiveText(()=>uiReadText(i18nT("forms.area"))),[{id:'all',title:i18nMessage("areas.all")},...this.historyAreas().map(a=>({...a,title:a.enabled?a.title:i18nMessage('areas.disabledTitle',{title:a.title})}))],this.selectedArea);filter.addEventListener('change',()=>{this.view.setArea(filter.value);});
    const source=this.store.all('task'),date=this.context.start;
    if(source.some(t=>t.archived))button(toolbar,uiLiveText(()=>uiReadText(i18nT("tasks.archive"))),()=>this.forms.archivedTasks(date));
    this.parentContext(s);
    const tasks=sortTasksByArea(ownPlanTasks(source,this.context,today()).filter(t=>this.selectedArea==='all'||t.areaId===this.selectedArea),this.catalogue());
    if(this.taskView==='kanban'){this.gestureCleanups.push(renderKanban(s,tasks,(task,status)=>this.run(()=>this.commitTaskStatus(task.id,status)),task=>{const canonical=this.store.get(task.id);if(canonical?.kind==='task')this.forms.task(date,canonical);},this.context.type==='day'?date:undefined,task=>{const canonical=this.store.get(task.id);if(canonical?.kind==='task')this.forms.archive(date,canonical);},this.catalogue(),{root:this.host,selected:this.kanbanStatus,select:status=>{this.kanbanStatus=status;},menu:task=>this.taskMenu(task,date)}));return;}
    const hidden=this.all('visibility').filter(v=>v.hidden&&v.noteDate===date).map(v=>v.taskId);
    if(this.context.type!=='day'){for(const done of [false,true]){const own=tasks.filter(t=>(t.status==='done')===done);if(!own.length)continue;const group=el('section',s,undefined,'lp-task-group'+(done?' lp-completed-group':''));el('h4',group,uiLiveText(()=>uiReadText((done?i18nT("tasks.done"):i18nT("tasks.periodPlans"))+' · '+own.length)));for(const task of own)this.taskRow(group,task,date,false);}return;}
    for(const [category,title]of Object.entries(TASK_GROUPS)){
      const matches=tasks.filter(t=>taskCategory(t,date)===category&&!hidden.includes(t.id));if(!matches.length)continue;
      const group=category==='done'?el('section',s,undefined,'lp-task-group lp-completed-group'):el('details',s,undefined,'lp-task-group');if(group.tagName==='DETAILS')(group as HTMLDetailsElement).open=category!=='future';el(category==='done'?'h4':'summary',group,uiLiveText(()=>uiReadText(`${uiReadText(title)} · ${matches.length}`)));
      for(const task of matches)this.taskRow(group,task,date,category==='overdue'||category==='past');
    }
    if(!tasks.length)el('p',s,uiLiveText(()=>uiReadText(i18nT("tasks.emptyHelp"))),'lp-empty');
    if(hidden.length){const details=el('details',s);el('summary',details,uiLiveText(()=>uiReadText(i18nT("tasks.hiddenCount",{p0:hidden.length}))));for(const t of tasks.filter(t=>hidden.includes(t.id)))button(details,uiLiveText(()=>uiReadText(i18nT("common.restoreNamed",{p0:t.title}))),()=>this.hide(t,date,false));}
  }
  private splitTask(task:Task,target=nextPlan(task.planPeriod?.type??'day'),anchor=task.planPeriod?.date??this.context.start){if(target)this.forms.task(anchor,undefined,task.areaId,undefined,planFor(target,anchor),task);}
  private parentContext(parent:HTMLElement){
    const tasks=parentPlanTasks(this.store.all('task'),this.context,today()).filter(t=>this.selectedArea==='all'||t.areaId===this.selectedArea);if(!tasks.length)return;const panel=el('details',parent,undefined,'lp-parent-context');el('summary',panel,uiLiveText(()=>uiReadText(i18nT("tasks.parentPlanLevel",{p0:tasks.length}))));
    for(const t of tasks){const row=el('div',panel,undefined,'lp-parent-row');el('strong',row,uiLiveText(()=>uiReadText(t.title)));const area=this.area(t.areaId);if(area){const badge=el('span',row,uiLiveText(()=>uiReadText(area.title)),'lp-parent-area');badge.style.setProperty('--lp-area',area.color);}el('small',row,uiLiveText(()=>uiReadText(uiReadText(PERIOD_TITLES[t.planPeriod!.type])+' · '+formatDate(t.planPeriod!.date))),'lp-muted');button(row,uiLiveText(()=>uiReadText(i18nT("tasks.openPlan"))),()=>this.go(t.planPeriod!.type,t.planPeriod!.date));button(row,uiLiveText(()=>uiReadText(i18nT("tasks.addStep"))),()=>{const current=this.store.get(t.id);if(current?.kind==='task')this.splitTask(current,this.context.type,this.context.start);});}
  }
  private hide(task:Task,date:string,hidden:boolean){const id=visibilityId(task.id,date),record=this.store.get(id),existing=record?.kind==='visibility'?record:undefined;this.run(()=>this.store.save({...base(id),...existing,kind:'visibility',taskId:task.id,noteDate:date,hidden},existing?.version??0));}
  private commitTaskStatus(id:string,status:TaskStatus,date:string|undefined=this.context.type==='day'?this.context.start:undefined):Promise<unknown>{
    const operation=(this.taskStatusQueue.get(id)??Promise.resolve()).catch(()=>undefined).then(async()=>{
      const canonical=this.store.get(id);if(canonical?.kind!=='task'||canonical.archived)throw i18nError(i18nMessage("tasks.noLongerAvailable"));
      const current=date?dailyTasks([canonical],date,today())[0]??canonical:canonical;
      if(current.status===status)return;
      return this.store.save(changeTask(canonical,{status},undefined,date,date),canonical.version);
    });this.taskStatusQueue.set(id,operation);void operation.then(()=>{if(this.taskStatusQueue.get(id)===operation)this.taskStatusQueue.delete(id);},()=>{if(this.taskStatusQueue.get(id)===operation)this.taskStatusQueue.delete(id);});return operation;
  }
  private taskMenu(task:Task,date:string,canHide=false,historical=false){
    const latest=this.store.get(task.id);if(latest?.kind!=='task')return;
    this.forms.custom(uiLiveText(()=>i18nT("tasks.actionsNamed",{p0:latest.title})),(parent,close)=>{
      el('h3',parent,uiLiveText(()=>uiReadText(latest.title)));button(parent,uiLiveText(()=>uiReadText(i18nT("tasks.closeActions"))),close,'lp-sheet-close');
      const error=el('p',parent,'','lp-error');error.setAttribute('role','alert');let pending=false;
      for(const target of TASK_COLUMNS){const b=button(parent,uiLiveText(()=>uiReadText(task.status===target.id?i18nT('tasks.currentStatus',{p0:uiReadText(target.title)}):target.title)),()=>{if(pending)return;pending=true;const buttons=[...parent.querySelectorAll<HTMLButtonElement>('button')];buttons.forEach(b=>b.disabled=true);void this.commitTaskStatus(task.id,target.id).then(close).catch(e=>{error.textContent=e instanceof Error?e.message:String(e);}).finally(()=>{pending=false;buttons.forEach(b=>b.disabled=false);});},'lp-sheet-status');b.setAttribute('aria-pressed',String(task.status===target.id));b.dataset.status=target.id;b.disabled=historical;}
      const canonical=()=>{const record=this.store.get(task.id);return record?.kind==='task'?record:undefined;};
      if(!historical){button(parent,uiLiveText(()=>uiReadText(i18nT("common.change"))),()=>{const record=canonical();if(record){close();this.forms.task(date,record);}});if(latest.planPeriod&&nextPlan(latest.planPeriod.type))button(parent,uiLiveText(()=>uiReadText(i18nT("tasks.split"))),()=>{const record=canonical();if(record){close();this.splitTask(record);}});button(parent,uiLiveText(()=>uiReadText(i18nT("tasks.deleteAction"))),()=>{const record=canonical();if(record){close();this.forms.archive(date,record);}});}
      if(canHide)button(parent,uiLiveText(()=>uiReadText(i18nT("tasks.hideToday"))),()=>{close();this.hide(latest,date,true);});
    },'sheet');
  }
  private taskRow(parent:HTMLElement,task:Task,date:string,canHide:boolean){
    const record=this.store.get(task.id);if(record?.kind!=='task')return;const historical=this.context.type==='day'?false:this.context.end<=today();
    const info=taskDisplay(task,this.catalogue()),row=el('div',parent,undefined,'lp-task-row'+(task.status==='done'?' is-complete':canHide||(task.plannedDate??(task.planPeriod?.type==='day'?task.planPeriod.date:undefined)??date)<date?' is-carried':''));row.style.setProperty('--lp-area',info.color);
    const label=el('label',row,undefined,'lp-check');const checkbox=el('input',label);checkbox.type='checkbox';checkbox.checked=task.status==='done';checkbox.disabled=historical;uiSetProperty(checkbox,"title",uiLiveText(()=>uiReadText(historical?i18nT("tasks.pastState"):'')));
    const body=el('span',label,undefined,'lp-task-body');renderTaskTitle(el('strong',body),info);el('small',body,uiLiveText(()=>uiReadText(taskDisplay(task,this.catalogue()).detail)),'lp-muted');
    const cutoff=this.context.end<addDays(today(),1)?this.context.end:addDays(today(),1);
    row.dataset.taskId=task.id;if(task.parentId){const parentTask=this.store.get(task.parentId),state=parentTask?.kind==='task'?taskStateBefore(parentTask,cutoff):undefined;if(state)el('small',body,uiLiveText(()=>uiReadText(i18nT("tasks.stepNamed",{p0:state.title}))),'lp-task-parent');}
    const children=this.store.all('task').map(t=>taskStateBefore(t,cutoff)).filter(t=>t?.parentId===task.id);if(children.length)el('small',body,uiLiveText(()=>uiReadText(i18nT("tasks.stepsDone",{p0:children.filter(t=>t!.status==='done').length,p1:children.length}))),'lp-muted');
    if(record.planPeriod&&nextPlan(record.planPeriod.type)&&!historical)button(row,uiLiveText(()=>uiReadText(i18nT("tasks.split"))),()=>this.splitTask(record));
    checkbox.addEventListener('change',()=>this.run(()=>this.commitTaskStatus(record.id,checkbox.checked?'done':'todo')));
    if(!historical||canHide){const mobile=button(row,uiLiveText(()=>uiReadText('⋯')),()=>this.taskMenu(task,date,canHide,historical),'lp-mobile-task-menu');uiSetAttr(mobile,'aria-label',uiLiveText(()=>uiReadText(i18nT("tasks.actionsNamed",{p0:task.title}))));const menu=el('details',row,undefined,'lp-row-menu'),trigger=el('summary',menu,uiLiveText(()=>uiReadText('⋯')));uiSetAttr(trigger,'aria-label',uiLiveText(()=>uiReadText(i18nT("tasks.actionsNamed",{p0:task.title}))));
      if(task.status!=='done'&&!historical)button(menu,uiLiveText(()=>uiReadText(i18nT("common.change"))),()=>this.forms.task(date,record));if(canHide)button(menu,uiLiveText(()=>uiReadText(i18nT("tasks.hideToday"))),()=>this.hide(record,date,true));
      if(!historical)button(menu,uiLiveText(()=>uiReadText(i18nT("tasks.deleteAction"))),()=>this.forms.archive(date,record));
    }
  }
  private slider(parent:HTMLElement,title:import('../i18n').TextSource,value:number|null,max:number,save:(value:number|null)=>Promise<unknown>,recordId:string){
    let displayValue=value;parent.classList.add('lp-rating-card');const group=el('div',parent,undefined,'lp-slider');const label=el('label',group);el('span',label,uiLiveText(()=>uiReadText(title)),'lp-sr-only');const output=el('output',label,uiLiveText(()=>uiReadText(displayValue===null?'—':displayNumber(displayValue))));uiSetAttr(output,'aria-label',uiLiveText(()=>uiReadText(displayValue===null?i18nT("ratings.unrated"):displayNumber(displayValue))));
    const control=el('span',label,undefined,'lp-range-control'),track=el('span',control,undefined,'lp-range-track');track.setAttribute('aria-hidden','true');el('span',track,undefined,'lp-range-fill');el('span',track,undefined,'lp-range-thumb');
    const input=el('input',control);input.type='range';input.min='1';input.max=String(max);input.step='1';input.value=String(value??Math.ceil(max/2));uiSetAttr(input,'aria-label',uiLiveText(()=>uiReadText(title)));uiSetAttr(input,'aria-valuetext',uiLiveText(()=>uiReadText(displayValue===null?i18nT("ratings.unrated"):displayNumber(displayValue))));
    group.classList.toggle('is-unrated',value===null);const paint=()=>control.style.setProperty('--lp-slider-progress',`${(Number(input.value)-1)/(max-1)*100}%`);paint();
    let editing=false,pending=0;
    const sync=()=>{if(this.disposed||!input.isConnected||editing||pending)return;const record=this.store.get(recordId),value=record&&(record.kind==='day-rating'||record.kind==='daily-area-rating')?record.value:null;input.value=String(value??Math.ceil(max/2));displayValue=value;refreshLocalized(output);refreshLocalized(input);group.classList.toggle('is-unrated',value===null);paint();};
    this.ratingBindings.set(recordId,sync);
    const win=input.ownerDocument.defaultView!;let settleTimer:number|undefined;
    const endEdit=()=>{if(!editing)return;editing=false;settleTimer=win.setTimeout(sync,0);};
    const cancelEdit=()=>{editing=false;sync();};
    this.gestureCleanups.push(bindTouchRange(input,()=>{editing=true;},cancelEdit,endEdit));input.addEventListener('pointerdown',e=>{if(!['touch','pen'].includes(e.pointerType))editing=true;});win.addEventListener('pointerup',endEdit);win.addEventListener('pointercancel',cancelEdit);
    this.gestureCleanups.push(()=>{win.removeEventListener('pointerup',endEdit);win.removeEventListener('pointercancel',cancelEdit);win.clearTimeout(settleTimer);});
    input.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))editing=true;});input.addEventListener('keyup',()=>{editing=false;sync();});input.addEventListener('blur',()=>{editing=false;sync();});
    input.addEventListener('input',()=>{group.classList.remove('is-unrated');displayValue=Number(input.value);refreshLocalized(output);refreshLocalized(input);paint();});input.addEventListener('change',()=>{const value=Number(input.value);pending++;this.run(()=>{this.ratingQueue=this.ratingQueue.catch(()=>undefined).then(()=>{const current=this.store.get(recordId);if(current&&(current.kind==='day-rating'||current.kind==='daily-area-rating')&&current.value===value)return;return save(value);}).finally(()=>{pending--;if(!this.disposed&&input.isConnected)sync();});return this.ratingQueue;},true);});

  }
  private dailyRating(){const date=this.context.start,id=dayRatingId(date),record=this.store.get(id),r=record?.kind==='day-rating'?record:undefined;const s=section(this.content,uiLiveText(()=>uiReadText(i18nT("ratings.day"))));this.slider(s,i18nMessage("ratings.dayScale"),r?.value??null,100,async value=>{const old=this.store.get(id),latest=old?.kind==='day-rating'?old:undefined;return this.store.save({...base(id),...latest,kind:'day-rating',date,value},latest?.version??0);},id);}
  private areaRatings(){
    if(!this.areas().length)el('p',this.content,uiLiveText(()=>uiReadText(i18nT("areas.allDisabledHelp"))),'lp-muted');
    for(const area of this.areas()){
      const date=this.context.start,key=dailyAreaRatingId(date,area.id);if(!area.enabled&&!this.store.get(key)){el('p',this.content,uiLiveText(()=>uiReadText(i18nT("ratings.disabledNoData"))),'lp-muted');continue;}const s=section(this.content,uiLiveText(()=>uiReadText(i18nT("ratings.named",{p0:area.title}))));s.style.setProperty('--lp-area',area.color);s.classList.add('lp-area-rating');
      this.slider(s,area.title,(this.store.get(key) as import('../model').DailyAreaRating|undefined)?.value??null,10,async value=>{const old=this.store.get(key),r=old?.kind==='daily-area-rating'?old:undefined;return this.store.save({...base(key),...r,kind:'daily-area-rating',date,areaId:area.id,areaTitle:area.title,value,policyVersion:2},r?.version??0);},key);
    }
  }
  private checklists(only?:'habit'|'morning'|'evening'|'workout'){
    const date=this.context.start;
    for(const type of only?[only]:['habit','morning','evening','workout'] as const){
      const s=section(this.content,uiLiveText(()=>uiReadText({habit:i18nT("habits.title"),morning:i18nT("routines.morningTitle"),evening:i18nT("routines.eveningTitle"),workout:i18nT("workouts.workout")}[type])));
      const defs=orderedDefinitions(this.all('definition').filter(d=>d.type===type),this.settings.definitionOrder?.[type]);const header=el('div',s,undefined,'lp-widget-header');header.append(s.querySelector('h3')!);const sectionGear=button(header,'',()=>this.forms.definitions(date,type),'lp-section-gear');uiSetAttr(sectionGear,'aria-label',uiLiveText(()=>uiReadText(type==='workout'?i18nT("workouts.manage"):type==='habit'?i18nT("habits.manageAction"):i18nT("routines.manage"))));uiSetProperty(sectionGear,"title",uiLiveText(()=>uiReadText(sectionGear.getAttribute('aria-label')!)));setIcon(sectionGear,'settings');
      if(type==='habit')button(s,uiLiveText(()=>uiReadText(i18nT("habits.add"))),()=>this.forms.habit(date));
      else if(type==='morning'||type==='evening')button(s,uiLiveText(()=>uiReadText(i18nT("lists.addShort"))),()=>this.forms.routineItems(date,type,defs.find(d=>!d.lifecycle?.filter(e=>e.date<=date).at(-1)?.archived&&(definitionAt(d,date)?.weekdays.length??1)>0)));
      else button(s,uiLiveText(()=>uiReadText(i18nT("workouts.addProgram"))),()=>this.forms.definition(date,type));
      
      if(!defs.length)el('p',s,uiLiveText(()=>uiReadText(type==='habit'?i18nT("habits.emptyHelp"):i18nT("lists.emptyHelp"))),'lp-empty');
      for(const def of defs){
        if(def.lifecycle?.filter(e=>e.date<=date).at(-1)?.archived)continue;
        if(type==='workout'&&!definitionAt(def,date)?.weekdays.includes(weekday(date)))continue;
        const itemHost=type==='habit'?el('div',s,undefined,'lp-habit-row'):s;
        const version=definitionAt(def,date)??def.versions.at(-1)!;
        let definitionGear:HTMLButtonElement|undefined;if(type==='habit'||type==='workout'){const gear=button(itemHost,'',()=>this.forms.definitionVersion(date,def),'lp-definition-gear');definitionGear=gear;uiSetAttr(gear,'aria-label',uiLiveText(()=>uiReadText(type==='habit'?i18nT("habits.configureNamed",{p0:version.title}):i18nT("workouts.configureNamed",{p0:version.title}))));uiSetProperty(gear,"title",uiLiveText(()=>uiReadText(gear.getAttribute('aria-label')!)));setIcon(gear,'settings');}
        if(version.effectiveDate>date){el('p',s,uiLiveText(()=>uiReadText(i18nT("lists.startsFrom",{p0:formatDate(version.effectiveDate)}))),'lp-muted');continue;}
        if(!version.weekdays.length){el('p',s,uiLiveText(()=>uiReadText(i18nT("lists.archivedNamed",{p0:version.title}))),'lp-muted');continue;}
        if(!version.weekdays.includes(weekday(date))){el('p',s,uiLiveText(()=>uiReadText(i18nT("lists.oldScheduleNamed",{p0:version.title}))),'lp-muted');continue;}
        const card=this.checklist(itemHost,def,date);if(type==='workout'&&definitionGear){const heading=card.querySelector('h4')!,header=el('div',undefined,undefined,'lp-program-header');header.append(heading,definitionGear);card.prepend(header);}
      }
      if(type==='workout'&&defs.length&&!defs.some(d=>definitionAt(d,date)?.weekdays.includes(weekday(date))))el('p',s,uiLiveText(()=>uiReadText(i18nT("workouts.noneToday"))),'lp-empty');
    }
  }
  private checklist(parent:HTMLElement,def:Definition,date:string){
    const id=checkinId(def.id,date),existing=this.store.get(id),entry=existing?.kind==='checkin'?existing:newCheckin(def,date);
    const card=el('div',parent,undefined,`lp-checklist lp-${def.type}-checklist`);card.dataset.definitionId=def.id;if(def.type==='workout')el('h4',card,uiLiveText(()=>uiReadText(entry.title)));
    const save=(patch:Partial<Checkin>)=>this.run(()=>this.store.save({...entry,...patch},existing?.version??0));
    for(const item of entry.items){const label=el('label',card,undefined,'lp-check');const check=el('input',label);check.type='checkbox';check.checked=entry.states[item.id]??false;el('span',label,uiLiveText(()=>uiReadText(item.title)));check.addEventListener('change',()=>save({states:{...entry.states,[item.id]:check.checked},finalized:def.type==='habit'?true:entry.finalized}));}
    if(def.type==='workout'){const label=el('label',card,undefined,'lp-field');el('span',label,uiLiveText(()=>uiReadText(i18nT("workouts.sessionComment"))));const comment=el('textarea',label);comment.value=entry.comment;comment.addEventListener('change',()=>save({comment:comment.value}));}
    if(def.type!=='habit')el('p',card,uiLiveText(()=>uiReadText(entry.finalized?i18nT("activity.marksConfirmed"):existing?i18nT("activity.draftExcluded"):i18nT("activity.noDataToday"))),'lp-muted');else uiSetAttr(card,'aria-label',uiLiveText(()=>uiReadText(entry.finalized?i18nT("activity.markConfirmed"):i18nT("activity.noMarkToday"))));
    if(def.type!=='habit')button(card,uiLiveText(()=>uiReadText(entry.finalized?i18nT("activity.revertDraft"):i18nT("activity.dayFilled"))),()=>save({finalized:!entry.finalized}));
    if(!entry.finalized&&def.type!=='habit')el('small',card,uiLiveText(()=>uiReadText(i18nT("activity.confirmHelp"))));
    return card;
  }
  private ratingChart(parent:HTMLElement,records:PlannerRecord[]){
    const points=dayRatingSeries(this.context,records,today());const observed=points.filter(point=>point.value!==null);
    el('h4',parent,uiLiveText(()=>uiReadText(i18nT("ratings.dayTrend"))));el('p',parent,uiLiveText(()=>uiReadText(observed.length?i18nT("ratings.observationHelp",{p0:observed.length,p1:points.length}):i18nT("ratings.noElapsedRatings"))),'lp-muted');if(!points.length||!observed.length)return;
    const document=parent.ownerDocument,svg=parent.createSvg('svg');svg.setAttribute('viewBox','0 0 320 132');svg.setAttribute('role','img');uiSetAttr(svg,'aria-label',uiLiveText(()=>uiReadText(i18nT("ratings.dayChartLabel",{p0:observed.length,p1:points.length}))));svg.classList.add('lp-rating-chart');parent.append(svg);
    const line=(x1:number,y1:number,x2:number,y2:number,stroke:string,width='1')=>{const node=document.createElementNS(svg.namespaceURI,'line');node.setAttribute('x1',String(x1));node.setAttribute('y1',String(y1));node.setAttribute('x2',String(x2));node.setAttribute('y2',String(y2));node.setAttribute('stroke',stroke);node.setAttribute('stroke-width',width);svg.append(node);};
    for(const value of [0,50,100]){const y=116-value;line(24,y,312,y,'var(--background-modifier-border, #c9c7d0)');const label=document.createElementNS(svg.namespaceURI,'text');label.setAttribute('x','0');label.setAttribute('y',String(y+4));label.setAttribute('fill','currentColor');label.setAttribute('font-size','10');uiSetText(label,uiLiveText(()=>uiReadText(displayNumber(value))));svg.append(label);}
    const x=(index:number)=>points.length===1?168:24+288*index/(points.length-1),y=(value:number)=>116-value;
    let segment='';const flush=()=>{if(!segment)return;const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',segment);path.setAttribute('fill','none');path.setAttribute('stroke','var(--lp-accent, #8873bf)');path.setAttribute('stroke-width','2');svg.append(path);segment='';};
    points.forEach((point,index)=>{if(point.value===null){flush();return;}segment+=`${segment?' L':'M'}${x(index)} ${y(point.value)}`;});flush();
    points.forEach((point,index)=>{if(point.value===null)return;const dot=document.createElementNS(svg.namespaceURI,'circle');dot.setAttribute('cx',String(x(index)));dot.setAttribute('cy',String(y(point.value)));dot.setAttribute('r','3');dot.setAttribute('fill','var(--lp-accent, #8873bf)');uiSetAttr(dot,'aria-label',uiLiveText(()=>uiReadText(`${formatDate(point.date)}: ${point.value}`)));const title=document.createElementNS(svg.namespaceURI,'title');uiSetText(title,uiLiveText(()=>uiReadText(`${formatDate(point.date)}: ${point.value}`)));dot.append(title);svg.append(dot);});
  }
  private areaStatisticAreas(){return this.areaStatsFilter==='history'?this.historyAreas():this.areaStatsFilter==='enabled'?this.areas():[this.area(this.areaStatsFilter)];}
  private areaObservations():PlannerRecord[]{return [...this.store.all('daily-area-rating'),...this.store.all('area-rating')];}
  private areaChart(parent:HTMLElement,records:PlannerRecord[]){
    const visible=this.areaStatisticAreas();const points=dailyAreaRatingSeries(this.context,this.areaObservations(),today()).filter(p=>visible.some(a=>a.id===p.areaId));el('h4',parent,uiLiveText(()=>uiReadText(i18nT("ratings.areaTrend"))));el('p',parent,uiLiveText(()=>uiReadText(points.length?i18nT("ratings.dailyObservationCount",{p0:points.length}):i18nT("ratings.noElapsedAreaRatings"))),'lp-muted');if(!points.length)return;
    const document=parent.ownerDocument,svg=parent.createSvg('svg');svg.setAttribute('viewBox','0 0 320 132');svg.setAttribute('role','img');uiSetAttr(svg,'aria-label',uiLiveText(()=>uiReadText(i18nT("ratings.areaChartLabel",{p0:points.length}))));svg.classList.add('lp-rating-chart');parent.append(svg);
    const days=dates(this.context.start,this.context.end),indexByDate=new Map(days.map((date,index)=>[date,index]));const x=(date:string)=>days.length===1?168:24+288*(indexByDate.get(date)??0)/(days.length-1),y=(value:number)=>116-(value-1)*10;
    for(const value of [1,5,10]){const guide=document.createElementNS(svg.namespaceURI,'line');guide.setAttribute('x1','24');guide.setAttribute('x2','312');guide.setAttribute('y1',String(y(value)));guide.setAttribute('y2',String(y(value)));guide.setAttribute('stroke','var(--background-modifier-border, #c9c7d0)');svg.append(guide);const label=document.createElementNS(svg.namespaceURI,'text');label.setAttribute('x','0');label.setAttribute('y',String(y(value)+4));label.setAttribute('font-size','10');label.setAttribute('fill','currentColor');uiSetText(label,uiLiveText(()=>uiReadText(displayNumber(value))));svg.append(label);}
    const groups=new Map<string,typeof points>();for(const point of points){const own=groups.get(point.areaId)??[];own.push(point);groups.set(point.areaId,own);}const color=(areaId:string)=>this.area(areaId)?.color??'var(--lp-accent, #8873bf)';for(const [areaId,own] of groups){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',own.map((point,index)=>`${index?'L':'M'}${x(point.date)} ${y(point.value)}`).join(' '));path.setAttribute('fill','none');path.setAttribute('stroke',color(areaId));path.setAttribute('stroke-width','2');svg.append(path);for(const point of own){const dot=document.createElementNS(svg.namespaceURI,'circle');dot.setAttribute('cx',String(x(point.date)));dot.setAttribute('cy',String(y(point.value)));dot.setAttribute('r','3');dot.setAttribute('fill',color(areaId));const title=document.createElementNS(svg.namespaceURI,'title');uiSetText(title,uiLiveText(()=>uiReadText(`${formatDate(point.date)} · ${point.areaTitle}: ${point.value}`)));dot.append(title);svg.append(dot);}}

  }
  private areaRadar(parent:HTMLElement,records:PlannerRecord[]){
    const scope=el('div',parent,undefined,'lp-actions'),filter=select(scope,uiLiveText(()=>uiReadText(i18nT("statistics.areasFilter"))),[{id:'enabled',title:uiLiveText(()=>this.selectedArea==='all'?i18nT("statistics.enabledAreas"):i18nT("statistics.selectedArea"))},{id:'history',title:i18nMessage("statistics.allAreas")},...this.historyAreas().map(a=>({id:a.id,title:a.enabled?a.title:i18nMessage('areas.disabledTitle',{title:a.title})}))],this.areaStatsFilter);
    const output=el('div',parent);let manualWheel=false;
    const draw=()=>{output.replaceChildren();const areas=this.areaStatisticAreas();
      if(!areas.length){el('p',output,uiLiveText(()=>uiReadText(i18nT("statistics.noEnabledAreasHelp"))),'lp-muted');return;}
      const summaries=dailyAreaSummary(this.context,this.areaObservations(),today(),this.catalogue()),ratings=areas.map(a=>({...summaries.find(r=>r.areaId===a.id),areaId:a.id,areaTitle:a.title,mean:summaries.find(r=>r.areaId===a.id)?.mean??null,count:summaries.find(r=>r.areaId===a.id)?.count??0}));
      const wheel=(manualWheel||areaStatisticsView(areas.length)==='wheel')&&areas.length>=3;output.dataset.areaView=wheel?'wheel':'bars';
      const grid=el('div',output,undefined,'lp-area-metrics');for(const r of ratings){const c=el('article',grid,undefined,'lp-area-metric');c.dataset.area=r.areaId;c.style.setProperty('--lp-area',this.area(r.areaId).color);el('strong',c,uiLiveText(()=>uiReadText(r.areaTitle)));el('output',c,uiLiveText(()=>uiReadText(r.mean===null?i18nT("common.noData"):r.mean.toLocaleString(currentLocale(),{maximumFractionDigits:1}))));el('small',c,uiLiveText(()=>uiReadText(i18nT("ratings.daysCoverage",{p0:r.count,p1:observationWindow(this.context).elapsed,p2:observationWindow(this.context).total}))));if(!wheel){const bar=el('progress',c);bar.max=10;bar.value=r.mean??0;uiSetAttr(bar,'aria-label',uiLiveText(()=>uiReadText(r.areaTitle+': '+(r.mean===null?i18nT("common.noData"):r.mean))));if(r.mean===null)bar.hidden=true;}}
      if(areas.length>8)button(output,uiLiveText(()=>uiReadText(manualWheel?i18nT("statistics.showBars"):i18nT("statistics.openWheel"))),()=>{manualWheel=!manualWheel;draw();});
      if(!wheel)return;
      const doc=parent.ownerDocument,svg=parent.createSvg('svg');svg.setAttribute('viewBox','0 0 420 380');svg.setAttribute('role','img');uiSetAttr(svg,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.wheelLabel",{p0:ratings.filter(r=>r.mean!==null).length,p1:areas.length}))));svg.classList.add('lp-rating-chart','lp-radar');output.append(svg);
      const point=(i:number,value:number)=>{const angle=-Math.PI/2+2*Math.PI*i/areas.length;return[210+112*value/10*Math.cos(angle),190+112*value/10*Math.sin(angle)];};
      for(const value of [2,4,6,8,10]){const ring=doc.createElementNS(svg.namespaceURI,'polygon');ring.setAttribute('points',areas.map((_,i)=>point(i,value).join(',')).join(' '));ring.setAttribute('fill','none');ring.setAttribute('stroke','var(--background-modifier-border)');svg.append(ring);}
      if(ratings.every(r=>r.mean!==null)){const polygon=doc.createElementNS(svg.namespaceURI,'polygon');polygon.setAttribute('points',ratings.map((r,i)=>point(i,r.mean!).join(',')).join(' '));polygon.setAttribute('fill','color-mix(in srgb,var(--lp-accent) 18%,transparent)');polygon.setAttribute('stroke','var(--lp-accent)');svg.append(polygon);}
      areas.forEach((area,i)=>{const r=ratings[i];if(r.mean!==null){const [x,y]=point(i,r.mean),dot=doc.createElementNS(svg.namespaceURI,'circle');dot.setAttribute('cx',String(x));dot.setAttribute('cy',String(y));dot.setAttribute('r','4');dot.setAttribute('fill',area.color);svg.append(dot);}const [x,y]=point(i,13.3),label=doc.createElementNS(svg.namespaceURI,'text');label.setAttribute('x',String(x));label.setAttribute('y',String(y));label.setAttribute('text-anchor','middle');label.setAttribute('font-size','12');label.setAttribute('fill',area.color);uiSetText(label,uiLiveText(()=>uiReadText(displayNumber(i+1))));const detail=doc.createElementNS(svg.namespaceURI,'title');uiSetText(detail,uiLiveText(()=>uiReadText(area.title+' · '+(r.mean===null?i18nT("common.noData"):r.mean+'/10'))));label.append(detail);svg.append(label);});
      const legend=el('ol',output,undefined,'lp-area-wheel-legend');for(const r of ratings)el('li',legend,uiLiveText(()=>uiReadText(r.areaTitle+': '+(r.mean===null?i18nT("common.noData"):r.mean.toLocaleString(currentLocale(),{maximumFractionDigits:1})+' /10'))));
    };filter.addEventListener('change',()=>{this.areaStatsFilter=filter.value;manualWheel=false;this.replaceModules(['area-stats','overview']);});draw();
  }
  private taskChart(parent:HTMLElement){
    this.statisticsSelection(parent);
    const filter=select(parent,uiLiveText(()=>uiReadText(i18nT("statistics.taskAreasFilter"))),[{id:'enabled',title:i18nMessage("statistics.enabledAreas")},{id:'history',title:i18nMessage("statistics.allAreas")},...this.historyAreas().map(a=>({id:a.id,title:a.enabled?a.title:i18nMessage('areas.disabledTitle',{title:a.title})}))],this.taskStatsFilter);
    filter.addEventListener('change',()=>{this.taskStatsFilter=filter.value;this.replaceModules(['task-stats']);});
    if(this.actions.issues().length){el('p',parent,uiLiveText(()=>uiReadText(i18nT("statistics.loadError"))),'lp-error');return;}
    const areas=this.taskStatsFilter==='history'?this.historyAreas():this.taskStatsFilter==='enabled'?this.areas():[this.area(this.taskStatsFilter)];
    if(!areas.length){el('p',parent,uiLiveText(()=>uiReadText(i18nT("statistics.noAreasChooseHistory"))),'lp-muted');return;}
    const values=areas.map(area=>({area,...this.taskStats(area.id)})),total=this.taskStats(this.taskStatsFilter==='enabled'||this.taskStatsFilter==='history'?(this.selectedArea==='all'?undefined:this.selectedArea):this.taskStatsFilter);
    this.desktopTaskChart(el('div',parent,undefined,'lp-task-stat-desktop'),values,total);
    const grid=el('div',parent,undefined,'lp-task-stat-cards');
    for(const stats of values){
      const area=stats.area,card=stats.total?el('details',grid,undefined,'lp-task-stat-card'):el('article',grid,undefined,'lp-task-stat-card lp-task-stat-empty');
      card.dataset.area=area.id;card.style.setProperty('--lp-area',area.color);
      const body=stats.total?el('summary',card):card;el('div',body,uiLiveText(()=>uiReadText(area.title)),'lp-task-stat-name');
      if(!stats.total){el('div',body,uiLiveText(()=>uiReadText(i18nT("statistics.noTasks"))),'lp-task-stat-empty-message');el('div',body,uiLiveText(()=>uiReadText(i18nT("statistics.selectedPeriod"))),'lp-muted');continue;}
      el('div',body,uiLiveText(()=>uiReadText(i18nT("statistics.ratio",{p0:stats.done,p1:stats.total}))),'lp-task-stat-value');el('div',body,uiLiveText(()=>uiReadText(i18nT("statistics.completed"))),'lp-muted');
      const progress=el('progress',body);progress.max=stats.total;progress.value=stats.done;uiSetAttr(progress,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.namedCompletedRatio",{p0:area.title,p1:stats.done,p2:stats.total}))));
      el('div',body,uiLiveText(()=>uiReadText(i18nT("statistics.details"))),'lp-task-stat-hint');const metrics=el('div',card,undefined,'lp-task-stat-metrics');
      for(const [title,value] of [([i18nMessage("statistics.onTime"),stats.onTime] as const),([i18nMessage("statistics.late"),stats.late] as const),([i18nMessage("statistics.noDeadline"),stats.noDeadline] as const)] as const){const row=el('div',metrics);el('span',row,uiLiveText(()=>uiReadText(title)));el('b',row,uiLiveText(()=>uiReadText(displayNumber(value))));}
    }
    this.taskStatisticActions(parent,values);
  }
  private desktopTaskChart(parent:HTMLElement,values:(TaskStatistics&{area:LifeArea})[],total:TaskStatistics){
    const max=Math.max(1,...values.flatMap(v=>[v.done,v.overdue,v.late]));
    const doc=parent.ownerDocument,font=parseFloat(doc.defaultView!.getComputedStyle(parent).fontSize)||16;
    const stride=Math.max(28,font*(String(max).length*.65+1)),width=Math.max(680,72+values.length*Math.max(136,stride*3+font*2)),step=(width-72)/values.length;
    const top=Math.max(34,font*2),bottom=top+201,height=bottom+12;
    const svg=parent.createSvg('svg');svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.style.width=width+'px';svg.setAttribute('role','img');uiSetAttr(svg,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.taskChartLabel",{p0:total.done,p1:total.overdue,p2:total.late}))));svg.classList.add('lp-rating-chart','lp-task-chart');const scroll=el('div',parent,undefined,'lp-chart-scroll');scroll.tabIndex=0;uiSetAttr(scroll,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.taskBarsLabel"))));scroll.append(svg);
    const node=(tag:string,attrs:Record<string,string|number>,title?:import('../i18n').TextSource)=>{const n=doc.createElementNS(svg.namespaceURI,tag);for(const [key,value]of Object.entries(attrs))n.setAttribute(key,String(value));if(title!==undefined)uiSetText(n,uiLiveText(()=>uiReadText(title)));svg.append(n);return n;};
    const tickStep=Math.max(1,Math.ceil(max/4)),axisMax=Math.ceil(max/tickStep)*tickStep;
    for(let value=0;value<=axisMax;value+=tickStep){const y=bottom-(bottom-top)*value/axisMax;node('line',{x1:48,x2:width-24,y1:y,y2:y,stroke:'currentColor','stroke-opacity':.12});node('text',{x:35,y:y+5,'font-size':'.8em','text-anchor':'end',fill:'currentColor','data-axis':'count'},uiLiveText(()=>displayNumber(value,{useGrouping:false})));}
    values.forEach((v,i)=>{const center=48+(i+.5)*step;if(!v.total){node('text',{x:center,y:bottom-12,'font-size':'.8em','text-anchor':'middle',fill:'currentColor'},i18nMessage("statistics.noTasks"));return;}
      for(const [j,value,color]of [[0,v.done,v.area.color],[1,v.overdue,'#e4747f'],[2,v.late,'#dfaa61']]as const){const x=center+(j-1)*stride,h=(bottom-top)*value/axisMax;node('rect',{x:x-9,y:bottom-h,width:18,height:h,rx:3,fill:color,'data-series':j,'data-area':v.area.id,'data-value':value});node('text',{x,y:bottom-h-9,'font-size':'.875em','text-anchor':'middle',fill:color},uiLiveText(()=>displayNumber(value,{useGrouping:false})));}
    });
    const labels=el('div',scroll,undefined,'lp-task-chart-labels');labels.style.width=width+'px';labels.style.gridTemplateColumns=`repeat(${values.length},minmax(0,1fr))`;
    for(const v of values){const label=el('span',labels,uiLiveText(()=>uiReadText(v.area.title)));label.dataset.area=v.area.id;label.style.color=v.area.color;}
    const legend=el('div',parent,undefined,'lp-chart-legend');for(const [title,color]of [([i18nMessage("tasks.done"),'var(--lp-accent)'] as const),([i18nMessage("statistics.overdue"),'#e4747f'] as const),([i18nMessage("statistics.completedLate"),'#dfaa61'] as const)]){const label=el('span',legend,uiLiveText(()=>uiReadText(title)));label.style.setProperty('--lp-series',color);}el('p',parent,uiLiveText(()=>uiReadText(i18nT("statistics.chartHelp"))),'lp-muted');
    const wrap=el('div',parent,undefined,'lp-table-scroll'),table=el('table',wrap,undefined,'lp-task-table'),head=el('tr',el('thead',table));for(const label of ([i18nMessage("forms.area"),i18nMessage("statistics.total"),i18nMessage("tasks.done"),i18nMessage("statistics.onTime"),i18nMessage("statistics.late"),i18nMessage("statistics.noDeadline"),i18nMessage("statistics.open"),i18nMessage("statistics.overdue")] as const)){const th=el('th',head,uiLiveText(()=>uiReadText(label)));th.setAttribute('scope','col');}const body=el('tbody',table);
    for(const v of values){const row=el('tr',body);row.dataset.area=v.area.id;const title=el('th',row,uiLiveText(()=>uiReadText(v.area.title)));title.setAttribute('scope','row');title.style.color=v.area.color;if(!v.total){const cell=el('td',row);cell.colSpan=7;el('span',cell,uiLiveText(()=>uiReadText(i18nT("statistics.noTasks"))));el('small',cell,uiLiveText(()=>uiReadText(i18nT("statistics.selectedPeriod"))),'lp-muted');continue;}for(const n of [v.total,v.done,v.onTime,v.late,v.noDeadline,v.open,v.overdue])el('td',row,uiLiveText(()=>uiReadText(displayNumber(n))));}
  }
  private taskStatisticActions(parent:HTMLElement,values:(TaskStatistics&{area:LifeArea})[]){
    const actions=el('div',parent,undefined,'lp-task-stat-actions');el('h4',actions,uiLiveText(()=>uiReadText(i18nT("statistics.tasksPlans"))));
    for(const stats of values){const area=stats.area,d=el('details',actions,undefined,'lp-area-plan');d.dataset.area=area.id;d.style.setProperty('--lp-area',area.color);const heading=el('summary',d,uiLiveText(()=>uiReadText(area.title)));heading.dataset.activity=String(stats.done);
      button(d,uiLiveText(()=>uiReadText(i18nMessage("notes.longTerm"))),()=>this.run(()=>this.actions.openArea(area.id)));
      for(const task of stats.tasks){const type=task.planPeriod?.type??'day',anchor=task.status==='done'?(task.completedDate??task.completedAt!.slice(0,10)):task.planPeriod?.date??task.plannedDate??this.statisticsDay.value;button(d,uiLiveText(()=>uiReadText((task.status==='done'?'✓ ':'')+task.title+' · '+uiReadText(PERIOD_TITLES[type]))),()=>this.go(type,anchor),task.status==='done'?'is-complete':'');}
    }
  }
  private habitChart(parent:HTMLElement,habits:ReturnType<typeof summarize>['habits']){
    el('h4',parent,uiLiveText(()=>uiReadText(i18nT("statistics.habitCompletion"))));if(!habits.length){el('p',parent,uiLiveText(()=>uiReadText(i18nT("statistics.noHabits"))),'lp-muted');return;}for(const habit of habits){const card=el('div',parent,undefined,'lp-checklist'),label=i18nMessage("statistics.habitRatio",{p0:habit.title,p1:habit.done,p2:habit.planned});el('strong',card,uiLiveText(()=>uiReadText(habit.title)));const progress=el('progress',card);progress.max=Math.max(1,habit.planned);progress.value=habit.done;uiSetAttr(progress,'aria-label',uiLiveText(()=>uiReadText(label)));card.append(progress);el('p',card,uiLiveText(()=>uiReadText(i18nT("statistics.activityRatio",{p0:habit.done,p1:habit.planned,p2:formatPercent(habit.percent),p3:habit.missed,p4:habit.unrecorded}))),'lp-muted');}
  }
  private routineChart(parent:HTMLElement,_routines:ReturnType<typeof summarize>['routines']){renderActivityStatistics(parent,this.context,this.records(),today(),['morning','evening'],this.activitySelections);}
  private records():PlannerRecord[]{return (['task','event','visibility','day-rating','area-rating','daily-area-rating','definition','checkin'] as const).flatMap<PlannerRecord>(k=>k==='task'?this.store.all(k):this.all(k));}
  private legacyAreas(parent:HTMLElement,_ratings:ReturnType<typeof summarize>['legacyAreaRatings']){const visible=this.areaStatisticAreas(),ratings=summarize(this.context,this.areaObservations(),today(),undefined,this.catalogue()).legacyAreaRatings.filter(r=>visible.some(a=>a.id===r.areaId));if(!ratings.length)return;const d=el('details',parent);el('summary',d,uiLiveText(()=>uiReadText(i18nT("statistics.legacyWeeklyRatings"))));for(const r of ratings)el('p',d,uiLiveText(()=>uiReadText(i18nT("statistics.namedObservations",{p0:r.areaTitle,p1:r.mean??i18nT("common.noData"),p2:r.count}))));}
  private statisticModule(module:WidgetModule=this.module){
    const records=this.records(),data=summarize(this.context,records,today(),this.selectedArea==='all'?undefined:this.selectedArea,this.catalogue());
    const titles:Record<string,import('../i18n').TextSource>={'overview':i18nMessage("statistics.periodSummary"),'day-stats':i18nMessage("statistics.dayTitle"),'area-stats':i18nMessage("statistics.areasTitle"),'task-stats':i18nMessage("statistics.tasksTitle"),'habit-stats':i18nMessage("statistics.habitsTitle"),'routine-stats':i18nMessage("statistics.routinesTitle"),'workout-stats':i18nMessage("statistics.workoutsTitle")};
    const s=section(this.content,uiLiveText(()=>uiReadText(titles[module])));s.dataset.statistic=module;
    switch(module){
      case 'overview':el('p',s,uiLiveText(()=>uiReadText(this.selectedArea==='all'?i18nT("statistics.summaryCounts",{p0:this.taskStats(this.selectedArea==='all'?undefined:this.selectedArea).done,p1:data.workouts.count,p2:data.dayRatings.count,p3:data.dayRatings.expected}):i18nT("statistics.completedTaskCount",{p0:this.taskStats(this.selectedArea==='all'?undefined:this.selectedArea).done}))));break;
      case 'day-stats':el('p',s,uiLiveText(()=>uiReadText(i18nT("statistics.meanCoverage",{p0:data.dayRatings.mean?.toLocaleString(currentLocale(),{maximumFractionDigits:1})??i18nT("common.noData"),p1:data.dayRatings.count,p2:data.dayRatings.expected,p3:observationWindow(this.context).total}))));this.ratingChart(s,records);break;
      case 'area-stats':this.areaRadar(s,records);this.areaChart(s,records);this.legacyAreas(s,data.legacyAreaRatings);break;
      case 'task-stats':this.taskChart(s);break;
      case 'habit-stats':this.habitChart(s,data.habits);break;
      case 'routine-stats':this.routineChart(s,data.routines);break;
      case 'workout-stats':renderActivityStatistics(s,this.context,records,today(),['workout'],this.activitySelections);break;
    }
  }
  private statisticsSelection(parent:HTMLElement){
    const levels=statisticsLevels(this.context.type),chosen=this.view.selectedStatistics(levels);
    const nav=el('nav',parent,undefined,'lp-stat-tabs');uiSetAttr(nav,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.taskLevel"))));
    const titles:Record<PeriodType,import('../i18n').TextSource>={day:i18nMessage("statistics.daily"),week:i18nMessage("statistics.weekly"),month:i18nMessage("statistics.monthly"),quarter:i18nMessage("statistics.quarterly"),year:i18nMessage("statistics.yearly")};
    const current:Record<PeriodType,import('../i18n').TextSource>={day:i18nMessage("statistics.thisDay"),week:i18nMessage("statistics.weekTab"),month:i18nMessage("statistics.monthTab"),quarter:i18nMessage("statistics.quarterTab"),year:i18nMessage("statistics.yearTab")};
    for(const type of [...levels,...(levels.length>1?['all' as const]:[])]){const title=type==='all'?i18nMessage("statistics.general"):type===this.context.type?current[type]:titles[type],pressed=type==='all'?chosen.length===levels.length:chosen.includes(type);const b=button(nav,uiLiveText(()=>uiReadText(title)),()=>this.view.toggleStatistics(type,levels),'lp-tab'+(pressed?' is-active':''));b.setAttribute('aria-pressed',String(pressed));}
    if(chosen.length>1){const list=el('div',parent,undefined,'lp-level-totals');for(const type of chosen){const stats=selectedTaskStatistics(this.store.all('task'),this.context,today(),[type],this.selectedArea==='all'?undefined:this.selectedArea);el('span',list,uiLiveText(()=>uiReadText(uiReadText(PERIOD_TITLES[type])+': '+stats.done+' / '+stats.total)));}}
    if(chosen.length===1&&chosen[0]==='day')this.statisticsDayPicker(parent);
    return chosen;
  }
  private statisticsDayPicker(parent:HTMLElement){
    const picker=el('div',parent,undefined,'lp-stat-day-picker'),row=el('div',picker,undefined,'lp-stat-date-row');
    const update=(date:string)=>{if(this.statisticsDay.select(date))this.replaceModules(['plans','task-stats','overview']);};
    const previous=button(row,uiLiveText(()=>uiReadText('‹')),()=>{if(this.statisticsDay.shift(-1))update(this.statisticsDay.value);});uiSetAttr(previous,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.previousDay"))));previous.disabled=!this.statisticsDay.previousAvailable;
    const input=field(row,uiLiveText(()=>uiReadText(i18nT("statistics.dayDate"))),this.statisticsDay.value,'date');input.min=this.statisticsDay.min;input.max=this.statisticsDay.max;input.addEventListener('change',()=>{if(!this.statisticsDay.select(input.value)){input.value=this.statisticsDay.value;return;}update(input.value);});
    const next=button(row,uiLiveText(()=>uiReadText('›')),()=>{if(this.statisticsDay.shift(1))update(this.statisticsDay.value);});uiSetAttr(next,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.nextDay"))));next.disabled=!this.statisticsDay.nextAvailable;
    const footer=el('div',picker,undefined,'lp-stat-date-footer');el('span',footer,uiLiveText(()=>uiReadText(new Date(this.statisticsDay.value+'T12:00:00Z').toLocaleDateString(currentLocale(),{weekday:'long',timeZone:'UTC'}))),'lp-muted');
    const now=button(footer,uiLiveText(()=>uiReadText(i18nMessage("common.today"))),()=>update(today()),'lp-today-button lp-stat-today');uiSetAttr(now,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.today"))));now.disabled=!this.statisticsDay.contains(today());if(now.disabled){uiSetProperty(now,"title",uiLiveText(()=>uiReadText(i18nT("statistics.todayOutside"))));el('small',footer,uiLiveText(()=>uiReadText(i18nT("statistics.todayOutside"))),'lp-stat-today-explanation lp-muted');}now.setAttribute('aria-current',this.statisticsDay.value===today()?'date':'false');
  }
  private taskStats(areaId?:string){const chosen=this.view.selectedStatistics(statisticsLevels(this.context.type)),context=chosen.length===1&&chosen[0]==='day'?this.statisticsDay.context:this.context;return selectedTaskStatistics(this.store.all('task'),context,today(),chosen,areaId);}
  private summary(){
    const records=this.records();
    const data=summarize(this.context,records,today(),this.selectedArea==='all'?undefined:this.selectedArea,this.catalogue());const s=section(this.content,uiLiveText(()=>uiReadText(i18nT("statistics.periodSummary"))));
    const metrics=el('div',s,undefined,'lp-metrics');
    const metric=(label:import('../i18n').TextSource,value:import('../i18n').TextSource)=>{const c=el('div',metrics,undefined,'lp-metric');el('strong',c,uiLiveText(()=>uiReadText(value)));el('span',c,uiLiveText(()=>uiReadText(label)));};
    metric(uiLiveText(()=>i18nT("statistics.meanDayRating")),uiLiveText(()=>data.dayRatings.mean===null?i18nT("common.noData"):data.dayRatings.mean.toLocaleString(currentLocale(),{maximumFractionDigits:1})));metric(uiLiveText(()=>i18nT("statistics.ratedDays")),uiLiveText(()=>i18nT("statistics.ratio",{p0:data.dayRatings.count,p1:data.dayRatings.expected})));metric(uiLiveText(()=>i18nT("statistics.lowerLevelCompleted")),String(this.taskStats(this.selectedArea==='all'?undefined:this.selectedArea).done));metric(uiLiveText(()=>i18nT("statistics.sessions")),String(data.workouts.count));
    el('p',s,uiLiveText(()=>uiReadText(i18nT("statistics.deadlinesHelp",{p0:this.taskStats().overdue,p1:this.taskStats().late}))), 'lp-muted');
    this.ratingChart(s,records);
    this.areaChart(s,records);
    this.areaRadar(s,records);
    this.taskChart(s);
    this.habitChart(s,data.habits);
    this.routineChart(s,data.routines);
    el('h4',s,uiLiveText(()=>uiReadText(i18nT("statistics.areaMeans"))));for(const a of data.areaRatings)el('p',s,uiLiveText(()=>uiReadText(i18nT("statistics.namedObservations",{p0:a.areaTitle,p1:a.mean===null?i18nT("common.noData"):a.mean.toLocaleString(currentLocale(),{maximumFractionDigits:1}),p2:a.count}))));
    this.legacyAreas(s,data.legacyAreaRatings);
    el('h4',s,uiLiveText(()=>uiReadText(i18nT("statistics.habitSchedule"))));if(!data.habits.length)el('p',s,uiLiveText(()=>uiReadText(i18nT("statistics.noHabits"))),'lp-muted');for(const h of data.habits)el('p',s,uiLiveText(()=>uiReadText(i18nT("statistics.namedActivityCoverage",{p0:h.title,p1:formatPercent(h.percent),p2:h.done,p3:h.planned,p4:h.missed,p5:h.unrecorded}))));
    renderActivityStatistics(s,this.context,records,today(),['workout'],this.activitySelections);
    el('p',s,uiLiveText(()=>uiReadText(i18nT("statistics.savedDataHelp"))),'lp-muted');
  }
}
