import {localImagePath} from './appearance';
import {localizedError as i18nError} from './i18n';
import {onLanguageChange,type PlainKey,setAttribute} from './i18n';
import type {Command} from 'obsidian';
import {message as i18nMessage} from './i18n';
import {liveText as uiLiveText,readText as uiReadText} from './i18n';
import {t as i18nT} from './i18n';
import {listVaultFiles} from './vault-files';
import {startTimeout,stopTimeout,disposeTimeouts} from './timers';
import {parseJSON} from './json';
import {HeaderCollection} from './headers/collection';
import {githubHeaderSource} from './headers/source';
import {normalizeSettings,PERIOD_TITLES,type PlannerSettings} from './settings';
import {PlannerViewState} from './view-state';
import {period} from './periods';
import {renderSettingsPanel,disposeSettingsPanel,MODULE_TITLES} from './ui/settings-panel';
import {CALENDAR_VIEW,PlannerCalendarView} from './ui/sidebar';
import {MarkdownRenderChild,Modal,Notice,Plugin,PluginSettingTab,Platform,type WorkspaceLeaf,View,TFile,TFolder,normalizePath} from 'obsidian';
import { RecordStore, type FileIO } from './storage';
import { NotesService } from './notes';
import {configureDailyNotes,dailyNotesStartupChoice,ownsDailyNotes} from './daily-notes';
import { PlannerWidget } from './ui/widget';
import { button, el, field, select } from './ui/elements';
import {today} from './periods';
import {displayDate as formatDate} from './i18n';
import {parseInputDate as parseDate} from './ui/date-input';
import type { PeriodType, RecordKind } from './model';
import { widgetModule, type WidgetModule } from './ui/modules';
import { acquirePlannerWidth } from './ui/layout';
import {hidePlannerMarkers,bindFreeNotes} from './ui/note-chrome';
import {openFreeNotesEditor} from './ui/native-notes';
import {SingleCalendar} from './ui/calendar-opening';
import {plannerEditorMarkers} from './ui/editor-markers';
import {editorLivePreviewField} from 'obsidian';
import {requestUrl} from 'obsidian';
import {type SecretStore} from './integrations/connection';
import {CloudConnection,CloudAutoSync} from './integrations/cloud-connection';
import {CloudSettingsFile,migrateCloud} from './integrations/cloud-settings';
import {TaskSettingsFile} from './integrations/task-settings';
import {validateRecord} from './domain';
import {getLanguage} from 'obsidian';
import {setLanguage,resolveLanguage,validLanguage} from './i18n';

interface AppearanceSettings { accent: string; background: string }

/** No Node/Electron/file-system imports in plugin runtime. */
export default class LifePlannerPlugin extends Plugin {
  store!: RecordStore;
  headers!:HeaderCollection;
  notes!: NotesService;
  cloudConnection!:CloudConnection;private cloudSettings!:CloudSettingsFile;cloudAuto!:CloudAutoSync;
  private io!: FileIO;
  private reloadTimer?: ReturnType<typeof startTimeout>;
  private cloudReloadTimer?:ReturnType<typeof startTimeout>;
  private alive = true;
  private children = new Set<PlannerChild>();
  settings:PlannerSettings=normalizeSettings({});
  private states=new WeakMap<WorkspaceLeaf,PlannerViewState>();
  private settingsQueue:Promise<unknown>=Promise.resolve();
  private calendarOpening?:SingleCalendar;
  private calendarReady=false;
  private notesReturnCleanup?:()=>void;
  get appearance(){return this.settings;}
  async onload() {
    this.registerEditorExtension(plannerEditorMarkers(state=>state.field(editorLivePreviewField,false)===true));
    const win=this.app.workspace.containerEl.ownerDocument.defaultView!,doc=win.document;
    const savedSettings:unknown=await this.loadData();
    this.settings=normalizeSettings(savedSettings,{obsidianLanguage:getLanguage()});
    if(savedSettings===null||savedSettings===undefined)await this.saveData(this.settings);
    else if(typeof savedSettings==='object'&&!Array.isArray(savedSettings)&&!validLanguage((savedSettings as {language?:unknown}).language))await this.saveData({...savedSettings,language:'ru'});
    setLanguage(resolveLanguage(this.settings.language,getLanguage()));
    this.register(disposeTimeouts);
    const adapter=this.app.vault.adapter,pluginDir=this.manifest.dir??this.app.vault.configDir+'/plugins/life-planner';
    this.headers=new HeaderCollection({read:async p=>await adapter.exists(p)?adapter.read(p):null,write:(p,v)=>adapter.write(p,v),readBinary:async p=>await adapter.exists(p)?adapter.readBinary(p):null,writeBinary:(p,v)=>adapter.writeBinary(p,v),mkdir:async p=>{let path='';for(const part of p.split('/')){path=path?path+'/'+part:part;if(!await adapter.exists(path))await adapter.mkdir(path);}}},pluginDir,githubHeaderSource(async url=>{const r=await requestUrl({url,throw:false});return {status:r.status,arrayBuffer:r.arrayBuffer};}));
    this.register(()=>this.headers.cancel());void this.headers.initialize();
    this.applyAppearance();this.addSettingTab(new AppearanceTab(this));this.io = this.vaultIO(); this.store = new RecordStore(this.io); this.notes = new NotesService(this.io,'Planner',()=>this.settings);
    try {await this.store.load();} catch(error){this.notice(error);}
    void this.notes.simplifyStandardNotes().catch(error=>this.notice(error));
    const legacyTasks=new TaskSettingsFile(this.io);try{this.settings.taskConnection=await legacyTasks.load();}catch(e){this.notice(e);}
    let cloudLoadError:unknown;this.cloudSettings=new CloudSettingsFile(this.io);try{this.settings.cloudConnection=await this.cloudSettings.load(migrateCloud(this.settings.calendarConnection,this.settings.taskConnection));}catch(e){this.settings.cloudConnection.enabled=false;cloudLoadError=e;this.notice(e);}
    this.cloudConnection=new CloudConnection(()=>this.settings.cloudConnection,c=>this.saveSettings({...this.settings,cloudConnection:c}),this.io,this.store,async q=>{const r=await requestUrl({...q,throw:false});return{status:r.status,headers:r.headers,text:r.text};},(this.app as unknown as {secretStorage?:SecretStore}).secretStorage,()=>this.settings.areas,()=>this.cloudSettings.assertCurrent());
    if(cloudLoadError)this.cloudConnection.reportError(cloudLoadError);this.cloudAuto=new CloudAutoSync(this.cloudConnection);this.register(()=>{this.cloudAuto.dispose();this.cloudConnection.dispose();});
    this.register(this.store.subscribe(change=>{if(change?.records.some(r=>r.kind==='event'||r.kind==='task'))this.cloudAuto.trigger();}));
    void this.cloudConnection.restore().then(()=>this.cloudAuto.trigger()).catch(e=>this.notice(e));
    const localizedCommand=(command:Omit<Command,'name'>,key:PlainKey)=>{const registered=this.addCommand({...command,name:i18nT(key)});this.register(onLanguageChange(()=>{registered.name=i18nT(key);}));};
    localizedCommand({id:'sync-cloud',callback:()=>{void this.cloudConnection.sync().then(()=>new Notice(this.cloudConnection.status)).catch(e=>this.notice(e));}},"commands.syncCloud");
    const automatic=()=>{if(this.alive&&!doc.hidden){setLanguage(resolveLanguage(this.settings.language,getLanguage()));this.cloudAuto.trigger();}};
    const automaticTimer=win.setInterval(automatic,60_000);this.register(()=>win.clearInterval(automaticTimer));this.registerDomEvent(win,'focus',automatic);this.registerDomEvent(win,'online',automatic);
    this.registerDomEvent(doc,'visibilitychange',()=>{if(!doc.hidden)automatic();});
    const todayRibbon=this.addRibbonIcon('calendar-days',i18nT("commands.ribbonToday"),()=>{void this.openPeriod('day',today()).catch(e=>this.notice(e));});
    setAttribute(todayRibbon,'aria-label',i18nMessage('commands.ribbonToday'));
    this.registerView(CALENDAR_VIEW,leaf=>new PlannerCalendarView(leaf,this));
    localizedCommand({id:'open-calendar',callback:()=>{void this.openCalendar().catch(e=>this.notice(e));}},"commands.openCalendar");
    this.app.workspace.onLayoutReady(()=>{if(!this.alive)return;this.calendarReady=true;void this.calendar().startup(this.settings.sidebar,Platform.isMobile).catch(e=>this.notice(e));void this.restoreDailyNotesChoice().catch(e=>this.notice(e));});
    localizedCommand({id:'connect-daily-notes',callback:()=>{void this.connectDailyNotes().catch(e=>this.notice(e));}},"commands.connectDaily");
    localizedCommand({id:'open-today',callback:()=>{void this.openPeriod('day',today()).catch(e=>this.notice(e));}},"commands.openToday");
    localizedCommand({id:'open-period',callback:()=>this.periodPicker()},"commands.openPeriod");
    localizedCommand({id:'reload-data',callback:()=>{void this.store.reload().then(()=>new Notice(i18nT("notices.dataReloaded"))).catch(e=>this.notice(e));}},"commands.reloadData");
    localizedCommand({id:'export-data',callback:()=>{void this.exportData().catch(e=>this.notice(e));}},"commands.exportData");
    localizedCommand({id:'recover-data',callback:()=>{void this.recovery().catch(e=>this.notice(e));}},"commands.recoverData");
    this.registerMarkdownCodeBlockProcessor('life-planner',(source,container,ctx)=>{
      if(this.notes.isTemplate(ctx.sourcePath)){container.classList.add('lp-template-description');el('p',container,uiLiveText(()=>uiReadText(i18nT("widgets.blockHelp",{p0:uiReadText((MODULE_TITLES[source.trim()]??(source.trim()||i18nT("widgets.all"))))}))));return;}
      let module:WidgetModule;try{module=widgetModule(source);}catch(error){el('p',container,uiLiveText(()=>uiReadText(String(error))),'lp-error');return;}
      const child=new PlannerChild(container,this,ctx.sourcePath,module);this.children.add(child);ctx.addChild(child);
    });
    this.registerMarkdownPostProcessor((container,ctx)=>{const file=this.app.vault.getAbstractFileByPath(ctx.sourcePath);if(!this.notes.isTemplate(ctx.sourcePath)&&(ctx.sourcePath.startsWith('Planner/Journal/')||file instanceof TFile&&this.app.metadataCache.getFileCache(file)?.frontmatter?.['life-planner-type'])){hidePlannerMarkers(container);bindFreeNotes(container,()=>{void this.editFreeNotes(ctx.sourcePath,container).catch(e=>this.notice(e));});}});
    const reload = (path:string)=>{
      if(path===this.cloudSettings.path||path.startsWith('Planner/Data/cloud-connection-history/')){stopTimeout(this.cloudReloadTimer);this.cloudReloadTimer=startTimeout(()=>{if(this.alive)void this.cloudSettings.load().then(s=>{this.settings.cloudConnection=s;this.cloudConnection.settingsChanged();return this.cloudConnection.restore();}).then(()=>this.cloudAuto.trigger()).catch(e=>{this.settings.cloudConnection.enabled=false;this.cloudConnection.settingsChanged();this.cloudConnection.reportError(e);this.notice(e);});},250);return;}
      if(path.startsWith('Planner/Data/task-revisions/')||path.startsWith('Planner/Data/event-revisions/')){stopTimeout(this.reloadTimer);this.reloadTimer=startTimeout(()=>{if(this.alive)void this.store.reload().catch(e=>this.notice(e));},250);return;}
      if(!path.startsWith('Planner/Data/records/'))return;
      stopTimeout(this.reloadTimer);
      this.reloadTimer=startTimeout(()=>{if(this.alive)void this.store.reload().catch(e=>this.notice(e));},250);
    };
    this.registerEvent(this.app.vault.on('modify',file=>reload(file.path)));
    this.registerEvent(this.app.vault.on('create',file=>reload(file.path)));
    this.registerEvent(this.app.vault.on('delete',file=>reload(file.path)));
    this.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{reload(file.path);reload(oldPath);}));
    this.register(()=>{this.alive=false;this.notesReturnCleanup?.();stopTimeout(this.reloadTimer);stopTimeout(this.cloudReloadTimer);for(const child of this.children)child.unload();this.children.clear();});
  }
  applyAppearance(){const documents=new Set([this.app.workspace.containerEl.ownerDocument]);this.app.workspace.iterateAllLeaves(leaf=>{if(leaf.view?.containerEl)documents.add(leaf.view.containerEl.ownerDocument);});for(const doc of documents)for(const node of doc.querySelectorAll<HTMLElement>('.life-planner')){if(!node.dataset.style||node.dataset.style==='plain')node.style.setProperty('--lp-accent',this.appearance.accent);if(this.appearance.background)node.style.setProperty('--lp-background',this.appearance.background);else node.style.removeProperty('--lp-background');}}
  async saveAppearance(next:AppearanceSettings){await this.saveSettings({...this.settings,...next});}
  private dailyIO():FileIO{const a=this.app.vault.adapter;return {read:async p=>await a.exists(p)?a.read(p):null,write:(p,t)=>a.write(p,t),list:async()=>[],mkdir:async p=>{let path='';for(const part of p.split('/')){path=path?path+'/'+part:part;if(!await a.exists(path))await a.mkdir(path);}}};}
  private async restoreDailyNotesChoice(){const choice=await dailyNotesStartupChoice(this.dailyIO(),this.settings,this.app.vault.configDir);if(choice!==this.settings.dailyNotes)await this.saveSettings({...this.settings,dailyNotes:choice});}
  async connectDailyNotes(){
    await this.notes.ensureFoundation();const io=this.dailyIO();
    if(await configureDailyNotes(io,this.settings,this.app.vault.configDir))new Notice(i18nT("notices.dailyConnected"),12000);
    await this.saveSettings({...this.settings,dailyNotes:'enabled'});
  }
  async saveSettings(next:PlannerSettings){
    const previous=this.settings,normalized=normalizeSettings(next,{obsidianLanguage:getLanguage()}),languageChanged=previous.language!==normalized.language&&JSON.stringify({...previous,language:undefined})===JSON.stringify({...normalized,language:undefined});const cloudChanged=JSON.stringify(previous.cloudConnection)!==JSON.stringify(normalized.cloudConnection);if(cloudChanged)await this.cloudSettings.save(normalized.cloudConnection);this.settings=normalized;setLanguage(resolveLanguage(normalized.language,getLanguage()));if(cloudChanged){this.cloudConnection?.settingsChanged();this.cloudAuto?.trigger();}this.applyAppearance();if(!languageChanged)for(const child of this.children)child.refresh();
    const layoutChanged=JSON.stringify(previous.layouts)!==JSON.stringify(normalized.layouts);
    this.settingsQueue=this.settingsQueue.catch(()=>undefined).then(async()=>{await this.saveData(normalized);if(layoutChanged)await this.notes.syncLayouts();if(normalized.dailyNotes==='enabled'&&previous.folders.day!==normalized.folders.day&&await ownsDailyNotes(this.dailyIO(),previous,this.app.vault.configDir))await configureDailyNotes(this.dailyIO(),normalized,this.app.vault.configDir);if(this.calendarReady)await this.calendar().settingsChanged(previous.sidebar,normalized.sidebar,Platform.isMobile);for(const leaf of this.app.workspace.getLeavesOfType(CALENDAR_VIEW))if(leaf.view instanceof PlannerCalendarView)leaf.view.render();});
    await this.settingsQueue;
  }
  private mainLeaf(){const recent=this.app.workspace.getMostRecentLeaf();return recent?.view.getViewType()==='markdown'?recent:this.app.workspace.getLeavesOfType('markdown')[0]??this.app.workspace.getLeaf('tab');}
  stateForActive(){return this.stateForLeaf(this.mainLeaf());}
  private stateForLeaf(leaf:WorkspaceLeaf){let state=this.states.get(leaf);if(!state){state=new PlannerViewState();this.states.set(leaf,state);}return state;}
  leafFor(container:HTMLElement){return this.app.workspace.getLeavesOfType('markdown').find(leaf=>leaf.view.containerEl.contains(container))??this.mainLeaf();}
  stateFor(container:HTMLElement){return this.stateForLeaf(this.leafFor(container));}
  private calendar(){return this.calendarOpening??=new SingleCalendar(this.app.workspace,CALENDAR_VIEW,()=>this.settings.sidebar.side,()=>this.app.workspace.getActiveViewOfType(View));}
  async openCalendar(reveal=true){await this.calendar().open(reveal);}
  async editFreeNotes(path:string,container?:HTMLElement){
    const file=this.app.vault.getAbstractFileByPath(path);if(!(file instanceof TFile))throw i18nError(i18nMessage("notes.notFound"));
    const leaf=container?this.leafFor(container):this.app.workspace.getLeavesOfType('markdown').find(l=>l.getViewState().state?.file===path)??this.mainLeaf();
    await openFreeNotesEditor(leaf,file,target=>this.app.workspace.revealLeaf(target));
    this.notesReturnCleanup?.();const view=leaf.view as import('obsidian').MarkdownView;
    if(typeof view.addAction==='function'){
      const action=view.addAction('book-open',i18nT("notes.showEntry"),()=>{const state=leaf.getViewState();if(state.state?.file!==path)return;void leaf.setViewState({...state,state:{...state.state,mode:'preview'},active:true}).then(()=>this.notesReturnCleanup?.()).catch(e=>this.notice(e));});
      action.classList.add('lp-notes-return');const ref=this.app.workspace.on('file-open',opened=>{if(opened?.path!==path)this.notesReturnCleanup?.();});
      this.notesReturnCleanup=()=>{action.remove();this.app.workspace.offref(ref);this.notesReturnCleanup=undefined;};
    }
  }
  async editTemplate(type:PeriodType){const path=await this.notes.template(type);const leaf=this.mainLeaf();await leaf.setViewState({type:'markdown',state:{file:path,mode:'source'},active:true});}
  preview(type:PeriodType){
    const modal=new Modal(this.app);modal.modalEl.classList.add('lp-layout-preview');el('h2',modal.contentEl,uiLiveText(()=>uiReadText(i18nT("preview.named",{p0:uiReadText(PERIOD_TITLES[type])}))));el('p',modal.contentEl,uiLiveText(()=>uiReadText(i18nT("preview.noWrites"))));
    const widgets:PlannerWidget[]=[],view=new PlannerViewState();
    const store={all:()=>[],get:()=>undefined,subscribe:()=>()=>{},save:async()=>{throw i18nError(i18nMessage("preview.writeForbidden"));}} as unknown as import('./model').PlannerStore;
    widgets.push(new PlannerWidget(el('div',modal.contentEl),store,period(type,today()),{headerCollection:this.headers,view,settings:()=>this.settings,resolveMedia:(file,builtin)=>builtin?(this.headers.resolve(file)?this.app.vault.adapter.getResourcePath(this.headers.resolve(file)!):undefined):this.app.vault.adapter.getResourcePath(file),openPeriod:async()=>{},openNote:async()=>{},openArea:async()=>{},exportData:async()=>{},recover:async()=>{},issues:()=>[]},'all'));
    const close=modal.onClose.bind(modal);modal.onClose=()=>{for(const w of widgets)w.destroy();close();};modal.open();
  }
  releaseChild(child:PlannerChild){this.children.delete(child);}
  private notice(error:unknown){new Notice(error instanceof Error?error.message:String(error),10000);}
  private vaultIO():FileIO {
    const vault=this.app.vault;
    const safe=(path:string)=>{const normalized=normalizePath(path);if(normalized.startsWith('/')||normalized.split('/').includes('..')||/^[A-Za-z]:/.test(path))throw i18nError(i18nMessage("files.pathOutsideVault"));return normalized;};
    const mkdir=async(path:string)=>{
      const parts=safe(path).split('/');let current='';
      for(const part of parts){if(!part)continue;current=current?`${current}/${part}`:part;const found=vault.getAbstractFileByPath(current);if(found instanceof TFile)throw i18nError(i18nMessage("files.expectedFolder",{p0:current}));if(!found){try{await vault.createFolder(current);}catch(error){if(!(vault.getAbstractFileByPath(current) instanceof TFolder))throw error;}}}
    };
    return {
      read:async path=>{const file=vault.getAbstractFileByPath(safe(path));if(!file)return null;if(!(file instanceof TFile))throw i18nError(i18nMessage("files.expectedFile",{p0:path}));return vault.read(file);},
      mkdir,
      list:async prefix=>listVaultFiles(vault,prefix?safe(prefix).replace(/\/$/,''):''),
      create:async(path,text)=>{const p=safe(path);if(vault.getAbstractFileByPath(p))return false;try{await vault.create(p,text);return true;}catch(error){if(vault.getAbstractFileByPath(p))return false;throw error;}},
      write:async(path,text)=>{const p=safe(path),file=vault.getAbstractFileByPath(p);if(file instanceof TFile)await vault.modify(file,text);else if(file)throw i18nError(i18nMessage("files.folderOccupiesPath"));else await vault.create(p,text);},
      replace:async(path,expected,text)=>{const file=vault.getAbstractFileByPath(safe(path));if(!(file instanceof TFile))throw i18nError(i18nMessage("files.disappearedBeforeSave"));await vault.process(file,current=>{if(current!==expected)throw i18nError(i18nMessage("files.changedBeforeWrite"));return text;});}
    };
  }
  async openPeriod(type:PeriodType,date:string,leaf?:WorkspaceLeaf){const target=leaf??this.mainLeaf();this.stateForLeaf(target).setDate(date);const path=await this.notes.ensurePeriod(type,date);await this.openNote(path,target);}
  async openArea(id:string){await this.openNote(await this.notes.areaNote(id));}
  async openNote(path:string,leaf?:WorkspaceLeaf){await this.notes.ensureFoundation();const file=this.app.vault.getAbstractFileByPath(path);if(!(file instanceof TFile))throw i18nError(i18nMessage("notes.pathNotFound",{p0:path}));await (leaf??this.mainLeaf()).openFile(file);}
  private periodPicker(){
    const modal=new Modal(this.app);el('h2',modal.contentEl,uiLiveText(()=>uiReadText(i18nT("navigation.openPeriod"))));
    const type=select(modal.contentEl,uiLiveText(()=>uiReadText(i18nT("navigation.period"))),[{id:'day',title:i18nMessage("period.day")},{id:'week',title:i18nMessage("period.week")},{id:'month',title:i18nMessage("period.month")},{id:'quarter',title:i18nMessage("period.quarter")},{id:'year',title:i18nMessage("period.year")}],'day');
    const date=field(modal.contentEl,uiLiveText(()=>uiReadText(i18nMessage('common.date'))),formatDate(today()));const error=el('p',modal.contentEl,'','lp-error');
    const open=button(modal.contentEl,uiLiveText(()=>uiReadText(i18nMessage("common.open"))),()=>{open.disabled=true;void Promise.resolve().then(()=>this.openPeriod(type.value as PeriodType,parseDate(date.value.trim()))).then(()=>modal.close()).catch(e=>{error.textContent=String(e);}).finally(()=>{open.disabled=false;});});
    modal.open();
  }
  async savePrint(date:string,bytes:ArrayBuffer){
    if(!this.store.ready||this.store.issues.length)throw i18nError(i18nMessage('export.readErrors'));
    const folder='Planner/Exports';await this.io.mkdir(folder);
    const path=folder+'/Manifest-'+parseDate(date)+'-'+Date.now()+'.pdf';
    return (await this.app.vault.createBinary(path,bytes)).path;
  }
  async exportData(){
    if(!this.store.ready||this.store.issues.length)throw i18nError(i18nMessage("export.readErrors"));
    const kinds:RecordKind[]=['task','event','visibility','day-rating','area-rating','daily-area-rating','definition','checkin'];
    const records=kinds.flatMap(kind=>this.store.all(kind));const stamp=new Date().toISOString().replace(/[:.]/g,'-');const folder='Planner/Exports';await this.io.mkdir(folder);
    const json=JSON.stringify({schemaVersion:1,exportedAt:new Date().toISOString(),records},null,2);
    await this.io.create!(`${folder}/${stamp}.json`,json);
    const lines=[i18nT("export.heading"),i18nT("export.date",{p0:formatDate(today())}),i18nT("export.tasksHeading"),...this.store.all('task').map(t=>`- [${t.status==='done'?'x':' '}] ${t.title} (${t.areaId})${t.plannedDate?i18nT("export.plannedDate",{p0:formatDate(t.plannedDate)}):''}${t.dueDate?i18nT("export.deadline",{p0:formatDate(t.dueDate)}):''} — ID ${t.id}`),i18nT("export.eventsHeading"),...this.store.all('event').filter(e=>!e.deleted).map(e=>`- ${e.start} — ${e.end}: ${e.title} (${e.timezone})`),i18nT("export.historyHelp")];
    const path=`${folder}/${stamp}.md`;await this.io.create!(path,lines.join('\n'));await this.openNote(path);
  }
  async recovery(){
    const modal=new Modal(this.app);el('h2',modal.contentEl,uiLiveText(()=>uiReadText(i18nT("recovery.recordTitle"))));el('p',modal.contentEl,uiLiveText(()=>uiReadText(i18nT("recovery.chooseHelp"))));
    const ids=new Set([...this.store.issues.map(i=>i.id).filter((id):id is string=>!!id),...(['task','event','visibility','day-rating','area-rating','daily-area-rating','definition','checkin'] as const).flatMap(k=>this.store.all(k).map(r=>r.id))]);
    const status=el('p',modal.contentEl);let found=false;
    for(const id of ids){for(const path of await this.store.backups(id)){let label:import('./i18n').TextSource=`${id} · ${path.split('/').at(-1)}`;try{const backup=parseJSON(await this.io.read(path)??'null');validateRecord(backup);if(backup.kind==='task'){const task=backup;label=uiLiveText(()=>i18nT('recovery.taskVersion',{title:task.title,status:i18nT(task.status==='done'?'tasks.done':task.status==='doing'?'tasks.doing':'tasks.todo'),area:this.settings.areas.find(a=>a.id===task.areaId)?.title??task.areaId,version:task.version})+(task.plannedDate?i18nT('export.plannedDate',{p0:formatDate(task.plannedDate)}):'')+(task.dueDate?i18nT('export.deadline',{p0:formatDate(task.dueDate)}):'')+(task.description?' · '+task.description.slice(0,120):''));};}catch{continue;}found=true;button(modal.contentEl,uiLiveText(()=>uiReadText(label)),()=>{void this.store.recover(id,path).then(()=>{modal.close();new Notice(i18nT("recovery.restored"));}).catch(e=>{status.textContent=String(e);});});}}
    if(!found)el('p',modal.contentEl,uiLiveText(()=>uiReadText(i18nT("recovery.noVerifiedCopies"))));modal.open();
  }
}

class AppearanceTab extends PluginSettingTab {
 constructor(private plugin:LifePlannerPlugin){super(plugin.app,plugin);}
 hide(){disposeSettingsPanel(this.containerEl);}
 display(){renderSettingsPanel(this.containerEl,{get:()=>this.plugin.settings,save:s=>this.plugin.saveSettings(s),connectDailyNotes:()=>this.plugin.connectDailyNotes(),template:type=>this.plugin.editTemplate(type),preview:type=>this.plugin.preview(type),openCalendar:()=>this.plugin.openCalendar(),sync:()=>this.plugin.notes.syncLayouts(),export:()=>this.plugin.exportData(),recover:()=>this.plugin.recovery(),store:this.plugin.store,headers:this.plugin.headers,openArea:id=>this.plugin.openArea(id),cloudConnection:this.plugin.cloudConnection,cloudAuto:this.plugin.cloudAuto});}
}

class PlannerChild extends MarkdownRenderChild {
  private widget?:PlannerWidget;
  private releaseWidth?:()=>void;
  private disposed=false;
  constructor(container:HTMLElement,private plugin:LifePlannerPlugin,private path:string,private module:WidgetModule){super(container);}
  refresh(){this.widget?.render();this.plugin.applyAppearance();}
  onload(){void this.mount();}
  private async mount(){
    try{const context=await this.plugin.notes.context(this.path);if(this.disposed)return;this.releaseWidth=acquirePlannerWidth(this.containerEl);this.widget=new PlannerWidget(this.containerEl,this.plugin.store,context,{
      headerCollection:this.plugin.headers,view:this.plugin.stateFor(this.containerEl),settings:()=>this.plugin.settings,saveSettings:next=>this.plugin.saveSettings(next),resolveMedia:(file,builtin)=>{if(builtin){const path=this.plugin.headers.resolve(file);return path?this.plugin.app.vault.adapter.getResourcePath(path):undefined;}const f=this.plugin.app.vault.getAbstractFileByPath(file);return f instanceof TFile?this.plugin.app.vault.getResourcePath(f):undefined;},openPeriod:(type,date)=>this.plugin.openPeriod(type,date,this.plugin.leafFor(this.containerEl)),openNote:path=>this.plugin.openNote(path),openArea:id=>this.plugin.openArea(id),exportData:()=>this.plugin.exportData(),
      savePrint:(date,bytes)=>this.plugin.savePrint(date,bytes),
      readPrintImage:async(file,builtin)=>{
        const vault=this.plugin.app.vault;
        const path=builtin?this.plugin.headers.resolve(file):localImagePath(file)&&vault.getAbstractFileByPath(file) instanceof TFile?file:undefined;
        if(!path)throw i18nError(i18nMessage('print.missing'));
        return vault.adapter.readBinary(path);
      },recover:()=>this.plugin.recovery(),issues:()=>this.plugin.store.issues.map(i=>`${i.path}: ${i.message}`)
    },this.module);this.plugin.applyAppearance();}catch(e){if(!this.disposed)el('p',this.containerEl,uiLiveText(()=>uiReadText(`Manifest: ${e instanceof Error?e.message:String(e)}`)),'lp-error');}
  }
  onunload(){this.disposed=true;this.widget?.destroy();this.releaseWidth?.();this.plugin.releaseChild(this);}
}
