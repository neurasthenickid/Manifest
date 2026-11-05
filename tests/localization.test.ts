import test from 'node:test';
import assert from 'node:assert/strict';
import {LANGUAGES,catalogs,baseLanguage,resolveLanguage,setLanguage,currentLanguage,t,translate,displayDate,displayPercent,message} from '../src/i18n';
import {normalizeSettings,defaultSettings} from '../src/settings';
import {period,addDays} from '../src/periods';
import {areaNoteFile} from '../src/areas';
import {messages} from '../src/i18n/messages';
import {NotesService} from '../src/notes';
import {freeNotesPosition} from '../src/ui/free-notes-position';
import type {FileIO} from '../src/storage';

const placeholders=(value:unknown):string[]=>[...new Set((typeof value==='string'?[value]:Object.values(value as object)).flatMap(s=>[...String(s).replace(/\{\{[^{}]*\}\}/g,'').matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(m=>m[1])))].sort();
test('all eight bundled catalogs have complete nonempty messages and matching parameters',()=>{
 const keys=messages.map(row=>row[0]);assert.equal(new Set(keys).size,keys.length);
 for(const lang of LANGUAGES){assert.deepEqual(Object.keys(catalogs[lang]),keys);for(const key of keys){const value=catalogs[lang][key];for(const text of typeof value==='string'?[value]:Object.values(value)){assert(text.trim(),lang+':'+key);assert(!/[\uFFFD\uD800-\uDFFF]/u.test(text),lang+':'+key+' Unicode');}assert.deepEqual(placeholders(value),placeholders(catalogs.en[key]),lang+':'+key);}}
});
test('regional Obsidian languages use their base language; unsupported languages use English',()=>{
 for(const [raw,wanted] of [['de-DE','de'],['pt-BR','pt'],['pt-PT','pt'],['fr_CA','fr'],['NL-nl','nl'],['ru','ru'],['es-MX','es'],['pl-PL','pl'],['ja','en'],['','en']] as const)assert.equal(baseLanguage(raw),wanted);
 assert.equal(resolveLanguage('auto','de-DE'),'de');assert.equal(resolveLanguage('ru','de-DE'),'ru');
});
test('new installation defaults to Obsidian auto; existing settings preserve Russian and data names',()=>{
 const fresh=normalizeSettings(null,{obsidianLanguage:'de-DE'});assert.equal(fresh.language,'auto');assert.equal(fresh.areas[0].title,'Familie');
 const old=defaultSettings();delete (old as Partial<typeof old>).language;old.areas[0].title='Семья — мой текст';old.areas[0].enabled=false;
 const before=structuredClone(old),upgraded=normalizeSettings(old,{obsidianLanguage:'de-DE'});assert.equal(upgraded.language,'ru');assert.deepEqual(upgraded.areas,before.areas);assert.deepEqual(upgraded.folders,before.folders);assert.deepEqual(old,before);
 const changed=normalizeSettings({...upgraded,language:'fr'},{obsidianLanguage:'en'});assert.equal(changed.language,'fr');assert.deepEqual(changed.areas,upgraded.areas);assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(changed))).areas,changed.areas);assert.equal(normalizeSettings(JSON.parse(JSON.stringify(changed))).language,'fr');
});
test('plural categories preserve Russian and Polish forms at the requested boundaries',()=>{
 const counts=[0,1,2,5,11,21,22,25];
 assert.deepEqual(counts.map(count=>translate('ru','tasks.count',{count})),['0 задач','1 задача','2 задачи','5 задач','11 задач','21 задача','22 задачи','25 задач']);
 assert.deepEqual(counts.map(count=>translate('pl','tasks.count',{count})),['0 zadań','1 zadanie','2 zadania','5 zadań','11 zadań','21 zadań','22 zadania','25 zadań']);
 for(const lang of LANGUAGES)for(const count of counts)assert(translate(lang,'tasks.count',{count}).includes(String(count)));
});
test('missing translation safely falls back to complete English without leaking a key',()=>{
 const saved=catalogs.de['common.save'];try{delete (catalogs.de as Partial<typeof catalogs.de>)['common.save'];assert.equal(translate('de','common.save'),'Save');}finally{catalogs.de['common.save']=saved;}
});
test('display locale never changes calendar arithmetic, file keys, area-note paths or stored settings',()=>{
 const dates=['2026-12-31','2027-01-01','2024-02-29','2026-03-31'],settings=normalizeSettings({}),before=JSON.stringify(settings),identities=dates.flatMap(date=>['day','week','month','quarter','year'].map(type=>period(type as 'day',date).key)),paths=settings.areas.map(areaNoteFile);
 try{for(const lang of LANGUAGES){setLanguage(lang);for(const date of dates){const actual=displayDate(date,{year:'numeric',month:'2-digit',day:'2-digit'});assert.equal(actual,new Intl.DateTimeFormat({ru:'ru-RU',en:'en-GB',de:'de-DE',fr:'fr-FR',nl:'nl-NL',pl:'pl-PL',es:'es-ES',pt:'pt-PT'}[lang],{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z')));}assert.deepEqual(dates.flatMap(date=>['day','week','month','quarter','year'].map(type=>period(type as 'day',date).key)),identities);assert.deepEqual(settings.areas.map(areaNoteFile),paths);assert.equal(JSON.stringify(settings),before);assert.equal(addDays('2024-02-29',1),'2024-03-01');assert(!displayPercent(50).includes('undefined'));}}finally{setLanguage('ru');}
});
test('explicit live messages re-evaluate without changing data values',()=>{
 const label=message('common.save'),name='Сохранить';try{setLanguage('en');assert.equal(label.read(),'Save');setLanguage('de');assert.equal(label.read(),'Speichern');assert.equal(name,'Сохранить');assert.equal(currentLanguage(),'de');}finally{setLanguage('ru');}
});
test('new stock notes use the selected language; old notes, paths and custom templates are preserved',async()=>{
 class MemoryIO implements FileIO{files=new Map<string,string>();writes=0;async read(p:string){return this.files.get(p)??null;}async write(p:string,text:string){this.writes++;this.files.set(p,text);}async create(p:string,text:string){if(this.files.has(p))return false;await this.write(p,text);return true;}async mkdir(){}async list(prefix:string){return [...this.files.keys()].filter(p=>!prefix||p.startsWith(prefix+'/'));}}
 try{for(const lang of LANGUAGES){setLanguage(lang);const io=new MemoryIO(),settings=normalizeSettings(null,{obsidianLanguage:lang}),notes=new NotesService(io,'Planner',()=>settings);const first=await notes.ensurePeriod('day','2026-12-31');assert(io.files.get(first)!.includes('## '+translate(lang,'notes.free')));assert(freeNotesPosition(io.files.get(first)!));assert.equal(settings.areas[0].id,'family');assert(io.files.has('Planner/Areas/Семья.md'));const original=new Map(io.files),writes=io.writes;setLanguage('pl');await notes.ensurePeriod('day','2026-12-31');assert.equal(io.writes,writes);assert.deepEqual(io.files,original);
   const next=await notes.ensurePeriod('day','2027-01-01');assert(io.files.get(next)!.includes('## '+translate('pl','notes.free')));for(const [path,content] of original)assert.equal(io.files.get(path),content);
   const path='Planner/Templates/Daily.md',custom=io.files.get(path)!+'\nМой собственный текст [[Личная ссылка]]\n';io.files.set(path,custom);setLanguage('fr');const third=await notes.ensurePeriod('day','2027-01-02');assert(io.files.get(third)!.includes('Мой собственный текст [[Личная ссылка]]'));assert.equal(io.files.get(path),custom);
  }}finally{setLanguage('ru');}
});
// Type regressions: semantic keys and required interpolation parameters are checked by tsc.
if(false){
 // @ts-expect-error unknown semantic key
 t('unknown.message');
 // @ts-expect-error missing count
 t('tasks.count');
 // @ts-expect-error count must be numeric
 t('tasks.count',{count:'two'});
 // @ts-expect-error unknown interpolation argument
 t('tasks.count',{count:2,other:1});
}

import {parseInputDate} from '../src/ui/date-input';
import {localizedError} from '../src/i18n';
import {monthCardWeeks} from '../src/month-cards';
test('all supported display dates round-trip without shifting a calendar day or machine key',()=>{
 const previous=currentLanguage();try{for(const language of LANGUAGES){setLanguage(language);for(const day of ['2026-12-31','2027-01-01','2028-02-29']){assert.equal(parseInputDate(displayDate(day)),day);assert.equal(parseInputDate(day),day);}assert.equal(parseInputDate('31.12.2026'),'2026-12-31');for(const invalid of ['31/02/2026','13/13/2026','2026-02-29','tomorrow'])assert.throws(()=>parseInputDate(invalid));}}finally{setLanguage(previous);}
});
test('localized errors retain class and interpolation snapshots while changing language',()=>{
 class Conflict extends Error{readonly code='conflict';}let count=2;const error=localizedError(message('tasks.count',{count}),text=>new Conflict(text));count=9;
 setLanguage('ru');assert.match(error.message,/2 задачи/);setLanguage('en');assert.equal(error.message,'2 tasks');assert(error instanceof Conflict);assert.equal(error.code,'conflict');setLanguage('ru');
});
test('plural session and day labels cover every requested boundary in all languages',()=>{
 for(const language of LANGUAGES)for(const count of [0,1,2,5,11,21,22,25])for(const key of ['activity.sessionCount','activity.recordedDayCount','calendar.moreFavorites','tasks.jump.listBelow','tasks.jump.boardAbove'] as const){const label=translate(language,key,{count});assert(label.includes(String(count)));assert(!/[{}]/.test(label));}
 const weeks=monthCardWeeks('2026-11-01'),outside=weeks.flatMap(w=>w.groups).find(g=>g.outside)!;const dates=JSON.stringify(weeks.map(w=>w.groups.map(g=>g.dates)));setLanguage('en');assert.match(outside.label,/oct/i);assert.equal(JSON.stringify(weeks.map(w=>w.groups.map(g=>g.dates))),dates);setLanguage('ru');assert.match(outside.label,/окт/i);
});
import {newTask,base,validateRecord} from '../src/domain';
import {writeTodo,todoFields} from '../src/integrations/vtodo';
import {writeEvent,readEvent} from '../src/integrations/ical';
import {DavTimeout,DavConflict} from '../src/integrations/caldav';
import {HeaderCollection} from '../src/headers/collection';
import type {CalendarEvent} from '../src/model';
test('changing locale never changes CalDAV fields, UID, machine dates or serialized user records',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,10,5,9)});
 const task=newTask({title:'Семья',description:'Без времени',areaId:'work',plannedDate:'2026-12-31',dueDate:'2027-01-01'},'2026-11-05T09:00:00+03:00');
 const event:CalendarEvent={...base('locale-event'),kind:'event',title:'Сегодня',start:'2026-12-31T23:00:00',end:'2027-01-01T00:00:00',allDay:false,timezone:'Europe/Moscow',areaId:'work'};
 const area={title:'Семья'},before=JSON.stringify([task,event]),expected=[writeTodo(task,'stable@todo',area),todoFields(task,area),writeEvent(event,'stable@event')];
 try{for(const language of LANGUAGES){setLanguage(language);assert.deepEqual([writeTodo(task,'stable@todo',area),todoFields(task,area),writeEvent(event,'stable@event')],expected);assert.equal(JSON.stringify([task,event]),before);assert.equal(readEvent(expected[2],'work').event.title,'Сегодня');}}finally{setLanguage('ru');}
});
test('live validation reasons and connection error subclasses keep their meaning across languages',()=>{
 setLanguage('ru');let failure:Error|undefined;try{validateRecord({...newTask({title:'User text',areaId:'work'}),title:''});}catch(error){failure=error as Error;}
 assert(failure);assert.match(failure.message,/название задачи/);const timeout=new DavTimeout(),conflict=new DavConflict();setLanguage('en');assert.equal(failure.message,'Invalid record: task title');assert(timeout instanceof DavTimeout);assert(conflict instanceof DavConflict);assert.match(timeout.message,/timed out/);assert.match(conflict.message,/Choose a version/);setLanguage('ru');
});
test('literal template placeholders survive translation and English fallback uses English plurals',()=>{
 for(const language of LANGUAGES)assert(translate(language,'notes.templateMetadata').includes('{{date}}'));
 const before=catalogs.fr['tasks.count'];try{catalogs.fr['tasks.count']='';assert.equal(translate('fr','tasks.count',{count:0}),'0 tasks');}finally{catalogs.fr['tasks.count']=before;}
});
test('a header collection already checking files updates its message without repeating IO',async()=>{
 let release:()=>void=()=>{},reads=0;const wait=new Promise<void>(resolve=>release=resolve);const collection=new HeaderCollection({read:async()=>{reads++;await wait;return null;},readBinary:async()=>null,write:async()=>{},writeBinary:async()=>{},mkdir:async()=>{}},'.obsidian/plugins/life-planner',{manifest:async()=>{throw Error('not requested');},image:async()=>{throw Error('not requested');}});
 setLanguage('ru');const ready=collection.initialize();assert.equal(collection.state.phase,'checking');assert.match(collection.state.message,/Проверка/);const count=reads;setLanguage('de');assert.match(collection.state.message,/geprüft/);assert.equal(reads,count);release();await ready;assert.equal(collection.state.phase,'missing');assert.equal(collection.state.message,translate('de','headers.notDownloaded'));setLanguage('ru');
});
