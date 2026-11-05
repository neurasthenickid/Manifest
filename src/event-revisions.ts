import {message as i18nMessage} from './i18n';
import {localizedError as i18nError} from './i18n';

import {object,parseJSON} from './json';
import type {CalendarEvent} from './model';
import type {FileIO} from './storage';
import {validateRecord} from './domain';
import {canonicalJSON} from './task-revisions';
export interface EventRevision {record:CalendarEvent;parents:string[]}
export async function eventKey(record:CalendarEvent){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalJSON(record))))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export async function eventRevisions(io:FileIO,root:string){const result=new Map<string,EventRevision>();for(const path of await io.list(root+'/event-revisions')){if(!path.startsWith(root+'/event-revisions/')||!path.endsWith('.json'))continue;try{const r=object(parseJSON(await io.read(path)??'null'));validateRecord(r.record);if(r.record.kind!=='event'||!Array.isArray(r.parents)||r.parents.some((p:unknown)=>typeof p!=='string'||! /^[a-f0-9]{64}$/.test(p))||path.split('/').at(-2)!==r.record.id||!path.endsWith('/'+await eventKey(r.record)+'.json'))throw Error();result.set(await eventKey(r.record),{record:r.record,parents:r.parents as string[]});}catch{throw i18nError(i18nMessage("calendar.journalCorrupt"));}}return result;}
export async function rememberEvent(io:FileIO,root:string,record:CalendarEvent,parents:CalendarEvent[]=[]){const key=await eventKey(record),path=root+'/event-revisions/'+record.id+'/'+key+'.json',existing=await io.read(path);if(existing!==null)return;const raw=canonicalJSON({record,parents:await Promise.all(parents.map(eventKey))});await io.mkdir(root+'/event-revisions/'+record.id);if(io.create){if(!await io.create(path,raw)&&await io.read(path)!==raw)throw i18nError(i18nMessage("calendar.journalConflict"));}else await io.write(path,raw);if(await io.read(path)!==raw)throw i18nError(i18nMessage("calendar.snapshotUnverified"));}
export function eventDescends(revisions:Map<string,EventRevision>,child:string,parent:string){const visiting=new Set<string>();const visit=(key:string):boolean=>{if(key===parent)return true;if(visiting.has(key))return false;visiting.add(key);return(revisions.get(key)?.parents??[]).some(visit);};return visit(child);}
