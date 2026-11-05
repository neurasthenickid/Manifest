import {readText,liveText,type TextSource} from '../i18n';
import {message as i18nMessage} from '../i18n';
import {localizedError as i18nError} from '../i18n';

import {t as i18nT} from '../i18n';
import bundled from './catalog.json';
import plugin from '../../manifest.json';
export interface HeaderFile {path:string;bytes:number;sha256:string}
export interface HeaderManifest {schemaVersion:1;version:string;minPluginVersion:string;maxPluginMajor:number;files:HeaderFile[]}
export const HEADER_CATALOG=bundled as HeaderManifest;
export interface HeaderIO {read(path:string):Promise<string|null>;write(path:string,value:string):Promise<void>;readBinary(path:string):Promise<ArrayBuffer|null>;writeBinary(path:string,value:ArrayBuffer):Promise<void>;mkdir(path:string):Promise<void>}
export interface HeaderSource {manifest(signal?:AbortSignal):Promise<ArrayBuffer>;image(sha256:string,signal?:AbortSignal):Promise<ArrayBuffer>}
export type HeaderPhase='missing'|'checking'|'downloading'|'installed'|'update'|'error'|'cancelled';
export interface HeaderState {phase:HeaderPhase;completed:number;total:number;bytes:number;totalBytes:number;version?:string;message:string}
const encoder=new TextEncoder();
export async function headerHash(bytes:ArrayBuffer){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export function staticWebp(bytes:ArrayBuffer){const b=new Uint8Array(bytes),view=new DataView(bytes),ascii=(from:number,to:number)=>String.fromCharCode(...b.subarray(from,to));if(b.length<20||ascii(0,4)!=='RIFF'||ascii(8,12)!=='WEBP'||view.getUint32(4,true)+8!==b.length)return false;let pos=12,image=false;for(;pos+8<=b.length;){const size=view.getUint32(pos+4,true),type=ascii(pos,pos+4);if(['ANIM','ANMF'].includes(type)||pos+8+size>b.length||type==='VP8X'&&(b[pos+8]&2))return false;if(['VP8 ','VP8L'].includes(type)&&size>0)image=true;pos+=8+size+size%2;}return image&&pos===b.length;}
export function parseHeaderManifest(value:unknown,catalog=HEADER_CATALOG,pluginVersion=plugin.version,installed=false):HeaderManifest{
 if(!value||typeof value!=='object')throw i18nError(i18nMessage("headers.invalidManifest"));const m=value as HeaderManifest;
 const semver=(v:unknown)=>typeof v==='string'&&/^\d+\.\d+\.\d+$/.test(v),compare=(a:string,b:string)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];};
 if(m.schemaVersion!==1||!semver(m.version)||!semver(m.minPluginVersion)||!Number.isSafeInteger(m.maxPluginMajor)||m.maxPluginMajor<Number(pluginVersion.split('.')[0])||compare(m.minPluginVersion,pluginVersion)>0)throw i18nError(i18nMessage("headers.incompatibleVersion"));
 if(!Array.isArray(m.files)||!m.files.length||!installed&&m.files.length!==catalog.files.length||m.files.length>2000)throw i18nError(i18nMessage("headers.incompleteList"));
 const allowed=new Set(catalog.files.map(f=>f.path)),seen=new Set<string>(),hashSizes=new Map<string,number>();let total=0;
 for(const f of m.files){if(!f||typeof f.path!=='string'||!installed&&!allowed.has(f.path)||seen.has(f.path)||!/^(?:collection\/)?[a-z0-9-]+\.webp$/.test(f.path)||!Number.isSafeInteger(f.bytes)||f.bytes<20||f.bytes>8*1024*1024||typeof f.sha256!=='string'||!/^[a-f0-9]{64}$/.test(f.sha256))throw i18nError(i18nMessage("headers.invalidFile"));if(hashSizes.has(f.sha256)&&hashSizes.get(f.sha256)!==f.bytes)throw i18nError(i18nMessage("headers.inconsistentSize"));hashSizes.set(f.sha256,f.bytes);seen.add(f.path);total+=f.bytes;}
 if(total>512*1024*1024)throw i18nError(i18nMessage("headers.tooLarge"));
 return {schemaVersion:1,version:m.version,minPluginVersion:m.minPluginVersion,maxPluginMajor:m.maxPluginMajor,files:m.files.map(f=>({path:f.path,bytes:f.bytes,sha256:f.sha256}))};
}
const unique=(manifest:HeaderManifest)=>[...new Map(manifest.files.map(f=>[f.sha256,f])).values()];
const sameManifest=(a:HeaderManifest,b:HeaderManifest)=>a.version===b.version&&a.files.length===b.files.length&&a.files.every(f=>b.files.some(g=>f.path===g.path&&f.bytes===g.bytes&&f.sha256===g.sha256));
const compareVersion=(a:string,b:string)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];};
const totalBytes=(manifest:HeaderManifest)=>unique(manifest).reduce((n,f)=>n+f.bytes,0);
interface Receipt {schemaVersion:1;directory:string;manifest:HeaderManifest}
/** Only image objects and two small data receipts are written under this managed root.
 * No archives, executable payloads, arbitrary destinations or changes to user media. */
export class HeaderCollection {
 private stateMessage:TextSource=i18nMessage('headers.notDownloaded');
 state:HeaderState={phase:'missing',completed:0,total:HEADER_CATALOG.files.length,bytes:0,totalBytes:totalBytes(HEADER_CATALOG),get message(){return i18nT("headers.notDownloaded");}};
 private listeners=new Set<()=>void>();private active?:Receipt;private legacyManifest?:HeaderManifest;private remote?:HeaderManifest;private cancelled=false;private operation?:Promise<void>;private ready=false;private abort?:AbortController;
 // eslint-disable-next-line no-control-regex -- A NUL must never reach the mobile filesystem adapter.
 constructor(private io:HeaderIO,private pluginDir:string,private source:HeaderSource,private catalog=HEADER_CATALOG){if(!pluginDir||pluginDir.split('/').some(s=>s==='..'||s==='.'||!s)||/[:\\\u0000]/.test(pluginDir))throw i18nError(i18nMessage("headers.invalidPluginFolder"));this.emit({total:catalog.files.length,totalBytes:totalBytes(catalog)});}
 private get root(){return this.pluginDir+'/header-collection';}
 subscribe(fn:()=>void){this.listeners.add(fn);return()=>{this.listeners.delete(fn);};}
 private emit(patch:Partial<Omit<HeaderState,'message'>>&{message?:TextSource}){if(patch.message!==undefined)this.stateMessage=patch.message;const text=this.stateMessage;this.state={...this.state,...patch,get message(){return readText(text);}};for(const fn of this.listeners)fn();}
 private async valid(path:string,file:HeaderFile){try{const b=await this.io.readBinary(path);return b&&b.byteLength===file.bytes&&staticWebp(b)&&await headerHash(b)===file.sha256?b:null;}catch{return null;}}
 private async receipt(name:string):Promise<Receipt|undefined>{try{const raw=await this.io.read(this.root+'/'+name);if(!raw||raw.length>512_000)return;const r=JSON.parse(raw) as Receipt;if(r.schemaVersion!==1||typeof r.directory!=='string'||!/^versions\/[a-f0-9]{64}$/.test(r.directory))return;const manifest=parseHeaderManifest(r.manifest,this.catalog,plugin.version,true);if(r.directory!=='versions/'+await headerHash(encoder.encode(JSON.stringify(manifest)).buffer))return;for(const f of unique(manifest))if(!await this.valid(this.root+'/'+r.directory+'/'+f.sha256+'.webp',f))return;return {...r,manifest};}catch{return;}}
 private run(work:()=>Promise<void>){if(this.operation)return this.operation;this.cancelled=false;this.abort=new AbortController();this.operation=work().catch(error=>{const cancelled=this.cancelled;this.emit({phase:cancelled?'cancelled':'error',message:liveText(()=>cancelled?i18nT("headers.downloadCancelled"):this.explain(error))});}).finally(()=>{this.operation=undefined;});return this.operation;}
 private explain(error:unknown){const text=error instanceof Error?error.message:String(error);if(/space|quota|ENOSPC|disk full/i.test(text))return i18nT("headers.noSpace");if(/source not configured/.test(text))return i18nT("headers.sourceNotConfigured");if(/timeout|network|fetch|connection/i.test(text))return i18nT("headers.downloadFailed");return text.slice(0,240)||i18nT("headers.installFailed");}
 private checkpoint(){if(this.cancelled)throw new Error('cancelled');}
 initialize(){return this.run(async()=>{this.emit({phase:'checking',message:i18nMessage("headers.verifying")});this.active=await this.receipt('active.json')??await this.receipt('previous.json');if(!this.active){const files:HeaderFile[]=[];for(const f of this.catalog.files){this.checkpoint();if(await this.valid(this.pluginDir+'/media/'+f.path,f))files.push(f);}if(files.length)this.legacyManifest={...this.catalog,files};}this.ready=true;const installed=this.active?.manifest??this.legacyManifest;this.emit({phase:installed?(compareVersion(installed.version,this.catalog.version)<=0&&!sameManifest(installed,this.catalog)?'update':'installed'):'missing',version:installed?.version,message:liveText(()=>installed?i18nT("headers.installed"):i18nT("headers.notDownloaded"))});});}
 resolve(file:string){if(!this.ready)return;const manifest=this.active?.manifest??this.legacyManifest,entry=manifest?.files.find(f=>f.path===file);if(!entry)return;return this.active?this.root+'/'+this.active.directory+'/'+entry.sha256+'.webp':this.pluginDir+'/media/'+file;}
 cancel(){this.cancelled=true;this.abort?.abort();this.emit({message:i18nMessage("headers.cancelling")});}
 private async wait<T>(request:Promise<T>){const signal=this.abort!.signal;if(signal.aborted)throw new Error('cancelled');let stop:()=>void=()=>{};try{return await Promise.race([request,new Promise<never>((_,reject)=>{stop=()=>reject(new Error('cancelled'));signal.addEventListener('abort',stop,{once:true});})]);}finally{signal.removeEventListener('abort',stop);}}
 private async remoteManifest(){const bytes=await this.wait(this.source.manifest(this.abort?.signal));this.checkpoint();if(bytes.byteLength>512_000)throw i18nError(i18nMessage("headers.manifestTooLarge"));return parseHeaderManifest(JSON.parse(new TextDecoder().decode(bytes)),this.catalog);}
 check(){return this.run(async()=>{this.emit({phase:'checking',message:i18nMessage("headers.checkingUpdate")});this.remote=await this.remoteManifest();const installed=this.active?.manifest??this.legacyManifest,same=installed&&sameManifest(installed,this.remote);this.emit({phase:same?'installed':installed?'update':'missing',total:this.remote.files.length,totalBytes:totalBytes(this.remote),message:liveText(()=>same?i18nT("headers.installed"):installed?i18nT("headers.updateAvailable"):i18nT("headers.notDownloaded"))});});}
 download(){return this.run(async()=>{
  this.emit({phase:'downloading',completed:0,bytes:0,message:i18nMessage("headers.preparingDownload")});const manifest=await this.remoteManifest();const installed=this.active?.manifest??this.legacyManifest;if(installed&&compareVersion(manifest.version,installed.version)<0)throw i18nError(i18nMessage("headers.newerInstalled"));this.remote=manifest;const identity=await headerHash(encoder.encode(JSON.stringify(manifest)).buffer),directory='versions/'+identity,destination=this.root+'/'+directory;
  await this.io.mkdir(destination);this.checkpoint();const objects=unique(manifest),allBytes=totalBytes(manifest);this.emit({total:manifest.files.length,totalBytes:allBytes});let completed=0,bytes=0;
  for(const f of objects){this.checkpoint();let image=await this.valid(destination+'/'+f.sha256+'.webp',f);if(!image){const existing=this.resolve(f.path);if(existing)image=await this.valid(existing,f);if(!image){image=await this.wait(this.source.image(f.sha256,this.abort?.signal));this.checkpoint();if(image.byteLength!==f.bytes||!staticWebp(image)||await headerHash(image)!==f.sha256)throw i18nError(i18nMessage("headers.corruptImage"));}this.checkpoint();await this.io.writeBinary(destination+'/'+f.sha256+'.webp',image);this.checkpoint();if(!await this.valid(destination+'/'+f.sha256+'.webp',f))throw i18nError(i18nMessage("headers.verifyImageFailed"));}bytes+=f.bytes;completed+=manifest.files.filter(item=>item.sha256===f.sha256).length;this.emit({bytes,completed,message:i18nMessage("headers.imageProgress",{p0:completed,p1:manifest.files.length})});}
  this.checkpoint();const receipt:Receipt={schemaVersion:1,directory,manifest},text=JSON.stringify(receipt);if(this.active)await this.io.write(this.root+'/previous.json',JSON.stringify(this.active));this.checkpoint();await this.io.write(this.root+'/active.json',text);if(await this.io.read(this.root+'/active.json')!==text)throw i18nError(i18nMessage("headers.saveStateFailed"));this.active=receipt;this.legacyManifest=undefined;this.ready=true;this.emit({phase:'installed',version:manifest.version,message:i18nMessage("headers.installed")});
 });}
}
