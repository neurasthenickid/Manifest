/** Synthetic, schema-valid records shared by browser QA and the isolated demo vault. */
import {base,newTask,changeTask,newCheckin,dayRatingId,dailyAreaRatingId} from '../src/domain';
import {period} from '../src/periods';
import type {Definition,PlannerRecord} from '../src/model';
export const DEMO_DAY='2026-11-05';
export function localizationFixtureRecords():PlannerRecord[]{
 const records:PlannerRecord[]=[];
 for(const [i,status] of ['todo','doing','done'].entries()){
  const task={...newTask({title:i===0?'Семья':(i===1?'User task doing — Vorbereitung einer mehrsprachigen Präsentation für die nächste Besprechung, mit zusätzlichen Notizen und Anhängen':`User task ${status}`),description:'User text: Без времени',areaId:['family','work','study'][i],plannedDate:DEMO_DAY,planPeriod:{type:'day',date:DEMO_DAY}},'2026-11-01T09:00:00+03:00'),id:'demo-task-'+i};
  records.push(status==='todo'?task:changeTask(task,{status:status as 'doing'|'done'},'2026-11-05T08:00:00+03:00',DEMO_DAY,DEMO_DAY));
 }
 for(const type of ['week','month','quarter','year'] as const){const p=period(type,DEMO_DAY);records.push({...newTask({title:`User ${type} plan`,areaId:'self',planPeriod:{type,date:p.start}},'2026-01-01T09:00:00+03:00'),id:'demo-plan-'+type});}
 const earlier='2026-11-03',earlierTask={...newTask({title:'User completed task on an earlier day',areaId:'family',plannedDate:earlier,planPeriod:{type:'day',date:earlier}},'2026-11-01T09:00:00+03:00'),id:'demo-task-earlier'};
 records.push(changeTask(earlierTask,{status:'done'},earlier+'T15:00:00+03:00',earlier,earlier));
 records.push({...base('demo-timed-event'),kind:'event',title:'User calendar event',start:DEMO_DAY+'T10:00:00',end:DEMO_DAY+'T11:30:00',allDay:false,timezone:'Europe/Moscow',areaId:'work'});
 records.push({...base('demo-all-day-event'),kind:'event',title:'User all-day event',start:DEMO_DAY,end:'2026-11-06',allDay:true,timezone:'Europe/Moscow',areaId:'family'});
 for(const type of ['habit','morning','evening','workout'] as const){
  const definition:Definition={...base('demo-'+type),kind:'definition',type,versions:[{effectiveDate:'2026-01-01',title:`User ${type} name`,weekdays:[1,2,3,4,5,6,7],items:(type==='habit'?['one']:['one','two']).map(id=>({id,title:'User item '+id}))}]};
  records.push(definition);
  for(const date of ['2026-11-02','2026-11-03',DEMO_DAY]){const c=newCheckin(definition,date);records.push({...c,states:{one:true},finalized:true,comment:'User comment'});}
 }
 records.push({...base(dayRatingId(DEMO_DAY)),kind:'day-rating',date:DEMO_DAY,value:72});
 for(const [i,areaId] of ['family','home','work','study','self'].entries())records.push({...base(dailyAreaRatingId(DEMO_DAY,areaId)),kind:'daily-area-rating',date:DEMO_DAY,areaId,areaTitle:'Saved user area '+areaId,value:5+i,policyVersion:2});
 return records;
}
