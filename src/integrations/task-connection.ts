import {liveText as uiLiveText,readText as uiReadText,type TextSource} from '../i18n';
import {message as i18nMessage} from '../i18n';
import {localizedError as i18nError} from '../i18n';

import {parseJSON} from '../json';
import {isTaskResult} from './results';
import {startTimeout,stopTimeout} from '../timers';
import type {FileIO} from '../storage';
import type {LifeArea,PlannerStore} from '../model';
import {CaldavClient, trustedTaskUrl, YANDEX_CALDAV, DavTimeout,type DavCalendar,type DavHttp} from './caldav';
import type {SecretStore} from './connection';
import {syncHash} from './calendar-sync';
import {TaskSync,taskConnectionKey,type TaskSyncResult} from './task-sync';
export interface TaskConnectionSettings {server:string;username:string;listUrl:string;verifiedListUrl:string;enabled:boolean;secretId:string}
export const taskConnectionDefaults=():TaskConnectionSettings=>({server:YANDEX_CALDAV,username:'',listUrl:'',verifiedListUrl:'',enabled:false,secretId:''});
export function normalizeTaskConnection(input:unknown){const s=taskConnectionDefaults(),v=input as Partial<TaskConnectionSettings>|null;let valid=true;try{if(v?.server)s.server=trustedTaskUrl(v.server,v.server);}catch{valid=false;}if(typeof v?.username==='string'&&v.username.length<320)s.username=v.username.trim();try{if(v?.listUrl)s.listUrl=trustedTaskUrl(v.listUrl,s.server);if(v?.verifiedListUrl===s.listUrl)s.verifiedListUrl=s.listUrl;}catch{valid=false;}s.enabled=valid&&v?.enabled===true;if(typeof v?.secretId==='string'&&/^life-planner-onetask-[a-f0-9]{32}$/.test(v.secretId))s.secretId=v.secretId;return s;}
export class TaskConnection {
 lists:DavCalendar[]=[];result?:TaskSyncResult;private localized_status:TextSource=i18nMessage("connection.notConnected");get status():string{return uiReadText(this.localized_status);}set status(value:TextSource){this.localized_status=value;}busy=false;private epoch=0;private listeners=new Set<()=>void>();private session?:{key:string;password:string};private disposed=false;private listsKey='';
 constructor(private settings:()=>TaskConnectionSettings,private save:(s:TaskConnectionSettings)=>Promise<void>,private io:FileIO,private store:PlannerStore,private http:DavHttp,readonly secrets:SecretStore|undefined,private areas:()=>LifeArea[],private timeouts={operation:120000,request:30000},private assertConnectionCurrent?:()=>Promise<void>){}
 subscribe(fn:()=>void){this.listeners.add(fn);return()=>{this.listeners.delete(fn);};}
 private notify(){for(const fn of this.listeners)try{fn();}catch{/* Optional observers/results cannot interrupt canonical task persistence. */}}
 private key(s=this.settings()){return JSON.stringify([s.server,s.username]);}
 private signature(s=this.settings()){return JSON.stringify(s);}
 private async client(s=this.settings()){trustedTaskUrl(s.server,s.server);if(!s.username)throw new Error('Не указан аккаунт сервера задач.');const id='life-planner-onetask-'+(await syncHash(this.key(s))).slice(0,32);const password=this.session?.key===this.key(s)?this.session.password:s.secretId===id?this.secrets?.getSecret(id):null;if(!password)throw new Error('Отсутствует пароль сервера задач на этом устройстве. Введите его здесь; пароль с другого устройства не синхронизируется.');return new CaldavClient(this.http,s.username,password,s.server,'VTODO',this.timeouts.request);}
 async password(value:string,remember:boolean){if(this.busy)throw i18nError(i18nMessage("connection.waitForSync"));const s={...this.settings()};if(!s.username||!value)throw new Error('Укажите аккаунт и пароль этого устройства.');if(remember){if(!this.secrets)throw new Error('Безопасное хранилище секретов недоступно. Используйте пароль на время сеанса.');const secretId='life-planner-onetask-'+(await syncHash(this.key(s))).slice(0,32);this.secrets.setSecret(secretId,value);await this.save({...s,secretId});}this.session={key:this.key(s),password:value};this.status=uiLiveText(()=>'Пароль указан на этом устройстве.');this.notify();}
 settingsChanged(){const key=this.key();if(this.session&&this.session.key!==key)this.session=undefined;if(this.listsKey!==key)this.lists=[];this.notify();}
 private async run<T>(message:TextSource,work:(token:number,snapshot:TaskConnectionSettings)=>Promise<T>){
  if(this.disposed)throw i18nError(i18nMessage("connection.closed"));if(this.busy)throw new Error('Обмен задачами уже выполняется.');this.busy=true;const token=++this.epoch,snapshot={...this.settings()};this.status=message;this.notify();let timer:ReturnType<typeof startTimeout>|undefined;
  try{return await Promise.race([work(token,snapshot),new Promise<never>((_,reject)=>{timer=startTimeout(()=>{if(this.epoch===token)this.epoch++;reject(new DavTimeout());},this.timeouts.operation);})]);}catch(e){this.status=uiLiveText(()=>e instanceof Error?e.message:'Не удалось выполнить обмен задачами. Повторите попытку.');this.notify();throw new Error(this.status);}finally{stopTimeout(timer);this.busy=false;this.notify();}
 }
 private active(token:number,snapshot:TaskConnectionSettings){return !this.disposed&&this.epoch===token&&this.settings().enabled&&this.signature()===this.signature(snapshot);}
 async discover(){return this.run('Проверяю сервер задач…',async(token,s)=>{const client=await this.client(s),lists=await client.discover();if(this.disposed||token!==this.epoch||this.key()!==this.key(s))throw new Error('Аккаунт изменился во время проверки. Повторите подключение.');this.lists=lists.filter(l=>l.components.includes('VTODO')&&l.writable);this.listsKey=this.key(s);if(!this.lists.length)throw new Error('Сервер не заявил поддержку доступного для записи VTODO-списка задач. Совместимость OneTask не подтверждена.');this.status=uiLiveText(()=>`Подключение проверено. Списков задач: ${this.lists.length}. Это ещё не проверка OneTask.`);this.notify();return this.lists;});}
 private async engine(token:number,s:TaskConnectionSettings){if(!s.enabled)throw new Error('Обмен задачами выключен.');if(!s.listUrl)throw new Error('Не выбран список задач.');if(s.verifiedListUrl!==s.listUrl)throw new Error('Поддержка VTODO выбранным списком не проверена. Нажмите «Проверить подключение» и выберите список.');const client=await this.client(s);return new TaskSync(this.io,this.store,client,{...s,active:()=>this.active(token,s),areas:this.areas,assertConnectionCurrent:this.assertConnectionCurrent});}
 private summarize(r:TaskSyncResult){return `Новых: ${r.created} · обновлено: ${r.updated} · принято выполнение: ${r.received} · конфликты: ${r.conflicts} · пропущено: ${r.skipped}.`;}
 async sync(){return this.run('Синхронизация задач…',async(token,s)=>{const engine=await this.engine(token,s),result=await engine.sync();if(token!==this.epoch)throw new DavTimeout();if(!this.active(token,s))throw new Error('Подключение изменилось. Результат начатого запроса сохранён для прежнего списка.');this.result=result;this.status=uiLiveText(()=>this.summarize(result));this.notify();return result;});}
 async resolve(id:string,choice:'remote'|'local'|'recreate'){return this.run('Согласую статус задачи…',async(token,s)=>{const engine=await this.engine(token,s);await engine.resolve(id,choice);if(token!==this.epoch)throw new DavTimeout();const result=await engine.sync();this.result=result;this.status=uiLiveText(()=>this.summarize(result));this.notify();return this.result;});}
 async restoreResult(){const token=this.epoch,s={...this.settings()};if(!s.listUrl)return;const dir='Planner/Data/task-sync/'+await taskConnectionKey(s)+'/runs';const results:TaskSyncResult[]=[];for(const p of await this.io.list(dir)){if(!p.startsWith(dir+'/')||!p.endsWith('.json'))continue;try{const r=parseJSON(await this.io.read(p)??'null');if(isTaskResult(r))results.push(r);}catch{/* Optional observers/results cannot interrupt canonical task persistence. */}}
  if(!this.busy&&token===this.epoch&&this.signature(s)===this.signature()){this.result=results.sort((a,b)=>a.at.localeCompare(b.at)).at(-1);const result=this.result;if(result)this.status=uiLiveText(()=>this.summarize(result));this.notify();}
 }
 dispose(){this.disposed=true;this.epoch++;this.listeners.clear();this.session=undefined;}
}
