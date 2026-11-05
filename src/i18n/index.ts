import {messages} from './messages';

export const LANGUAGES=['ru','en','de','fr','nl','pl','es','pt'] as const;
export type Language=typeof LANGUAGES[number];
export type LanguageSetting=Language|'auto';
export const LANGUAGE_NAMES:Record<Language,string>={ru:'Русский',en:'English',de:'Deutsch',fr:'Français',nl:'Nederlands',pl:'Polski',es:'Español',pt:'Português'};
export const LOCALES:Record<Language,string>={ru:'ru-RU',en:'en-GB',de:'de-DE',fr:'fr-FR',nl:'nl-NL',pl:'pl-PL',es:'es-ES',pt:'pt-PT'};
export type Message=string|{readonly other:string;readonly [category:string]:string};
export type Key=typeof messages[number][0];
type EnglishMessages={[Row in typeof messages[number] as Row[0]]:Row[2]};
type English<K extends Key>=EnglishMessages[K];
type MessageString<T>=T extends string?T:T extends object?T[keyof T]:never;
type Placeholders<S>=S extends `${infer Before}{{${string}}}${infer After}`?Placeholders<Before>|Placeholders<After>:S extends `${string}{${infer P}}${infer Rest}`?P|Placeholders<Rest>:never;
type Names<K extends Key>=Placeholders<MessageString<English<K>>>;
export type PlainKey={[K in Key]:[Names<K>] extends [never]?K:never}[Key];
export type Params<K extends Key>={[P in Names<K>]:P extends 'count'?number:string|number};
type Arguments<K extends Key>=[Names<K>] extends [never]?[]:[params:Params<K>];
export const catalogs=Object.fromEntries(LANGUAGES.map((language,i)=>[language,Object.fromEntries(messages.map(row=>[row[0],row[i+1]]))])) as Record<Language,Record<Key,Message>>;
let language:Language='ru';
const subscribers=new Set<()=>void>();
export const currentLanguage=()=>language;
export const currentLocale=()=>LOCALES[language];
export function baseLanguage(value:string):Language{const base=value.trim().toLowerCase().split(/[-_]/)[0];return LANGUAGES.includes(base as Language)?base as Language:'en';}
export function resolveLanguage(setting:LanguageSetting,obsidianLanguage:string):Language{return setting==='auto'?baseLanguage(obsidianLanguage):setting;}
export function validLanguage(value:unknown):value is LanguageSetting{return value==='auto'||LANGUAGES.includes(value as Language);}
export function setLanguage(value:Language){if(value===language)return;language=value;refreshBindings();for(const listener of [...subscribers])listener();}
export function onLanguageChange(listener:()=>void){subscribers.add(listener);return()=>{subscribers.delete(listener);};}
export function translateMessage(message:Message,lang:Language,params:Record<string,string|number>={},grammarLanguage:Language=lang):string{
 const text=typeof message==='string'?message:message[new Intl.PluralRules(LOCALES[grammarLanguage]).select(Number(params.count??0))]??message.other;
 return text.replace(/\{\{[^{}]*\}\}|\{([A-Za-z0-9_]+)\}/g,(token,key:string|undefined)=>key===undefined?token:params[key]===undefined?'':typeof params[key]==='number'?new Intl.NumberFormat(LOCALES[lang]).format(params[key]):String(params[key]));
}
export function translate<K extends Key>(lang:Language,key:K,...args:Arguments<K>):string{
 const params=(args[0]??{}) as Record<string,string|number>,candidate=catalogs[lang]?.[key],usable=(value:Message|undefined)=>typeof value==='string'?!!value.trim():!!value?.other?.trim(),value=usable(candidate)?candidate:catalogs.en[key];
 return usable(value)?translateMessage(value,lang,params,usable(candidate)?lang:'en'):'Text unavailable';
}
export function t<K extends Key>(key:K,...args:Arguments<K>):string{return translate(language,key,...args);}

/** Explicit message descriptors bind only plugin-owned UI text, never arbitrary user text. */
export interface LocalizedText {readonly localized:true;read:()=>string;toString:()=>string;}
export type TextSource=string|LocalizedText;
export function message<K extends Key>(key:K,...args:Arguments<K>):LocalizedText{const read=()=>t(key,...args);return {localized:true,read,toString:read};}
export const readText=(value:TextSource)=>typeof value==='string'?value:value.read();
export function liveText(reader:()=>TextSource):LocalizedText{const read=()=>readText(reader());return {localized:true,read,toString:read};}
type Binding={property?:'textContent'|'placeholder'|'title';attribute?:string;value:LocalizedText;textNode?:Text};
const bindings=new WeakMap<Element,Map<string,Binding>>(),targets=new Set<WeakRef<Element>>();
function write(node:Element,binding:Binding){const text=binding.value.read();if(binding.attribute)node.setAttribute(binding.attribute,text);else if(binding.property==='textContent'){
 if(!binding.textNode){node.textContent='';binding.textNode=node.ownerDocument.createTextNode(text);node.append(binding.textNode);}
 else if(binding.textNode.parentNode===node)binding.textNode.data=text;
 }else (node as unknown as Record<string,string>)[binding.property!]=text;}
function bind(node:Element,value:TextSource,property?:Binding['property'],attribute?:string){
 const id=attribute?'attr:'+attribute:property!,current=bindings.get(node);current?.delete(id);
 if(typeof value==='string'){if(attribute)node.setAttribute(attribute,value);else (node as unknown as Record<string,string>)[property!]=value;return;}
 const map=current??new Map<string,Binding>();if(!current){bindings.set(node,map);targets.add(new WeakRef(node));}
 const binding={property,attribute,value};map.set(id,binding);write(node,binding);
}
export function setText(node:Element,value:TextSource){bind(node,value,'textContent');}
export function setAttribute(node:Element|null|undefined,name:string,value:TextSource){if(node)bind(node,value,undefined,name);}
export function setProperty(node:Element,property:'placeholder'|'title',value:TextSource){bind(node,value,property);}
function refreshBindings(){for(const ref of targets){const node=ref.deref();if(!node){targets.delete(ref);continue;}if(!node.isConnected)continue;for(const value of bindings.get(node)?.values()??[])write(node,value);}}

/** Calendar dates are formatted at UTC noon and never converted to a local instant. */
export function displayDate(iso:string,options:Intl.DateTimeFormatOptions={year:'numeric',month:'2-digit',day:'2-digit'}):string{return new Intl.DateTimeFormat(currentLocale(),{...options,timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z'));}
export function displayNumber(value:number,options:Intl.NumberFormatOptions={}):string{return new Intl.NumberFormat(currentLocale(),options).format(value);}
export function displayPercent(value:number,maximumFractionDigits=2):string{return new Intl.NumberFormat(currentLocale(),{style:'percent',maximumFractionDigits}).format(value/100);}
export function dateText(iso:string,options?:Intl.DateTimeFormatOptions):LocalizedText{const read=()=>displayDate(iso,options);return {localized:true,read,toString:read};}

/** Labels only: period keys, filenames and ISO-week arithmetic stay in periods.ts. */
export function displayPeriod(p:import('../model').Period):string {
 if(p.type==='day')return displayDate(p.start);
 if(p.type==='week')return p.key.split('-')[1];
 if(p.type==='month')return displayDate(p.start,{month:'long',year:'numeric'});
 if(p.type==='quarter')return t('calendar.quarterTitle',{p0:String(Math.ceil(Number(p.start.slice(5,7))/3)),p1:p.start.slice(0,4)});
 return p.start.slice(0,4);
}

/** Retain the original Error class/cause and stable interpolation values while its UI message follows language changes. */
export function localizedError(value:LocalizedText):Error;
export function localizedError<T extends Error>(value:LocalizedText,create:(message:string)=>T):T;
export function localizedError(value:LocalizedText,create:(message:string)=>Error=message=>new Error(message)):Error {
 return bindLocalizedError(create(value.read()),value);
}
export const weekdayLabels=()=>Array.from({length:7},(_,index)=>liveText(()=>{
 const label=displayDate('2026-11-'+String(index+2).padStart(2,'0'),{weekday:'short'});
 return currentLanguage()==='ru'?label.charAt(0).toLocaleUpperCase(currentLocale())+label.slice(1):label;
}));

export function bindLocalizedError<T extends Error>(error:T,value:LocalizedText):T {Object.defineProperty(error,'message',{get:()=>value.read(),configurable:true});return error;}
/** Ephemeral diagnostics keep their string-array API and serialize as ordinary strings. Saved history is never translated by text matching. */
export function appendLocalized(target:string[],value:TextSource){Object.defineProperty(target,target.length,{get:()=>readText(value),enumerable:true,configurable:true});}

/** Refresh a bound value during interaction without replacing its control or text node. */
export function refreshLocalized(node:Element){for(const binding of bindings.get(node)?.values()??[])write(node,binding);}
