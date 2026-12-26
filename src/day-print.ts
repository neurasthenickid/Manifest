import type {PlannerStore, Period, DefinitionType, Checkin} from './model';
import type {PlannerSettings} from './settings';
import {resolveNoteAppearance,styleMedia,type MediaAvailable} from './appearance';
import {addDays,weekday} from './periods';
import {dailyTasks} from './task-planning';
import {definitionAt,taskCategory,visibleTasks} from './domain';
import {sortTasksByArea} from './ui/task-display';
import {occurrences} from './recurrence';
import {orderedDefinitions} from './definition-order';
import {displayDate,t} from './i18n';

/** Resolve the scene the user sees, then ask for morning on that scene only.
 * Never switch to a different location to fill a missing morning slot. */
export function printCover(settings:PlannerSettings, p:Period, now:Date, available:MediaAvailable) {
 const {style}=resolveNoteAppearance(settings.decoration,p,now,available);
 const morning=new Date(now);
 morning.setHours(8,0,0,0);
 return styleMedia(style,false,morning,settings.decoration.covers,p,available);
}
export interface PrintRow {title:string; detail?:string; time?:string; checked?:boolean; areaId?:string; featured?:boolean}
export interface PrintSection {name:string; rows:PrintRow[]; subtitle?:string; icon:string}
export interface PrintDay {date:string; left:PrintSection[]; right:PrintSection[]; forecast:boolean; backlogCount?:number}

export function printDay(store:Pick<PlannerStore,'all'>,settings:PlannerSettings,p:Period,asOf:string,backlog=false):PrintDay {
 if(p.type!=='day')throw Error(t('print.day'));
 const date=p.start, forecast=addDays(asOf,1)===date;
 const left:PrintSection[]=[],right:PrintSection[]=[];
 const schedule=occurrences(store.all('event'),date,p.end,'Europe/Moscow')
  .sort((a,b)=>Number(b.allDay)-Number(a.allDay))
  .map(e=>({title:e.title,featured:e.featured===true,time:e.allDay?t('events.allDay'):
   (e.start.slice(0,10)<date?'00:00':e.start.slice(11,16))+'–'+
   (e.end.slice(0,10)>date?'24:00':e.end.slice(11,16))}));
 if(schedule.length)left.push({name:t('print.schedule'),rows:schedule,icon:'clock'});

 // Tomorrow's paper anticipates rollover; the live note still uses real today.
 const source=store.all('task');
 const daily=dailyTasks(source,date,forecast?date:asOf);
 // The opt-in undated list is independent of rollover, even several days ahead.
 if(date>asOf&&!forecast){
  const existing=new Set(daily.map(task=>task.id));
  for(const task of dailyTasks(source,date,date)){
   if(!existing.has(task.id)&&taskCategory(task,date)==='backlog')daily.push(task);
  }
 }
 const tasks=sortTasksByArea(visibleTasks(daily,store.all('visibility'),date),settings.areas);
 const backlogCount=tasks.filter(task=>taskCategory(task,date)==='backlog').length;
 for(const group of ['today','past','backlog'] as const){
  if(group==='backlog'&&!backlog)continue;
  const rows:PrintRow[]=[];
  for(const task of tasks){
   const kind=taskCategory(task,date);
   if((kind==='overdue'?'past':kind)!==group)continue;
   const due=task.dueDate;
   const suffix=due?' · '+(due<date?t('statistics.overdue'):t('tasks.deadline'))+' '+displayDate(due):'';
   rows.push({title:task.title+suffix,areaId:task.areaId,featured:task.featured===true,detail:settings.areas.find(a=>a.id===task.areaId)?.title,checked:false});
  }
  if(rows.length)left.push({name:group==='today'?t('tasks.title'):group==='past'?t('tasks.fromPastDays'):t('tasks.noPlannedDay'),rows,icon:'check'});
 }
 const entries=store.all('checkin').filter(c=>c.date===date);
 const names:Record<DefinitionType,string>={morning:t('routines.morning'),evening:t('routines.evening'),habit:t('habits.title'),workout:t('workouts.workout')};
 for(const type of ['habit','morning','workout','evening'] as const){
  const sections=type==='habit'?left:right;
  const items:PrintRow[]=[];
  const defs=orderedDefinitions(store.all('definition').filter(d=>d.type===type),settings.definitionOrder?.[type]);
  for(const d of defs){
   const version=definitionAt(d,date);
   const saved:Checkin[]=entries.filter(c=>c.definitionId===d.id);
   if(!version||!version.weekdays.includes(weekday(date)))continue;
   for(const data of saved.length?saved:[version]){
    const rows=data.items.map(i=>({title:i.title,checked:'states' in data&&!!data.states[i.id]}));
    if(type==='workout')right.push({name:names[type],subtitle:data.title,icon:type,rows});
    else items.push(...rows);
   }
  }
  if(items.length)sections.push({name:names[type],icon:type,rows:items});
 }
 return {date,left,right,forecast,backlogCount};
}
