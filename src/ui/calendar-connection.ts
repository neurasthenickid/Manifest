import {message as i18nMessage} from '../i18n';
import {t as i18nT} from '../i18n';
import {currentLocale} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setText as uiSetText} from '../i18n';
import {defaultAreas,areaOptions} from '../areas';
import {type LifeArea,type PlannerStore} from '../model';
import type {CalendarConnection,CalendarConnectionSettings} from '../integrations/connection';
import {button,el,field,select} from './elements';
export function renderCalendarConnection(host:HTMLElement,connection:CalendarConnection,get:()=>CalendarConnectionSettings,save:(s:CalendarConnectionSettings)=>Promise<void>,store:PlannerStore,areas:()=>LifeArea[]=defaultAreas){
 host.replaceChildren();const s=get();el('h3',host,uiLiveText(()=>uiReadText(i18nT("calendar.yandexTitle"))));
 el('p',host,uiLiveText(()=>uiReadText(i18nT("calendar.testCalendarHelp"))));
 const login=field(host,uiLiveText(()=>uiReadText(i18nT("calendar.yandexEmail"))),s.username);login.autocomplete='username';
 const password=field(host,uiLiveText(()=>uiReadText(i18nT("calendar.appPassword"))),'','password');password.autocomplete='new-password';
 const rememberLabel=el('label',host,undefined,'lp-setting-row'),remember=el('input',rememberLabel);remember.type='checkbox';remember.checked=!!connection.secrets;remember.disabled=!connection.secrets;el('span',rememberLabel,uiLiveText(()=>uiReadText(i18nT("connection.saveObsidianSecret"))));
 if(!connection.secrets)el('small',host,uiLiveText(()=>uiReadText(i18nT("connection.sessionPasswordVersion"))));
 const status=el('p',host,uiLiveText(()=>uiReadText(connection.status)),'lp-muted');status.setAttribute('role','status');
 const lock=(value:boolean)=>{for(const e of host.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select'))e.disabled=value;if(!value)remember.disabled=!connection.secrets;};
 const run=(work:()=>Promise<unknown>)=>{lock(true);uiSetText(status,uiLiveText(()=>uiReadText(i18nT("connection.wait"))));void work().then(()=>{if(host.isConnected)renderCalendarConnection(host,connection,get,save,store,areas);}).catch(e=>{uiSetText(status,uiLiveText(()=>uiReadText(e instanceof Error?e.message:String(e))));lock(false);});};
 login.addEventListener('change',()=>run(async()=>{if(login.value.trim()!==get().username){await save({...get(),username:login.value.trim(),calendarUrl:'',secretId:'',auto:false});connection.calendars=[];}}));
 button(host,uiLiveText(()=>uiReadText(i18nT("connection.check"))),()=>run(async()=>{if(password.value){await connection.password(password.value,remember.checked);password.value='';}await connection.discover();}));
 const calendars=connection.calendars.filter(c=>!c.components.length||c.components.includes('VEVENT'));
 const choices=[{id:'',title:i18nMessage("calendar.chooseCalendar")},...calendars.map(c=>({id:c.url,title:c.title}))];if(s.calendarUrl&&!choices.some(c=>c.id===s.calendarUrl))choices.push({id:s.calendarUrl,title:i18nMessage("calendar.previousCalendar")});
 const calendar=select(host,uiLiveText(()=>uiReadText(i18nT("calendar.syncCalendar"))),choices,s.calendarUrl);calendar.addEventListener('change',()=>run(()=>save({...get(),calendarUrl:calendar.value,auto:false})));
 for(const c of connection.calendars)el('small',host,uiLiveText(()=>uiReadText(`${c.title}: `+(c.components.includes('VTODO')?i18nT("connection.todoDeclared"):i18nT("connection.todoUndeclared")))));
 const area=select(host,uiLiveText(()=>uiReadText(i18nT("calendar.importArea"))),[{id:'',title:i18nMessage("areas.choose")},...areaOptions(areas(),s.areaId||undefined)],s.areaId);area.addEventListener('change',()=>run(()=>save({...get(),areaId:area.value})));
 const mode=select(host,uiLiveText(()=>uiReadText(i18nT("calendar.eventSync"))),[{id:'read',title:i18nMessage("calendar.receiveOnly")},{id:'both',title:i18nMessage("calendar.twoWay")}],s.mode);mode.addEventListener('change',()=>run(()=>save({...get(),mode:mode.value as 'read'|'both'})));
 el('small',host,uiLiveText(()=>uiReadText(i18nT("calendar.twoWayHelp"))));
 const autoLabel=el('label',host,undefined,'lp-setting-row'),auto=el('input',autoLabel);auto.type='checkbox';auto.checked=s.auto;el('span',autoLabel,uiLiveText(()=>uiReadText(i18nT("calendar.syncEveryMinute"))));auto.addEventListener('change',()=>run(()=>save({...get(),auto:auto.checked})));
 button(host,uiLiveText(()=>uiReadText(i18nT("connection.syncNow"))),()=>run(()=>connection.sync()));
 if(s.mode==='both'){const events=store.all('event').filter(e=>!e.deleted&&!e.recurrence&&!e.exceptions);const event=select(host,uiLiveText(()=>uiReadText(i18nT("calendar.localEventToSend"))),[{id:'',title:i18nMessage("calendar.chooseEvent")},...events.map(e=>({id:e.id,title:e.title+' · '+e.start.replace('T',' ')}))],'');button(host,uiLiveText(()=>uiReadText(i18nT("calendar.sendSelected"))),()=>run(()=>connection.publish(event.value)));}
 if(connection.result){el('small',host,uiLiveText(()=>uiReadText(i18nT("connection.lastSuccess",{p0:new Date(connection.result!.at).toLocaleString(currentLocale())}))));for(const issue of connection.result.issues){const row=el('div',host,undefined,'lp-connection-issue');el('strong',row,uiLiveText(()=>uiReadText(issue.title)));el('p',row,uiLiveText(()=>uiReadText(issue.message)));if(issue.conflict&&issue.id){button(row,uiLiveText(()=>uiReadText(i18nT("calendar.acceptYandex"))),()=>run(()=>connection.resolve(issue.id!,'remote')));if(s.mode==='both')button(row,uiLiveText(()=>uiReadText(i18nT("calendar.keepPlugin"))),()=>run(()=>connection.resolve(issue.id!,'local')));}}}
 button(host,uiLiveText(()=>uiReadText(i18nT("calendar.disconnectYandex"))),()=>run(()=>connection.disconnect()));lock(connection.busy);
}
