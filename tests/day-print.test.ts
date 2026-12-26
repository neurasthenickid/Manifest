import test from 'node:test';
import assert from 'node:assert/strict';
import {printDay,printCover} from '../src/day-print';
import {defaultSettings} from '../src/settings';
import {period} from '../src/periods';
import {styleKey,plainStyle} from '../src/appearance';
import {newTask,base} from '../src/domain';
import {planFor,dailyTasks} from '../src/task-planning';
import type {PlannerStore,PlannerRecord,Definition} from '../src/model';
const date='2026-12-28',p=period('day',date),today='2026-12-27',now=new Date(2026,11,27,22,15);
const all=(records:PlannerRecord[])=>({all:(kind:string)=>records.filter(r=>r.kind===kind)}) as Pick<PlannerStore,'all'>;
test('night print uses morning on same scene and selected calendar season',()=>{
 const s=defaultSettings(),before=JSON.stringify(s);
 assert.equal(printCover(s,p,now,()=>true)?.file,'collection/novgorod-millennium-winter-morning.webp');
 assert.equal(JSON.stringify(s),before);
 assert.equal(now.getHours(),22);
 assert.equal(printCover(s,p,now,f=>!f.includes('morning')),undefined);
 s.decoration.notes[styleKey(p)]={...plainStyle(),preset:'scene-moscow'};
 assert.equal(printCover(s,p,new Date(2026,6,9,23),()=>true)?.file,'collection/moscow-winter-morning.webp');
 s.decoration.notes[styleKey(p)].bannerPath='Media/custom.png';
 assert.deepEqual(printCover(s,p,now,()=>true),{file:'Media/custom.png',builtin:false});
 s.decoration.enabled=false;
 assert.equal(printCover(s,p,now,()=>true),undefined);
});
test('tomorrow anticipates open tasks once, excludes hidden IDs on that date and never changes the live day',()=>{
 const task=(d:string)=>newTask({areaId:'work',title:d,plannedDate:d,planPeriod:planFor('day',d)},'2026-12-26T14:00:00+03:00',undefined,'2026-12-26');
 const old=task(today),records:PlannerRecord[]=[old,old,task(date),task('2026-12-29')];
 const raw=JSON.stringify(records),titles=()=>printDay(all(records),defaultSettings(),p,today).left.flatMap(s=>s.rows.map(r=>r.title));
 assert.deepEqual(titles(),[date,today]);assert.equal(JSON.stringify(records),raw);
 assert.equal(dailyTasks([old],date,today).length,0);
 records.push({...base('hidden'),kind:'visibility',taskId:old.id,hidden:true,noteDate:today});
 assert.deepEqual(titles(),[date,today]);
 records.push({...base('hidden2'),kind:'visibility',taskId:old.id,hidden:true,noteDate:date});
 assert.deepEqual(titles(),[date]);
});
test('print respects workout schedule and snapshot, recurring event and midnight boundary',()=>{
 const d:Definition={...base('workout-a'),type:'workout',kind:'definition',versions:[{effectiveDate:today,title:'Full',weekdays:[1],items:[{id:'a',title:'Lift 3 × 10'}]}]};
 const records:PlannerRecord[]=[d,{...base('evt'),schemaVersion:2,kind:'event',title:'Late',start:today+'T23:15',end:date+'T00:00',allDay:false,areaId:'work',timezone:'Europe/Moscow',recurrence:{frequency:'daily'}}];
 const day=()=>printDay(all(records),defaultSettings(),p,today);
 assert.equal(day().right[0].rows[0].title,'Lift 3 × 10');
 assert.equal(day().left[0].rows[0].time,'23:15–24:00');
 assert.equal(printDay(all(records),defaultSettings(),period('day',today),today).right.length,0);
 records.push({...base('saved'),kind:'checkin',date,definitionType:'workout',definitionId:d.id,states:{a:true},title:'Saved',items:[{id:'a',title:'Original'}],finalized:true,comment:''});
 assert.deepEqual(day().right[0].rows,[{title:'Original',checked:true}]);
});

test('undated tasks are counted after hiding, optional and never rescheduled',()=>{
 const a=newTask({areaId:'work',title:'A'},'2026-12-26T14:00:00+03:00');
 const b=newTask({areaId:'work',title:'B'},'2026-12-26T14:00:00+03:00');
 const source=all([a,b,{...base('hide'),kind:'visibility',taskId:b.id,noteDate:date,hidden:true}]);
 const day=printDay(source,defaultSettings(),p,today);
 assert.equal(day.backlogCount,1);assert.equal(day.left.length,0);
 const extra=printDay(source,defaultSettings(),p,today,true);
 assert.deepEqual(extra.left.flatMap(g=>g.rows.map(r=>r.title)),['A']);
 const future=printDay(source,defaultSettings(),p,'2026-12-26',true);
 assert.equal(future.backlogCount,1);
 assert.equal(future.forecast,false);
 assert.equal(a.plannedDate,undefined);
});

test('stars follow the individual event occurrence and the historical task snapshot',()=>{
 const task=newTask({areaId:'work',title:'Report',featured:true,plannedDate:date},'2026-12-26T14:00:00+03:00');
 const ordinary=newTask({areaId:'family',title:'Call',plannedDate:date},'2026-12-26T14:00:00+03:00');
 const fields={title:'Practice',start:date+'T12:30',end:date+'T13:00',allDay:false,areaId:'work',timezone:'Europe/Moscow'};
 const event={...base('event-a'),...fields,schemaVersion:2 as const,kind:'event' as const,featured:true,recurrence:{frequency:'daily' as const},
  exceptions:{'2026-12-29':{deleted:false as const,fields:{...fields,start:'2026-12-29T12:30',end:'2026-12-29T13:00',featured:false}}}};
 const records:PlannerRecord[]=[event,task,ordinary,{...base('holiday'),kind:'event',title:'Holiday',areaId:'home',timezone:'Europe/Moscow',start:date,end:'2026-12-29',allDay:true,featured:true}];
 const raw=JSON.stringify(records);
 const rows=(when:string)=>printDay(all(records),defaultSettings(),period('day',when),today).left.flatMap(section=>section.rows);
 assert.deepEqual(rows(date).map(r=>[r.title,r.featured,r.areaId]),[
  ['Holiday',true,undefined],['Practice',true,undefined],['Call',false,'family'],['Report',true,'work']
 ]);
 assert.equal(rows('2026-12-29').find(r=>r.title==='Practice')?.featured,false);
 assert.equal(JSON.stringify(records),raw);
});
