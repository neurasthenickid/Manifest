import {currentLocale} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setText as uiSetText} from '../i18n';
import {defaultAreas,areaOptions} from '../areas';
import {type LifeArea,type PlannerStore} from '../model';
import type {CalendarConnection,CalendarConnectionSettings} from '../integrations/connection';
import {button,el,field,select} from './elements';
export function renderCalendarConnection(host:HTMLElement,connection:CalendarConnection,get:()=>CalendarConnectionSettings,save:(s:CalendarConnectionSettings)=>Promise<void>,store:PlannerStore,areas:()=>LifeArea[]=defaultAreas){
 host.replaceChildren();const s=get();el('h3',host,uiLiveText(()=>uiReadText('Яндекс Календарь')));
 el('p',host,uiLiveText(()=>uiReadText('Начните с отдельного календаря «Manifest — тест». Проверка подключения только получает список календарей.')));
 const login=field(host,uiLiveText(()=>uiReadText('Почта Яндекса')),s.username);login.autocomplete='username';
 const password=field(host,uiLiveText(()=>uiReadText('Пароль приложения «Календарь»')),'','password');password.autocomplete='new-password';
 const rememberLabel=el('label',host,undefined,'lp-setting-row'),remember=el('input',rememberLabel);remember.type='checkbox';remember.checked=!!connection.secrets;remember.disabled=!connection.secrets;el('span',rememberLabel,uiLiveText(()=>uiReadText('Сохранить пароль в хранилище секретов Obsidian')));
 if(!connection.secrets)el('small',host,uiLiveText(()=>uiReadText('В этой версии Obsidian пароль действует до закрытия приложения. Для сохранения нужен Obsidian 1.11.4+.')));
 const status=el('p',host,uiLiveText(()=>uiReadText(connection.status)),'lp-muted');status.setAttribute('role','status');
 const lock=(value:boolean)=>{for(const e of host.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select'))e.disabled=value;if(!value)remember.disabled=!connection.secrets;};
 const run=(work:()=>Promise<unknown>)=>{lock(true);uiSetText(status,uiLiveText(()=>uiReadText('Подождите…')));void work().then(()=>{if(host.isConnected)renderCalendarConnection(host,connection,get,save,store,areas);}).catch(e=>{uiSetText(status,uiLiveText(()=>uiReadText(e instanceof Error?e.message:String(e))));lock(false);});};
 login.addEventListener('change',()=>run(async()=>{if(login.value.trim()!==get().username){await save({...get(),username:login.value.trim(),calendarUrl:'',secretId:'',auto:false});connection.calendars=[];}}));
 button(host,uiLiveText(()=>uiReadText('Проверить подключение')),()=>run(async()=>{if(password.value){await connection.password(password.value,remember.checked);password.value='';}await connection.discover();}));
 const calendars=connection.calendars.filter(c=>!c.components.length||c.components.includes('VEVENT'));
 const choices=[{id:'',title:'Выберите календарь'},...calendars.map(c=>({id:c.url,title:c.title}))];if(s.calendarUrl&&!choices.some(c=>c.id===s.calendarUrl))choices.push({id:s.calendarUrl,title:'Ранее выбранный календарь'});
 const calendar=select(host,uiLiveText(()=>uiReadText('Календарь для обмена')),choices,s.calendarUrl);calendar.addEventListener('change',()=>run(()=>save({...get(),calendarUrl:calendar.value,auto:false})));
 for(const c of connection.calendars)el('small',host,uiLiveText(()=>uiReadText(`${c.title}: `+(c.components.includes('VTODO')?'сервер заявил поддержку списков дел; совместимость ещё проверяется.':'поддержка списков дел сервером не заявлена.'))));
 const area=select(host,uiLiveText(()=>uiReadText('Сфера для новых событий из Яндекса')),[{id:'',title:'Выберите сферу'},...areaOptions(areas(),s.areaId||undefined)],s.areaId);area.addEventListener('change',()=>run(()=>save({...get(),areaId:area.value})));
 const mode=select(host,uiLiveText(()=>uiReadText('Обмен событиями')),[{id:'read',title:'Только получать из Яндекса'},{id:'both',title:'Получать и отправлять изменения'}],s.mode);mode.addEventListener('change',()=>run(()=>save({...get(),mode:mode.value as 'read'|'both'})));
 el('small',host,uiLiveText(()=>uiReadText('Двусторонний обмен изменяет только уже связанные события. Остальные локальные события отправляются по одному, по вашему выбору. Повторы и встречи с участниками в этой первой версии не передаются.')));
 const autoLabel=el('label',host,undefined,'lp-setting-row'),auto=el('input',autoLabel);auto.type='checkbox';auto.checked=s.auto;el('span',autoLabel,uiLiveText(()=>uiReadText('Обновлять каждую минуту, пока Obsidian открыт')));auto.addEventListener('change',()=>run(()=>save({...get(),auto:auto.checked})));
 button(host,uiLiveText(()=>uiReadText('Синхронизировать сейчас')),()=>run(()=>connection.sync()));
 if(s.mode==='both'){const events=store.all('event').filter(e=>!e.deleted&&!e.recurrence&&!e.exceptions);const event=select(host,uiLiveText(()=>uiReadText('Локальное событие для отправки')),[{id:'',title:'Выберите событие'},...events.map(e=>({id:e.id,title:e.title+' · '+e.start.replace('T',' ')}))],'');button(host,uiLiveText(()=>uiReadText('Отправить выбранное событие')),()=>run(()=>connection.publish(event.value)));}
 if(connection.result){el('small',host,uiLiveText(()=>uiReadText('Последний успешный обмен: '+new Date(connection.result!.at).toLocaleString(currentLocale()))));for(const issue of connection.result.issues){const row=el('div',host,undefined,'lp-connection-issue');el('strong',row,uiLiveText(()=>uiReadText(issue.title)));el('p',row,uiLiveText(()=>uiReadText(issue.message)));if(issue.conflict&&issue.id){button(row,uiLiveText(()=>uiReadText('Взять версию Яндекса')),()=>run(()=>connection.resolve(issue.id!,'remote')));if(s.mode==='both')button(row,uiLiveText(()=>uiReadText('Оставить версию плагина')),()=>run(()=>connection.resolve(issue.id!,'local')));}}}
 button(host,uiLiveText(()=>uiReadText('Отключить Яндекс')),()=>run(()=>connection.disconnect()));lock(connection.busy);
}
