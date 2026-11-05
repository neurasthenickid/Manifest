import {displayNumber} from '../i18n';
import {displayPercent} from '../i18n';
import {message as i18nMessage} from '../i18n';
import {displayDate as formatDate} from '../i18n';
import {currentLocale} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setAttribute as uiSetAttr} from '../i18n';
import {t as i18nT} from '../i18n';
import type {Period,PlannerRecord} from '../model';
import {activityGroups,activityTotal,activityDay,ActivitySelections,type ActivityGroup,type ActivityKind} from '../activity-statistics';
import {dates,period,weekday,addDays} from '../periods';
import {button,el} from './elements';
import {preserveViewport} from './stability';
const monthName=(date:string)=>new Date(date+'T12:00:00Z').toLocaleDateString(currentLocale(),{month:'long',year:'numeric',timeZone:'UTC'});
const percentText=(value:number)=>value<100&&Math.round(value)===100?'<'+displayPercent(100,0):displayPercent(Math.round(value),0);
const periodTitle:Record<string,import('../i18n').TextSource>={week:i18nMessage("statistics.thisWeek"),month:i18nMessage("statistics.thisMonth"),quarter:i18nMessage("statistics.thisQuarter"),year:i18nMessage("statistics.thisYear")};
const returnTitle:Record<string,import('../i18n').TextSource>={day:i18nMessage("statistics.backDay"),week:i18nMessage("statistics.backWeek"),month:i18nMessage("statistics.backMonth"),quarter:i18nMessage("statistics.backQuarter"),year:i18nMessage("statistics.backYear")};
const marks={full:'✓',partial:'◐',zero:'0',missing:'—',future:'·'};
const descriptions={full:i18nMessage("activity.complete"),partial:i18nMessage("activity.partial"),zero:i18nMessage("activity.confirmedZero"),missing:i18nMessage("activity.unconfirmed"),future:i18nMessage("activity.future")};

/** One read-only renderer for all periods, programs and both routines. */
export function renderActivityStatistics(parent:HTMLElement,selected:Period,records:readonly PlannerRecord[],asOf:string,kinds:readonly ActivityKind[],selections:ActivitySelections){
 const groups=activityGroups(selected,records,kinds,asOf),list=el('div',parent,undefined,'lp-activity-stats');list.classList.toggle('lp-activity-long-period',selected.type==='quarter'||selected.type==='year');
 if(!groups.length){el('p',list,uiLiveText(()=>uiReadText(kinds.includes('workout')?i18nT("activity.noPrograms"):i18nT("activity.noRoutines"))),'lp-empty');return;}
 for(const group of groups){const card=el('article',list,undefined,'lp-activity-card');card.dataset.definitionId=group.id;card.dataset.activityType=group.kind;renderCard(card,group);}
 function renderCard(card:HTMLElement,group:ActivityGroup,nextFocus?:string){
  const state=selections.get(group),restore=preserveViewport(card),active=card.ownerDocument.activeElement,focusKey=active&&card.contains(active)&&'dataset' in active?(active as HTMLElement).dataset.activityFocus:undefined;
  card.replaceChildren();el('h4',card,uiLiveText(()=>uiReadText(group.title)),'lp-activity-title');
  if(state.day||state.month){
   const actions=el('div',card,undefined,'lp-activity-scope');
   if(selected.type==='year'&&state.month&&state.day){const back=button(actions,uiLiveText(()=>uiReadText(i18nT("statistics.backMonth"))),()=>{const focus='day-'+state.day;selections.reset(group,true);renderCard(card,group,focus);});back.dataset.activityFocus='month-total';}
   const reset=button(actions,uiLiveText(()=>uiReadText(returnTitle[selected.type]??i18nT("statistics.backPeriod"))),()=>{const focus=selected.type==='year'&&state.month?'month-'+state.month:state.day?'day-'+state.day:undefined;selections.reset(group);renderCard(card,group,focus);});reset.dataset.activityFocus='period';
  }
  const legend=el('div',card,undefined,'lp-activity-legend');for(const [key,title]of Object.entries(descriptions)){const item=el('span',legend,undefined,'lp-activity-legend-'+key);el('span',item,uiLiveText(()=>uiReadText(marks[key as keyof typeof marks]+' ')),'lp-activity-mark');el('span',item,uiLiveText(()=>uiReadText(title)));}
  const calendars=el('div',card,undefined,'lp-activity-calendars');
  if(selected.type==='week')calendar(calendars,group,selected.start,selected.end,false);
  else if(selected.type==='year'){
   const tiles=el('div',calendars,undefined,'lp-activity-year');
   for(let month=selected.start;month<selected.end;month=period('month',month).end){const p=period('month',month),total=activityTotal(group,p,asOf),b=button(tiles,'',()=>{selections.month(group,selected,p.start);renderCard(card,group);});b.dataset.statMonth=month;b.dataset.activityFocus='month-'+month;b.setAttribute('aria-pressed',String(state.month===month));el('strong',b,uiLiveText(()=>uiReadText(monthName(month))));el('span',b,uiLiveText(()=>uiReadText(group.kind==='workout'?i18nT('activity.sessionCount',{count:total.sessions}):i18nT('activity.recordedDayCount',{count:total.filledDays}))));el('small',b,uiLiveText(()=>uiReadText(total.total?i18nT("statistics.ratioPercent",{p0:total.done,p1:total.total,p2:percentText(total.percent!)}):month>asOf?i18nT("activity.futureMonth"):i18nT("common.noDataTitle"))));}
   if(state.month){const p=period('month',state.month);calendar(calendars,group,p.start,p.end,true);}
  }else for(let month=selected.start;month<selected.end;month=period('month',month).end){const p=period('month',month);calendar(calendars,group,p.start,p.end,true);}
  const range=selections.range(group,selected),total=activityTotal(group,range,asOf),summary=el('div',card,undefined,'lp-activity-total');summary.setAttribute('aria-live','polite');
  const interval=uiLiveText(()=>state.day?formatDate(state.day):state.month?monthName(state.month):periodTitle[selected.type]??i18nT("statistics.forPeriod"));el('strong',summary,uiLiveText(()=>uiReadText(interval)),'lp-activity-interval');
  if(state.day&&state.day>asOf)el('p',summary,uiLiveText(()=>uiReadText(i18nT("activity.futureHelp"))),'lp-muted');
  if(group.kind==='workout')el('p',summary,uiLiveText(()=>uiReadText(i18nT("activity.confirmedSessions",{p0:total.sessions}))),'lp-activity-count');
  else el('p',summary,uiLiveText(()=>uiReadText(i18nT("activity.dayCoverage",{p0:total.filledDays,p1:total.missingDays}))),'lp-activity-coverage');
  el('p',summary,uiLiveText(()=>uiReadText(group.kind==='workout'?i18nT("activity.programItemsDone"):i18nT("activity.routineItemsDone"))),'lp-activity-metric-label');
  el('strong',summary,uiLiveText(()=>uiReadText(total.total?i18nT("statistics.ratioPercent",{p0:total.done,p1:total.total,p2:percentText(total.percent!)}):i18nT("common.noDataTitle"))),'lp-activity-value');
  el('small',summary,uiLiveText(()=>uiReadText(group.kind==='workout'?i18nT("activity.inConfirmedSessions"):i18nT("activity.inConfirmedEntries"))),'lp-muted');
  if(total.total){const progress=el('progress',summary);progress.max=total.total;progress.value=total.done;uiSetAttr(progress,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.completedRatio",{p0:total.done,p1:total.total}))));}
  if(state.day&&total.sessions>1)el('p',summary,uiLiveText(()=>uiReadText(i18nT("activity.sessionsCombined",{p0:total.sessions}))),'lp-muted');
  if(group.kind!=='workout'&&!group.definition)el('p',summary,uiLiveText(()=>uiReadText(i18nT("activity.noScheduleHelp"))),'lp-muted');
  const detail=el('details',card,undefined,'lp-activity-items');detail.open=state.itemsOpen;el('summary',detail,uiLiveText(()=>uiReadText(group.kind==='workout'?i18nT("activity.byExercise"):i18nT("activity.byRoutineItem"))));detail.addEventListener('toggle',()=>{state.itemsOpen=detail.open;});
  if(!total.items.length)el('p',detail,uiLiveText(()=>uiReadText(i18nT("activity.noConfirmedData"))),'lp-muted');
  for(const item of total.items){const row=el('div',detail,undefined,'lp-activity-item');row.dataset.itemId=item.id;const label=el('div',row,undefined,'lp-activity-item-label');el('span',label,uiLiveText(()=>uiReadText(item.title)));el('span',label,uiLiveText(()=>uiReadText(`${item.done} / ${item.total}`)));const progress=el('progress',row);progress.max=item.total;progress.value=item.done;uiSetAttr(progress,'aria-label',uiLiveText(()=>uiReadText(i18nT("statistics.namedRatio",{p0:item.title,p1:item.done,p2:item.total}))));}
  restore();const focus=nextFocus??focusKey;if(focus)card.querySelector<HTMLElement>(`[data-activity-focus="${focus}"]`)?.focus({preventScroll:true});
 }
 function calendar(parent:HTMLElement,group:ActivityGroup,start:string,end:string,monthHeading:boolean){
  const state=selections.get(group),box=el('section',parent,undefined,'lp-activity-month');uiSetAttr(box,'aria-label',uiLiveText(()=>uiReadText(monthHeading?monthName(start):i18nT("calendar.weekNamed",{p0:formatDate(start)}))));
  if(monthHeading)el('h5',box,uiLiveText(()=>uiReadText(monthName(start))));
  const headers=el('div',box,undefined,'lp-activity-weekheads');for(let i=0;i<7;i++)el('span',headers,uiLiveText(()=>formatDate(addDays('2026-11-02',i),{weekday:'short'})));
  const grid=el('div',box,undefined,'lp-activity-days');for(let i=1;i<weekday(start);i++)el('span',grid,undefined,'lp-activity-blank');
  for(const date of dates(start,end)){if(date<selected.start||date>=selected.end){el('span',grid);continue;}const result=activityDay(group,date,asOf),b=button(grid,'',()=>{selections.day(group,selected,date);renderCard(parent.closest<HTMLElement>('.lp-activity-card')!,group);},'lp-activity-day is-'+result.state);b.dataset.statDate=date;b.dataset.activityFocus='day-'+date;uiSetAttr(b,'aria-label',uiLiveText(()=>uiReadText(`${formatDate(date)} · ${uiReadText(descriptions[result.state])}${result.total.total?' · '+i18nT('statistics.ratio',{p0:result.total.done,p1:result.total.total}):''}`)));b.setAttribute('aria-pressed',String(state.day===date));if(date===asOf)b.setAttribute('aria-current','date');el('span',b,uiLiveText(()=>uiReadText(displayNumber(Number(date.slice(8))))));const mark=el('span',b,uiLiveText(()=>uiReadText(marks[result.state])),'lp-activity-mark');mark.setAttribute('aria-hidden','true');}
 }
}
