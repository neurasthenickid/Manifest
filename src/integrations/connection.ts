import {liveText as uiLiveText,readText as uiReadText,type TextSource} from '../i18n';
import {message as i18nMessage} from '../i18n';
import {localizedError as i18nError} from '../i18n';
import {t as i18nT} from '../i18n';
import type {LifeArea} from '../model';
import type {PlannerStore} from '../model';
import type {FileIO} from '../storage';
import {CaldavClient,type DavCalendar,type DavHttp} from './caldav';
import {CalendarSync,syncHash,type SyncResult} from './calendar-sync';
export interface CalendarConnectionSettings {username:string;calendarUrl:string;areaId:string;mode:'read'|'both';auto:boolean;secretId:string}
export const connectionDefaults=():CalendarConnectionSettings=>({username:'',calendarUrl:'',areaId:'',mode:'read',auto:false,secretId:''});
export interface SecretStore {getSecret(id:string):string|null;setSecret(id:string,value:string):void}
export class CalendarConnection {
 calendars:DavCalendar[]=[];result?:SyncResult;private localized_status:TextSource=i18nMessage("connection.notConnected");get status():string{return uiReadText(this.localized_status);}set status(value:TextSource){this.localized_status=value;}busy=false;
 private session?:{username:string;password:string};private engine?:CalendarSync;private engineKey='';
 constructor(private settings:()=>CalendarConnectionSettings,private save:(s:CalendarConnectionSettings)=>Promise<void>,private io:FileIO,private store:PlannerStore,private http:DavHttp,readonly secrets?:SecretStore,private areas?:()=>LifeArea[]){}
 async password(value:string,remember:boolean){if(this.busy)throw i18nError(i18nMessage("connection.waitForSync"));const s=this.settings();if(!s.username.trim()||!value)throw i18nError(i18nMessage("connection.enterCredentials"));if(remember){if(!this.secrets)throw i18nError(i18nMessage("connection.saveNeedsUpgrade"));const secretId='life-planner-yandex-'+(await syncHash(s.username.toLowerCase())).slice(0,32);this.secrets.setSecret(secretId,value);await this.save({...s,secretId});}this.engine=undefined;this.session={username:s.username,password:value};this.status=i18nMessage("connection.passwordEntered");}
 private async client(){const s={...this.settings()};const secretId='life-planner-yandex-'+(await syncHash(s.username.toLowerCase())).slice(0,32);if(JSON.stringify(s)!==JSON.stringify(this.settings()))throw i18nError(i18nMessage("connection.changed"));const p=this.session?.username===s.username?this.session.password:s.secretId===secretId?this.secrets?.getSecret(secretId):null;if(!p)throw i18nError(i18nMessage("connection.enterDevicePassword"));return new CaldavClient(this.http,s.username,p);}
 private async run<T>(fn:()=>Promise<T>){if(this.busy)throw i18nError(i18nMessage("connection.alreadyConnecting"));this.busy=true;try{return await fn();}catch(e){this.status=uiLiveText(()=>e instanceof Error?e.message:i18nT("connection.failedTitle"));throw new Error(this.status);}finally{this.busy=false;}}
 async discover(){return this.run(async()=>{this.status=i18nMessage("connection.checking");this.calendars=await (await this.client()).discover();this.status=i18nMessage("connection.checkedCalendarCount",{p0:this.calendars.length});return this.calendars;});}
 private async syncEngine(){const s={...this.settings()};if(!s.calendarUrl)throw i18nError(i18nMessage("connection.noEventCalendar"));const key=JSON.stringify(s);if(!this.engine||this.engineKey!==key){this.engine=new CalendarSync(this.io,this.store,await this.client(),{...s,canWrite:()=>{const current=this.settings();return current.mode==='both'&&current.username===s.username&&current.calendarUrl===s.calendarUrl&&current.secretId===s.secretId;},canImport:()=>!!s.areaId&&(!this.areas||this.areas().some(a=>a.id===s.areaId&&a.enabled))});this.engineKey=key;}return this.engine;}
 async sync(){return this.run(async()=>{this.status=i18nMessage("connection.syncing");const result=await (await this.syncEngine()).sync();this.result=result;this.status=uiLiveText(()=>i18nT("connection.eventCounts",{p0:result.received,p1:result.sent,p2:result.removed})+(result.issues.length?i18nT("connection.eventsNeedAttention"):''));return this.result;});}
 async publish(id:string){return this.run(async()=>{await (await this.syncEngine()).publish(id);this.status=i18nMessage("connection.eventPublished");});}
 async resolve(id:string,choice:'remote'|'local'){return this.run(async()=>{await (await this.syncEngine()).resolve(id,choice);if(this.result)this.result.issues=this.result.issues.filter(i=>i.id!==id);this.status=i18nMessage("connection.choiceSaved");});}
 async disconnect(){if(this.busy)throw i18nError(i18nMessage("connection.waitForSync"));await this.save({...connectionDefaults(),username:this.settings().username});this.session=undefined;this.engine=undefined;this.calendars=[];this.result=undefined;this.status=i18nMessage("connection.disconnectedPreserved");}
}
