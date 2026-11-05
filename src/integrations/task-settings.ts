import {message as i18nMessage} from '../i18n';
import {localizedError as i18nError} from '../i18n';

import {object,parseJSON} from '../json';
import type {FileIO} from '../storage';
import {normalizeTaskConnection,taskConnectionDefaults,type TaskConnectionSettings} from './task-connection';
/** Shared vault configuration; the password never enters this file. */
export class TaskSettingsFile {
 private source:string|null=null;private loaded=false;readonly path='Planner/Data/task-connection.json';
 constructor(private io:FileIO){}
 async assertCurrent(){if(!this.loaded||await this.io.read(this.path)!==this.source)throw i18nError(i18nMessage("taskSettings.vaultChanged"));}
 async load(){const raw=await this.io.read(this.path);if(raw===null){this.source=null;this.loaded=true;return taskConnectionDefaults();}let data:Record<string,unknown>;try{data=object(parseJSON(raw));if(data.schemaVersion!==1||!data.settings||typeof data.settings!=='object')throw new Error();}catch{throw i18nError(i18nMessage("taskSettings.corrupt"));}this.source=raw;this.loaded=true;return normalizeTaskConnection(data.settings);}
 async save(settings:TaskConnectionSettings){if(!this.loaded)throw i18nError(i18nMessage("taskSettings.notLoaded"));const source=this.source;if(await this.io.read(this.path)!==source)throw i18nError(i18nMessage("taskSettings.otherDeviceChanged"));await this.io.mkdir('Planner/Data');const raw=JSON.stringify({schemaVersion:1,settings:normalizeTaskConnection(settings)},null,2);if(source!==null&&this.io.replace)await this.io.replace(this.path,source,raw);else if(source===null&&this.io.create){if(!await this.io.create(this.path,raw))throw i18nError(i18nMessage("taskSettings.createdElsewhere"));}else{if(await this.io.read(this.path)!==source)throw i18nError(i18nMessage("taskSettings.changedSaving"));await this.io.write(this.path,raw);}if(await this.io.read(this.path)!==raw)throw i18nError(i18nMessage("taskSettings.unverified"));this.source=raw;}
}
