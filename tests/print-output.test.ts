import test from 'node:test';
import assert from 'node:assert/strict';
import {renderPrint,wrap} from '../src/print-layout';
import {printPdf} from '../src/print-pdf';
import {printDialog} from '../src/ui/day-print';
import {defaultSettings} from '../src/settings';
import {period} from '../src/periods';
import {LANGUAGES,currentLanguage,currentLocale,setLanguage,t,displayDate} from '../src/i18n';
import {printDay} from '../src/day-print';
import {base,newTask} from '../src/domain';
import type {PlannerStore} from '../src/model';
import type {WidgetActions} from '../src/ui/widget';

// A deterministic recording context. Real pixels are checked separately in sample PDFs.
function recorder(){
 const labels:string[]=[],timeColumn:string[]=[];
 const stars:number[][]=[],dividers:number[]=[],slashes:number[][]=[];
 const positions=new Map<string,number>();
 let path:number[]=[];

 const ink=new Map<string,{font:string,color:string}>();
 const create=()=>{
  const ctx=new Proxy({
   beginPath:()=>{path=[];},moveTo:(x:number,y:number)=>path.push(x,y),lineTo:(x:number,y:number)=>path.push(x,y),
   fill:()=>stars.push(path),stroke:()=>{
    if(path.length===4&&Math.abs(path[1]-path[3]-4.2)<1e-6&&Math.abs(path[2]-path[0]-2.2)<1e-6){
     if(slashes.length%2===0)dividers.push(labels.length);
     slashes.push(path);
    }
   },
   measureText:(s:string)=>({width:s.length*5}),fillText:(s:string,_x:number,y:number)=>{
   assert.ok(y>0&&y<842);labels.push(s);positions.set(s,y);if(_x===36&&y>110)timeColumn.push(s);
   const context=ctx as unknown as CanvasRenderingContext2D;
   ink.set(s,{font:context.font,color:String(context.fillStyle)});
  }},{get:(target,k)=>Reflect.get(target,k)??(()=>{})});
  return {getContext:()=>ctx,toDataURL:()=>'data:image/jpeg;base64,/9j/2Q=='} as unknown as HTMLCanvasElement;
 };
 return {create,labels,ink,stars,dividers,slashes,positions,timeColumn};
}
function sample(count:number){
 const rows=Array.from({length:count},(_,i)=>({title:'item-'+i,checked:i===0}));
 return {forecast:false,date:'2026-12-28',left:[{name:'Tasks',icon:'check',rows}],right:[{name:'Workout',icon:'workout',rows:[{title:'Squat 3 × 10',checked:false},{title:'Warm up + pause',checked:false}]}]};
}
test('notes yield to content; every item appears exactly once on overflow',()=>{
 for(const n of [10,30,125]){
  const {create,labels}=recorder();
  const result=renderPrint(sample(n),create,'line');
  assert.equal(result.notes,n===10);
  assert.equal(result.canvases.length>1,n===125);
  assert.deepEqual(labels.filter(x=>x.startsWith('item-')),sample(n).left[0].rows.map(r=>r.title));
  for(const label of ['Squat','3 × 10','Warm up + pause'])assert.ok(labels.includes(label));
 }
});
test('unbroken text wraps without losing characters and empty day retains date',()=>{
 const title='abcdefghijklmnopqrstuvwxyz'.repeat(35);
 assert.equal(wrap(title,27,s=>s.length).join(''),title);
 const {create,labels}=recorder();
 const result=renderPrint({...sample(0),right:[],left:[]},create,'off');
 assert.equal(result.wide,false);assert.equal(result.canvases.length,1);
 assert.ok(labels.some(s=>s.includes('2026')));
});
test('PDF offsets point to each object and A4 page has exactly one image',()=>{
 const {create}=recorder();
 const pdf=Buffer.from(printPdf([create(),create()])).toString('latin1');
 const xref=Number(/startxref\n(\d+)/.exec(pdf)![1]);
 assert.equal(pdf.slice(xref,xref+4),'xref');
 const refs=pdf.slice(xref).split('\n').slice(3,11);
 refs.forEach((v,i)=>assert.ok(pdf.slice(Number(v.slice(0,10))).startsWith((i+1)+' 0 obj')));
 assert.equal(pdf.match(/\/MediaBox \[0 0 595.28 841.89\]/g)?.length,2);
 assert.equal(pdf.match(/\/Subtype \/Image/g)?.length,2);
});
test('preview, changing options, retry and close do not write; explicit PDF action writes once',async()=>{
 const buttons=new Map<string,()=>void>();
 let prints=0,saves=0,closes=0;
 const {create}=recorder();
 function node(tag:string):any{
  const append=()=>{};
  const n:any={append,replaceChildren:append,setAttribute:append,isConnected:true,
   classList:{toggle:append},querySelector:()=>null,createEl:node,ownerDocument:{createTextNode:(data:string)=>{n.textContent=data;return {data};},defaultView:{createFragment:()=>({createEl:node})}},
   addEventListener:(name:string,run:()=>void)=>buttons.set(name==='change'?tag:n.textContent,run)};
  if(tag==='canvas')return create();
  if(tag==='iframe'){
   n.contentDocument={body:{append},head:{append}};
   n.contentWindow={print:()=>prints++};
  }
  return n;
 }
 const settings=defaultSettings();settings.decoration.enabled=false;
 const actions={issues:()=>[],savePrint:async(d:string,bytes:ArrayBuffer)=>{
  assert.equal(d,'2026-12-28');assert.ok(bytes.byteLength>200);saves++;return 'saved';
 }} as unknown as WidgetActions;
 const dispose=printDialog(node('div'),()=>closes++,{all:()=>[]} as unknown as PlannerStore,settings,period('day','2026-12-28'),actions);
 buttons.get('select')!();buttons.get('input')!();
 buttons.get(t('print.go'))!();buttons.get(t('print.go'))!();
 assert.equal(prints,2);assert.equal(saves,0);
 buttons.get(t('print.save'))!();await new Promise<void>(resolve=>setImmediate(resolve));
 assert.equal(saves,1);
 buttons.get(t('common.close'))!();assert.equal(closes,1);dispose();
});

test('selected day only, no print timestamp, black bold event titles and 300 dpi for A4',()=>{
 const {create,labels,ink}=recorder();
 const date='2026-12-30';
 const day={...sample(1),date,left:[{name:'Events',icon:'clock',rows:[{time:'08:00–09:00',title:'Exercise'}]}]};
 const {canvases}=renderPrint(day,create,'off');
 assert.deepEqual([canvases[0].width,canvases[0].height],[2480,3508]);
 assert.ok(labels.includes(displayDate(date,{day:'numeric',month:'long',year:'numeric'}).replace(/\s\u0433\.$/,'')));
 assert.deepEqual(labels.filter(x=>/\d\d:\d\d/.test(x)),['08:00–09:00']);
 for(const title of ['Exercise','08:00–09:00','Squat']){
  assert.equal(ink.get(title)?.color,'#000');assert.match(ink.get(title)!.font,/bold/);
 }
 assert.equal(labels.at(-1),'M A N I F E S T');
});

test('preview hides an empty backlog, paginates without losing print pages and toggles zoom',()=>{
 const listeners=new Map<string,()=>void>(),nodes:any[]=[];
 const {create}=recorder();
 const note='2026-12-28';
 let printed=0;
 function node(tag:string):any{
  if(tag==='canvas')return create();
  const n:any={tag,isConnected:true,append:(child:unknown)=>{n.child=child;},replaceChildren:()=>{n.child=null;},
   setAttribute:(name:string,value:string)=>{n[name]=value;},classList:{toggle:(key:string,v:boolean)=>{n[key]=v;}},
   querySelector:()=>null,createEl:node,ownerDocument:{createTextNode:(data:string)=>{n.textContent=data;return {data};},defaultView:{createFragment:()=>({createEl:node})}},
   addEventListener:(name:string,run:()=>void)=>listeners.set(name==='change'?tag:n.textContent,run)};
  nodes.push(n);
  if(tag==='iframe'){
   n.contentDocument={body:{append:()=>printed++},head:{append:()=>{}}};
   n.contentWindow={print:()=>{}};
  }
  return n;
 }
 const settings=defaultSettings();settings.decoration.enabled=false;
 const tasks=Array.from({length:80},(_,i)=>newTask({areaId:'work',plannedDate:note,title:'Item '+i},'2026-12-26T14:00:00+03:00'));
 const store={all:(k:string)=>k==='task'?tasks:[]} as unknown as PlannerStore;
 const dispose=printDialog(node('div'),()=>{},store,settings,period('day',note),{issues:()=>[]} as unknown as WidgetActions);
 const optional=nodes.find(n=>n.className==='lp-print-backlog'),preview=nodes.find(n=>n.className==='lp-print-preview');
 assert.equal(optional.hidden,true);
 const first=preview.child;assert.ok(first);
 listeners.get('›')!();assert.notEqual(preview.child,first);
 listeners.get('‹')!();assert.equal(preview.child,first);
 listeners.get(t('print.zoom'))!();assert.equal(preview['is-enlarged'],true);
 listeners.get(t('print.zoom'))!();assert.equal(preview['is-enlarged'],false);
 listeners.get(t('print.go'))!();assert.ok(printed>1);
 tasks.push(newTask({areaId:'work',title:'Later'},'2026-12-26T14:00:00+03:00'));
 listeners.get('select')!();
 assert.equal(optional.hidden,false);
 assert.equal(optional.child.textContent,t('print.backlog')+' (1)');dispose();
});

test('stars inside the left column do not repeat on wrapped titles; only task area transitions get a divider',()=>{
 const {create,labels,stars,dividers}=recorder();
 const section={name:'Tasks',icon:'check',rows:[
  {title:'First',checked:false,areaId:'family',detail:'A'},
  {title:'Second',checked:false,areaId:'family',detail:'A'},
  {title:'Long '.repeat(24)+'end',checked:false,areaId:'work',detail:'A',featured:true}
 ]};
 const events={name:'Events',icon:'clock',rows:[{time:'12:30–13:00',title:'Meeting',featured:true},{time:'14:30–15:00',title:'Other'}]};
 renderPrint({...sample(0),left:[events,section],right:[]},create,'off');
 assert.equal(stars.length,2);
 for(const points of stars){
  assert.equal(points.length,20);
  assert.ok(points.filter((_,i)=>!(i%2)).every(x=>x>=295&&x<=307));
 }
 assert.equal(dividers.length,1);
 assert.equal(labels[dividers[0]-2],'Second');
 assert.ok(labels.some(label=>label.endsWith('end')));
});
test('task area dividers never appear immediately after a repeated page heading',()=>{
 const {create,labels,dividers}=recorder();
 const day=sample(100);
 const rows=day.left[0].rows.map((r,i)=>({...r,areaId:'area-'+i}));
 const result=renderPrint({...day,left:[{...day.left[0],rows}],right:[]},create,'off');
 assert.ok(result.canvases.length>1);
 assert.equal(dividers.length,rows.length-result.canvases.length);
 assert.ok(dividers.every(i=>labels[i-1]!=='Tasks'));
});

test('approved horizontal steps survive unequal group heights and preserve task positions',()=>{
 const rows=['a','a','b','b','c','c','d','e'].map((areaId,i)=>({
  title:i===4?'Wrapped '.repeat(7)+'title':'task-'+i,checked:false,areaId
 }));
 const section={name:'Tasks',icon:'check',rows};
 const day={...sample(0),left:[section,{...section,name:'Older',rows:[rows[0],rows[2]]}],right:[]};
 const marked=recorder(),plain=recorder();
 renderPrint(day,marked.create,'off');
 renderPrint({...day,left:day.left.map(s=>({...s,rows:s.rows.map(r=>({...r,areaId:'one'}))}))},plain.create,'off');
 assert.deepEqual(marked.positions,plain.positions);
 assert.equal(plain.slashes.length,0);
 assert.equal(marked.slashes.length,10);
 const centers=marked.slashes.filter((_,i)=>i%2===0).map((a,i)=>{
  const b=marked.slashes[i*2+1];
  assert.ok(Math.abs(b[0]-a[0]-3.2)<1e-6);
  assert.equal(a[1],b[1]);
  return Math.round((a[0]+b[2])*500)/1000;
 });
 assert.deepEqual(centers,[85.625,148.875,212.125,275.375,180.5]);
});

test('print uses the chosen locale for all sheet labels, dates and deadlines, preserving stored titles',()=>{
 const initial=currentLanguage(),settings=defaultSettings('en'),date='2026-09-30',p=period('day',date);
 const task=newTask({areaId:'work',title:'MiXeD',plannedDate:date,dueDate:date},'2026-09-27T13:00:00+03:00');
 const records=[task,{...base('event'),kind:'event',title:'Saved event',allDay:true,start:date,end:'2026-10-01',timezone:'Europe/Moscow',areaId:'family'},
  ...['morning','habit','evening','workout'].map(type=>({...base('program-'+type),kind:'definition',type,versions:[
   {effectiveDate:date,title:'Saved title',weekdays:[3],items:[{id:'one',title:'Saved item'}]}]}))];
 const store={all:(k:string)=>records.filter(r=>r.kind===k)} as unknown as PlannerStore;
 const snapshot=JSON.stringify(records);
 try{
  for(const lang of LANGUAGES){
   setLanguage(lang);
   const {labels,create,timeColumn}=recorder();
   const day=printDay(store,settings,p,date);
   const result=renderPrint(day,create,'line');
   assert.equal(result.canvases.length,1,lang);
   for(const key of ['print.schedule','tasks.title','habits.title','routines.morning','routines.evening','workouts.workout','print.notes'] as const){
    assert.ok(labels.includes(t(key)),lang+' '+key);
   }
   const text=labels.join(' ');
   assert.ok(timeColumn.join(' ').startsWith(t('events.allDay')),lang);
   for(const part of ['MiXeD','Saved event','Saved item','Saved title',t('tasks.deadline'),displayDate(date),displayDate(date,{weekday:'long'}).toLocaleUpperCase(currentLocale())]){
    assert.ok(text.includes(part),lang+' '+part);
   }
   assert.equal(JSON.stringify(records),snapshot);
  }
 }finally{setLanguage(initial);}
});
