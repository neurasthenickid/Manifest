import {message as i18nMessage} from '../i18n';
import {t as i18nT} from '../i18n';
import {currentLocale} from '../i18n';
import {setAttribute as uiSetAttr} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setText as uiSetText} from '../i18n';
import {button,el,field,select} from './elements';
import type {TaskConnection,TaskConnectionSettings} from '../integrations/task-connection';
const cleanups=new WeakMap<HTMLElement,()=>void>();
export function disposeTaskConnection(host:HTMLElement){cleanups.get(host)?.();cleanups.delete(host);}
export function renderTaskConnection(host:HTMLElement,connection:TaskConnection,get:()=>TaskConnectionSettings,save:(s:TaskConnectionSettings)=>Promise<void>,recover?:()=>Promise<void>){
 disposeTaskConnection(host);host.replaceChildren();host.classList.add('lp-task-connection');const s=get();el('h3',host,uiLiveText(()=>uiReadText(i18nT("tasks.oneTaskTitle"))));
 el('p',host,uiLiveText(()=>uiReadText(i18nT("tasks.oneTaskEditHelp"))));el('small',host,uiLiveText(()=>uiReadText(i18nT("tasks.oneTaskSyncHelp"))));
 const server=field(host,uiLiveText(()=>uiReadText(i18nT("tasks.serverUrl"))),s.server),login=field(host,uiLiveText(()=>uiReadText(i18nT("tasks.serverAccount"))),s.username),password=field(host,uiLiveText(()=>uiReadText(i18nT("connection.devicePassword"))),'','password');password.autocomplete='new-password';login.autocomplete='username';
 const rememberLabel=el('label',host,undefined,'lp-setting-row'),remember=el('input',rememberLabel);remember.type='checkbox';remember.checked=!!connection.secrets;remember.disabled=!connection.secrets;el('span',rememberLabel,uiLiveText(()=>uiReadText(i18nT("connection.saveDeviceSecret"))));if(!connection.secrets)el('small',host,uiLiveText(()=>uiReadText(i18nT("connection.noSecretStorageHelp"))));
 const status=el('p',host,uiLiveText(()=>uiReadText(connection.status)),'lp-task-sync-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');const result=el('div',host,undefined,'lp-task-sync-result');
 const run=(fn:()=>Promise<unknown>)=>{uiSetText(status,uiLiveText(()=>uiReadText(i18nT("connection.wait"))));void fn().catch(e=>{uiSetText(status,uiLiveText(()=>uiReadText(e instanceof Error?e.message:String(e))));status.classList.add('lp-error');});};
 const edit=(patch:Partial<TaskConnectionSettings>)=>run(async()=>{await save({...get(),...patch});connection.settingsChanged();renderTaskConnection(host,connection,get,save,recover);});
 server.addEventListener('change',()=>{try{const url=new URL(server.value);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new Error();edit({server:url.href,listUrl:'',verifiedListUrl:'',secretId:'',enabled:false});}catch{uiSetText(status,uiLiveText(()=>uiReadText(i18nT("connection.httpsRequired"))));status.classList.add('lp-error');}});
 login.addEventListener('change',()=>edit({username:login.value.trim(),listUrl:'',verifiedListUrl:'',secretId:'',enabled:false}));
 const check=button(host,uiLiveText(()=>uiReadText(i18nT("connection.check"))),()=>run(async()=>{if(password.value){await connection.password(password.value,remember.checked);password.value='';}await connection.discover();renderTaskConnection(host,connection,get,save,recover);}));
 const choices=[{id:'',title:i18nMessage("tasks.chooseList")},...connection.lists.map(l=>({id:l.url,title:l.title}))];if(s.listUrl&&!choices.some(l=>l.id===s.listUrl))choices.push({id:s.listUrl,title:i18nMessage("tasks.previousList")});
 const list=select(host,uiLiveText(()=>uiReadText(i18nT("tasks.externalList"))),choices,s.listUrl);list.addEventListener('change',()=>edit({listUrl:list.value,verifiedListUrl:connection.lists.some(l=>l.url===list.value)?list.value:'',enabled:false}));
 const enabledLabel=el('label',host,undefined,'lp-setting-row'),enabled=el('input',enabledLabel);enabled.type='checkbox';enabled.checked=s.enabled;enabled.setAttribute('role','switch');uiSetAttr(enabled,'aria-label',uiLiveText(()=>uiReadText(i18nT("tasks.syncTitle"))));el('span',enabledLabel,uiLiveText(()=>uiReadText(i18nT("tasks.syncTitle"))));enabled.addEventListener('change',()=>edit({enabled:enabled.checked}));
 const sync=button(host,uiLiveText(()=>uiReadText(i18nT("connection.syncNow"))),()=>run(()=>connection.sync()),'lp-primary');
 const actions=el('div',host,undefined,'lp-actions');actions.append(check,sync);host.append(status,result);
 const update=()=>{status.classList.remove('lp-error');uiSetText(status,uiLiveText(()=>uiReadText(connection.status)));status.classList.toggle('is-working',connection.busy);check.disabled=sync.disabled=connection.busy;result.replaceChildren();if(!connection.result)return;el('small',result,uiLiveText(()=>uiReadText(i18nT("connection.lastSync",{p0:new Date(connection.result!.at).toLocaleString(currentLocale())}))));
  for(const issue of connection.result.issues){const row=el('div',result,undefined,'lp-connection-issue');el('strong',row,uiLiveText(()=>uiReadText(issue.title)));el('p',row,uiLiveText(()=>uiReadText(issue.message)));if(issue.id&&issue.conflict){if(issue.recovery&&recover)button(row,uiLiveText(()=>uiReadText(i18nT("tasks.recoverCopy"))),()=>run(recover));else{const remote=button(row,uiLiveText(()=>uiReadText(i18nT("connection.acceptTaskStatus"))),()=>run(()=>connection.resolve(issue.id!,'remote'))),local=button(row,uiLiveText(()=>uiReadText(i18nT("connection.sendObsidianStatus"))),()=>run(()=>connection.resolve(issue.id!,'local')));remote.disabled=local.disabled=connection.busy;}}if(issue.id&&(issue.gone||('recreate' in issue&&issue.recreate))){const recreate=button(row,uiLiveText(()=>uiReadText(i18nT("connection.recreate"))),()=>run(()=>connection.resolve(issue.id!,'recreate')));recreate.disabled=connection.busy;}}
 };
 cleanups.set(host,connection.subscribe(update));update();
}
