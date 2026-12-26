import './dom-harness';
import {setLanguage,resolveLanguage,validLanguage,currentLanguage,currentLocale,translate,LANGUAGES,type Language,type LanguageSetting} from '../src/i18n';
import {defaultSettings,normalizeSettings,type PlannerSettings} from '../src/settings';
import {RecordStore,type FileIO} from '../src/storage';
import {NotesService} from '../src/notes';
import {PlannerWidget} from '../src/ui/widget';
import {PlannerViewState} from '../src/view-state';
import {acquirePlannerWidth} from '../src/ui/layout';
import {renderSettingsPanel,disposeSettingsPanel} from '../src/ui/settings-panel';
import {PlannerCalendarView} from '../src/ui/sidebar';
import {HeaderCollection,HEADER_CATALOG,type HeaderIO} from '../src/headers/collection';
import {createCloudHarness} from './cloud-harness';
import {TFile} from 'obsidian';
import {period} from '../src/periods';
import type {PeriodType} from '../src/model';
import {localizationFixtureRecords,DEMO_DAY} from './localization-fixture-records';

const prefix='manifest-localization-fixture:',host=document.querySelector<HTMLElement>('#widget')!,settingsHost=document.querySelector<HTMLElement>('#settings')!,sidebarHost=document.querySelector<HTMLElement>('#sidebar')!;
let hostLanguage='ru';
const query=new URL(location.href).searchParams.get('lang'),saved=localStorage.getItem(prefix+'settings');
let settings=normalizeSettings(saved?JSON.parse(saved):defaultSettings(validLanguage(query)&&query!=='auto'?query:'ru'),{obsidianLanguage:hostLanguage});
if(!saved)settings.language=validLanguage(query)?query:'ru';
setLanguage(resolveLanguage(settings.language,hostLanguage));
const io:FileIO={read:async p=>localStorage.getItem(prefix+p),write:async(p,v)=>{localStorage.setItem(prefix+p,v);},list:async p=>Object.keys(localStorage).filter(k=>k.startsWith(prefix+p)&&k!==prefix+'settings').map(k=>k.slice(prefix.length)),mkdir:async()=>{},create:async(p,v)=>{if(localStorage.getItem(prefix+p)!==null)return false;localStorage.setItem(prefix+p,v);return true;},replace:async(p,expected,value)=>{if(localStorage.getItem(prefix+p)!==expected)throw Error('Fixture compare-and-swap conflict');localStorage.setItem(prefix+p,value);}};
const store=new RecordStore(io);await store.load();
if(!store.all('task').length)for(const record of localizationFixtureRecords())await store.save(record,0);
const notes=new NotesService(io,'Planner',()=>settings);await notes.ensureFoundation();
let currentType:PeriodType='day',currentDate=DEMO_DAY,widget:PlannerWidget|undefined,release=()=>{};
const view=new PlannerViewState();
const binary=new Map<string,ArrayBuffer>(),pluginDir='.obsidian/plugins/life-planner',catalog={...HEADER_CATALOG,files:HEADER_CATALOG.files.filter(f=>f.path==='collection/petersburg-autumn-day.webp')};
const headerIO:HeaderIO={read:io.read,write:io.write,mkdir:io.mkdir,readBinary:async p=>{
 if(p.startsWith(pluginDir+'/media/')){const file=p.slice((pluginDir+'/media/').length);if(catalog.files.some(f=>f.path===file)){const r=await fetch('/media/'+file);return r.ok?r.arrayBuffer():null;}}
 return binary.get(p)??null;
},writeBinary:async(p,b)=>{binary.set(p,b);}};
const headers=new HeaderCollection(headerIO,pluginDir,{manifest:async()=>new TextEncoder().encode(JSON.stringify(catalog)).buffer,image:async hash=>{const file=catalog.files.find(f=>f.sha256===hash);if(!file)throw Error('Fixture image missing');return (await fetch('/media/'+file.path)).arrayBuffer();}},catalog);
await headers.initialize();
const style=()=>{host.style.setProperty('--lp-accent',settings.accent);host.style.setProperty('--lp-background',settings.background);};
let printedPdf: {date:string;bytes:number;signature:string}|undefined;
async function mount(type:PeriodType,date=DEMO_DAY){currentType=type;currentDate=date;view.setDate(date);await notes.ensurePeriod(type,date);widget?.destroy();release();host.replaceChildren();style();release=acquirePlannerWidth(host);widget=new PlannerWidget(host,store,period(type,date),{view,settings:()=>settings,saveSettings,
 readPrintImage:async file=>(await fetch('/media/'+file)).arrayBuffer(),
 savePrint:async (day,data)=>{printedPdf={date:day,bytes:data.byteLength,signature:new TextDecoder().decode(data.slice(0,5))};return 'Planner/Exports/'+day+'.pdf';},
 resolveMedia:(file,builtin)=>builtin?'/media/'+file:undefined,openPeriod:mount,openNote:async()=>{},openArea:async id=>{await notes.areaNote(id);},exportData:async()=>{},recover:async()=>{},issues:()=>store.issues.map(i=>i.message)},'all');}
async function saveSettings(next:PlannerSettings){const previous=settings;settings=normalizeSettings(next,{obsidianLanguage:hostLanguage});const languageOnly=previous.language!==settings.language&&JSON.stringify({...previous,language:undefined})===JSON.stringify({...settings,language:undefined});setLanguage(resolveLanguage(settings.language,hostLanguage));localStorage.setItem(prefix+'settings',JSON.stringify(settings));if(JSON.stringify(previous.cloudConnection)!==JSON.stringify(settings.cloudConnection))cloud.connection.settingsChanged();if(!languageOnly){style();widget?.render();}}
const cloud=createCloudHarness(io,store,()=>settings,saveSettings,()=>settings.areas,async()=>{});
const showSettings=(section:Parameters<typeof renderSettingsPanel>[2]='periods')=>renderSettingsPanel(settingsHost,{headers,get:()=>settings,save:saveSettings,template:async()=>{},preview:()=>{},openCalendar:async()=>{},sync:()=>notes.syncLayouts(),export:async()=>{},recover:async()=>{},store,cloudConnection:cloud.connection,cloudAuto:cloud.auto,openArea:async id=>{await notes.areaNote(id);}},section);
const activePath=()=>`Planner/Journal/${settings.folders[currentType]}/${period(currentType,currentDate).key}.md`;
const app={workspace:{on:()=>({}),getActiveFile:()=>({path:activePath()})},vault:{on:()=>({}),getAbstractFileByPath:(p:string)=>localStorage.getItem(prefix+p)!==null?Object.assign(new TFile(),{path:p}):null}};
const sidebar=new PlannerCalendarView({app,contentEl:sidebarHost} as never,{get settings(){return settings;},notes,stateForActive:()=>view,openPeriod:mount} as never);
await mount('day');await sidebar.onOpen();
Object.assign(window,{localizationTest:{
 ready:true,printedPdf:()=>printedPdf,languages:LANGUAGES,language:()=>currentLanguage(),locale:()=>currentLocale(),settings:()=>settings,open:mount,showSettings,
 hideSettings:()=>{disposeSettingsPanel(settingsHost);settingsHost.replaceChildren();},
 setLanguage:async(language:LanguageSetting)=>saveSettings({...settings,language}),
 hostLanguage:(value:string)=>{hostLanguage=value;setLanguage(resolveLanguage(settings.language,hostLanguage));},
 text:(language:Language,key:Parameters<typeof translate>[1])=>translate(language,key as never),
 snapshot:()=>Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&k!==prefix+'settings').sort().map(k=>[k,localStorage.getItem(k)])),
 records:()=>['task','event','definition','checkin','day-rating','daily-area-rating'].flatMap(kind=>store.all(kind as never)),
 cloud:cloud.controls,headers:()=>headers.state,sidebarTitle:()=>sidebar.getDisplayText(),
 theme:(dark:boolean)=>document.body.classList.toggle('dark',dark)
}});
