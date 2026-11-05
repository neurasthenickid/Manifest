import {displayNumber} from '../i18n';
import {t as i18nT} from '../i18n';
import {displayDate as formatDate} from '../i18n';

import {liveText as uiLiveText,readText as uiReadText,setAttribute as uiSetAttr} from '../i18n';
import { addDays, dates, period, weekday, today } from '../periods';
import { button,el } from './elements';
export function miniCalendarRange(date:string){const month=period('month',date);return{start:addDays(month.start,1-weekday(month.start)),end:addDays(month.end,(8-weekday(month.end))%7)};}
export function renderMiniCalendar(parent:HTMLElement,date:string,open:(type:'day'|'week'|'month',date:string)=>void,selected?:string,exists?:(date:string)=>boolean) {
 const month=period('month',date),box=el('section',parent,undefined,'lp-mini-month');
 const label=uiLiveText(()=>formatDate(month.start,{month:'long',year:'numeric'}));
 button(box,uiLiveText(()=>uiReadText(label)),()=>open('month',month.start),'lp-mini-title');
 const grid=el('div',box,undefined,'lp-mini-grid');el('span',grid,uiLiveText(()=>uiReadText('№')),'lp-mini-week-label');
 for(let index=0;index<7;index++)el('span',grid,uiLiveText(()=>formatDate(addDays('2026-11-02',index),{weekday:'short'})),'lp-mini-week-label');
 const {start:first,end:last}=miniCalendarRange(date);
 for(let d=first;d<last;d=addDays(d,7)){
  const week=period('week',d),w=button(grid,uiLiveText(()=>uiReadText(week.key.split('-W')[1])),()=>open('week',d),'lp-mini-week');uiSetAttr(w,'aria-label',uiLiveText(()=>uiReadText(i18nT("calendar.weekNamed",{p0:week.key}))));
  for(const day of dates(d,addDays(d,7))){
   const b=button(grid,uiLiveText(()=>uiReadText(displayNumber(Number(day.slice(8))))),()=>open('day',day),'lp-mini-date');
   b.dataset.date=day;uiSetAttr(b,'aria-label',uiLiveText(()=>uiReadText(formatDate(day))));
   if(day<month.start||day>=month.end)b.classList.add('is-outside');
   if(day===today())b.classList.add('is-today');if(day===selected)b.classList.add('is-selected');
   if(exists?.(day))b.classList.add('has-note');
  }
 }
 return box;
}
