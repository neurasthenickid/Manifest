import {liveText as uiLiveText,readText as uiReadText,type TextSource} from './i18n';
import {message as i18nMessage} from './i18n';
import {localizedError as i18nError} from './i18n';
import {t as i18nT} from './i18n';
import type { Base, Checkin, Definition, DefinitionVersion, LocalDate, PlannerRecord, Task, TaskSnapshot, Visibility } from './model';
import { assertLocalDate, isLocalDate, weekday } from './periods';
import { validateEvent } from './recurrence';
import {validatePlan} from './task-planning';
import {planDeadline} from './plan-policy';

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,239}$/;
function fail(message: TextSource): never { throw i18nError(uiLiveText(()=>i18nT("validation.record",{p0:uiReadText(message)}))); }
function obj(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || (Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)) fail(i18nMessage("validation.objectExpected"));
}
function str(value: unknown, field: TextSource, empty = false): asserts value is string {
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > 100_000) fail(field);
}
function id(value: unknown): asserts value is string { if (typeof value !== 'string' || !ID.test(value)) fail('ID'); }
function bool(value: unknown, field: TextSource): asserts value is boolean { if (typeof value !== 'boolean') fail(field); }
function date(value: unknown): asserts value is LocalDate { if (!isLocalDate(value)) fail(i18nMessage("validation.date")); }
function optionalDate(value: unknown): void { if (value !== undefined) date(value); }
function timestamp(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(value)
    || !isLocalDate(value.slice(0, 10)) || !Number.isFinite(Date.parse(value))) fail(i18nMessage("validation.zonedTimestamp"));
}
function items(value: unknown): asserts value is DefinitionVersion['items'] {
  if (!Array.isArray(value) || !value.length) fail(i18nMessage("validation.emptyItems"));
  const seen = new Set<string>();
  for (const item of value) { obj(item); id(item.id); str(item.title, i18nMessage("validation.itemTitle")); if (seen.has(item.id)) fail(i18nMessage("validation.duplicateItemId")); seen.add(item.id); }
}
function snapshot(value: unknown): asserts value is TaskSnapshot {
  obj(value); timestamp(value.at); str(value.title, i18nMessage("validation.taskTitle")); id(value.areaId);
  if(value.description!==undefined)str(value.description,i18nMessage("validation.taskDescription"),true);
  if(value.externalStatus!==undefined){obj(value.externalStatus);id(value.externalStatus.receipt);timestamp(value.externalStatus.observedAt);if(value.externalStatus.actionAt!==undefined)timestamp(value.externalStatus.actionAt);bool(value.externalStatus.unknownTime,i18nMessage("validation.externalUnknownTime"));}
  optionalDate(value.plannedDate); optionalDate(value.dueDate); optionalDate(value.completedDate); if(value.featured!==undefined&&typeof value.featured!=='boolean')fail(i18nMessage("validation.taskFavorite"));
  optionalDate(value.effectiveDate);if(value.archived!==undefined)bool(value.archived,i18nMessage("validation.taskArchive"));
  if(value.planPeriod!==undefined){obj(value.planPeriod);validatePlan(value.planPeriod as unknown as import('./model').TaskPlan);}if(value.parentId!==undefined)id(value.parentId);
  if (typeof value.status !== 'string' || !['todo', 'doing', 'done'].includes(value.status)) fail(i18nMessage("validation.taskStatus"));
  if (value.status === 'done') timestamp(value.completedAt);
  else if (value.completedAt !== undefined || value.completedDate !== undefined) fail(i18nMessage("validation.openTaskCompletion"));
}
function type(value: unknown): void { if (typeof value !== 'string' || !['habit', 'morning', 'evening', 'workout'].includes(value)) fail(i18nMessage("validation.listType")); }
function rating(value: unknown, max: number): void {
  if (value !== null && (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max)) fail(i18nMessage("validation.ratingRange"));
}

export function base(recordId: string = crypto.randomUUID()): Base {
  id(recordId);
  return { schemaVersion: 1, id: recordId, version: 0, updatedAt: new Date().toISOString() };
}
// Canonical compound IDs are persisted, not labels. Prefix + fixed-width date + stable ID is collision-free.
export const dayRatingId = (value: LocalDate): string => `day-rating-${value}`;
export const areaRatingId = (weekStart: LocalDate, areaId: string): string => `area-rating-${weekStart}-${areaId}`;
export const dailyAreaRatingId = (value:LocalDate,areaId:string):string => `daily-area-rating-${value}-${areaId}`;
export const visibilityId = (taskId: string, value: LocalDate): string => `visibility-${value}-${taskId}`;
export const checkinId = (definitionId: string, value: LocalDate): string => `checkin-${value}-${definitionId}`;
/** Additional workout sessions have explicit identity; legacy daily forms keep their existing ID. */
export const workoutSessionId=(definitionId:string,value:LocalDate,sessionId:string)=>`${checkinId(definitionId,value)}-session-${sessionId}`;

/** Boundary validation runs on every load/write, including nested history and snapshots. */
export function validateRecord(value: unknown): asserts value is PlannerRecord {
  obj(value);
  if (value.schemaVersion !== 1 && !(value.schemaVersion === 2 && (value.kind === 'event'||value.kind==='task'||value.kind==='checkin'))) fail(i18nMessage("validation.schemaVersion"));
  id(value.id); timestamp(value.updatedAt);
  if (typeof value.version !== 'number' || !Number.isSafeInteger(value.version) || value.version < 0) fail(i18nMessage("validation.recordVersion"));
  switch (value.kind) {
    case 'task': {
      if(value.schemaVersion===1&&(value.planPeriod!==undefined||value.parentId!==undefined))fail(i18nMessage("validation.periodPlanSchema"));
      timestamp(value.createdAt);
      optionalDate(value.createdDate);
      snapshot({ ...value, at: value.createdAt });
      if (!Array.isArray(value.history) || !value.history.length) fail(i18nMessage("validation.taskHistoryMissing"));
      let previous = Date.parse(value.createdAt);
      let previousSnapshot: TaskSnapshot | undefined;
      for (const entry of value.history) {
        snapshot(entry);
        if(value.schemaVersion===1&&(entry.planPeriod!==undefined||entry.parentId!==undefined))fail(i18nMessage("validation.periodHistorySchema"));
        if (Date.parse(entry.at) < previous) fail(i18nMessage("validation.taskHistoryOrder"));
        if (entry.completedAt !== undefined && Date.parse(entry.completedAt) > Date.parse(entry.at)) fail(i18nMessage("validation.completionAfterSnapshot"));
        if (entry.status === 'done') {
          if (previousSnapshot?.status === 'done') {
            if (entry.completedAt !== previousSnapshot.completedAt || entry.completedDate !== previousSnapshot.completedDate) fail(i18nMessage("validation.completionChanged"));
          } else if (Date.parse(entry.completedAt!) !== Date.parse(entry.at)) fail(i18nMessage("validation.completionTransition"));
        }
        if(entry.completedDate && entry.completedDate < (value.createdDate??(value.createdAt).slice(0,10)))fail(i18nMessage("validation.completionBeforeCreation"));
        previous = Date.parse(entry.at);
        previousSnapshot = entry;
      }
      if ((value.history[0] as TaskSnapshot).at !== value.createdAt) fail(i18nMessage("validation.firstSnapshot"));
      const last = value.history[value.history.length - 1] as TaskSnapshot;
      for (const key of ['title', 'areaId', 'plannedDate', 'dueDate', 'status', 'completedAt','completedDate','parentId','featured','archived'] as const) if (last[key] !== value[key]) fail(i18nMessage("validation.taskSnapshot"));
      const currentPlan=value.planPeriod as Task['planPeriod'];
      if(last.planPeriod?.type!==currentPlan?.type||last.planPeriod?.date!==currentPlan?.date)fail(i18nMessage("validation.planHistory"));
      break;
    }
    case 'event':
      validateEvent(value);
      break;
    case 'visibility':
      id(value.taskId); date(value.noteDate); bool(value.hidden, i18nMessage("validation.hiding"));
      if (value.id !== visibilityId(value.taskId, value.noteDate)) fail(i18nMessage("validation.hidingId"));
      break;
    case 'day-rating':
      date(value.date); rating(value.value, 100);
      if (value.id !== dayRatingId(value.date)) fail(i18nMessage("validation.dayRatingId"));
      break;
    case 'area-rating':
      date(value.weekStart); id(value.areaId); str(value.areaTitle, i18nMessage("validation.areaTitle")); rating(value.value, 10);
      if (weekday(value.weekStart) !== 1 || value.policyVersion !== 1 || value.id !== areaRatingId(value.weekStart, value.areaId)) fail(i18nMessage("validation.weekRatingRule"));
      break;
    case 'daily-area-rating':
      date(value.date); id(value.areaId); str(value.areaTitle,i18nMessage("validation.areaTitle")); rating(value.value,10);
      if(value.policyVersion!==2 || value.id!==dailyAreaRatingId(value.date,value.areaId))fail(i18nMessage("validation.areaRatingId"));
      break;
    case 'definition': {
      type(value.type);
      if(value.lifecycle!==undefined){if(!Array.isArray(value.lifecycle))fail(i18nMessage("validation.archiveHistory"));let last='';for(const entry of value.lifecycle){obj(entry);date(entry.date);bool(entry.archived,i18nMessage("validation.listArchive"));if(entry.date<=last)fail(i18nMessage("validation.archiveOrder"));last=entry.date;}}
      if (!Array.isArray(value.versions) || !value.versions.length) fail(i18nMessage("validation.listVersions"));
      let previous = '';
      for (const version of value.versions) {
        obj(version); date(version.effectiveDate); str(version.title, i18nMessage("validation.listTitle")); items(version.items);
        if (version.effectiveDate <= previous) fail(i18nMessage("validation.listVersionDates"));
        previous = version.effectiveDate;
        if (!Array.isArray(version.weekdays) || !version.weekdays.every(d => Number.isInteger(d) && d >= 1 && d <= 7) || new Set(version.weekdays).size !== version.weekdays.length) fail(i18nMessage("validation.scheduleDays"));
      }
      break;
    }
    case 'checkin': {
      id(value.definitionId); date(value.date); type(value.definitionType); str(value.title, i18nMessage("validation.markTitle")); items(value.items);
      obj(value.states); bool(value.finalized, i18nMessage("validation.confirmation")); str(value.comment, i18nMessage("validation.comment"), true);
      const itemIds = new Set(value.items.map(item => item.id));
      for (const [key, state] of Object.entries(value.states)) { if (!itemIds.has(key)) fail(i18nMessage("validation.unknownItemState")); bool(state, i18nMessage("validation.itemState")); }
      if(value.schemaVersion===2){if(value.definitionType!=='workout')fail(i18nMessage("validation.sessionSchema"));id(value.sessionId);if(value.id!==workoutSessionId(value.definitionId,value.date,value.sessionId))fail(i18nMessage("validation.sessionId"));}
      else if(value.sessionId!==undefined||value.id !== checkinId(value.definitionId, value.date)) fail(i18nMessage("validation.markId"));
      break;
    }
    default: fail(i18nMessage("validation.unknownType"));
  }
}

/** Keep the calendar day and offset of completion even when the device changes time zone later. */
export function localTimestamp(now = new Date()): string {
  const offset = -now.getTimezoneOffset();
  const wall = new Date(now.getTime() + offset * 60_000).toISOString().slice(0, -1);
  return `${wall}${offset < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}`;
}
export type TaskFields = Pick<Task, 'title' | 'areaId'> & Partial<Pick<Task, 'description'|'externalStatus'|'plannedDate' | 'dueDate' | 'status'|'planPeriod'|'parentId'|'featured'|'archived'>>;
export type TaskPatch = Partial<TaskFields>;
function takeSnapshot(task: Omit<Task, 'history'> | Task, at: string,effectiveDate?:LocalDate): TaskSnapshot {
  return { at, title: task.title,...(task.description===undefined?{}:{description:task.description}),...(task.externalStatus===undefined?{}:{externalStatus:task.externalStatus}),areaId: task.areaId, plannedDate: task.plannedDate, dueDate: task.dueDate, status: task.status, completedAt: task.completedAt,completedDate:task.completedDate,planPeriod:task.planPeriod,parentId:task.parentId,featured:task.featured,archived:task.archived,effectiveDate };
}
export function newTask(fields: TaskFields, at = localTimestamp(), completedDate?:LocalDate,createdDate?:LocalDate): Task {
  const task: Task = { ...base(), ...fields, schemaVersion:fields.planPeriod||fields.parentId?2:1,kind: 'task', status: fields.status ?? 'todo', createdAt: at, history: [] };
  if (task.status === 'done') {task.completedAt = at;if(completedDate)task.completedDate=completedDate;}
  if(createdDate)task.createdDate=createdDate;
  task.history = [takeSnapshot(task, at)];
  validateRecord(task); return task;
}
export function changeTask(task: Task, patch: TaskPatch, at = localTimestamp(), completedDate?:LocalDate,effectiveDate?:LocalDate): Task {
  validateRecord(task); timestamp(at);
  const next:Task = { ...task, ...patch,schemaVersion:task.schemaVersion===2||patch.planPeriod||patch.parentId?2:1 };
  if(patch.status!==undefined&&patch.status!==task.status&&patch.externalStatus===undefined)delete next.externalStatus;
  if (next.status === 'done') {next.completedAt = task.status === 'done' ? task.completedAt : at;next.completedDate=task.status==='done'?task.completedDate:completedDate;}
  else {delete next.completedAt;delete next.completedDate;}
  next.history = [...task.history, takeSnapshot(next, at,effectiveDate)];
  validateRecord(next); return next;
}
export type TaskCategory = 'today' | 'overdue' | 'past' | 'backlog' | 'future' | 'done';
export function taskCategory(task: Task, value: LocalDate): TaskCategory {
  assertLocalDate(value);
  if (task.status === 'done') return 'done';
  const due=planDeadline(task);
  if (due && due < value) return 'overdue';
  if (task.plannedDate === value || task.planPeriod?.type==='day'&&task.planPeriod.date===value || due === value) return 'today';
  if (task.plannedDate && task.plannedDate < value) return 'past';
  if (!task.plannedDate && !task.dueDate) return 'backlog';
  return 'future';
}
export function visibleTasks(tasks: Task[], visibility: Visibility[], value: LocalDate): Task[] {
  const hidden = new Set(visibility.filter(v => v.noteDate === value && v.hidden).map(v => v.taskId));
  return tasks.filter(task => !hidden.has(task.id) && taskCategory(task, value) !== 'future');
}
export function definitionAt(definition: Definition, value: LocalDate): DefinitionVersion | undefined {
  assertLocalDate(value);
  for (let index = definition.versions.length - 1; index >= 0; index--) if (definition.versions[index].effectiveDate <= value) {const v=definition.versions[index];return definition.lifecycle?.filter(e=>e.date<=value).at(-1)?.archived?{...v,weekdays:[]}:v;}
  return undefined;
}
export function archiveDefinition(definition:Definition,value:LocalDate,archived:boolean):Definition {
 assertLocalDate(value);const result={...definition,lifecycle:[...(definition.lifecycle??[]).filter(e=>e.date!==value),{date:value,archived}].sort((a,b)=>a.date.localeCompare(b.date))};validateRecord(result);return result;
}
/**
 * Definitions are append-only histories: check-ins already made retain their own
 * item and title snapshots, while a changed list starts from a later local day.
 */
export function appendDefinitionVersion(definition: Definition, next: DefinitionVersion): Definition {
  validateRecord(definition);
  const previous = definition.versions[definition.versions.length - 1];
  if (next.effectiveDate <= previous.effectiveDate) throw i18nError(i18nMessage("lists.versionMustBeLater"));
  const version: DefinitionVersion = {
    effectiveDate: next.effectiveDate,
    title: next.title.trim(),
    weekdays: [...next.weekdays],
    items: next.items.map(item => ({ id: item.id, title: item.title.trim() })),
  };
  if (definition.type === 'habit' && version.items.length !== 1) throw i18nError(i18nMessage("habits.oneAction"));
  const result: Definition = { ...definition, versions: [...definition.versions, version] };
  validateRecord(result);
  return result;
}
/** An explicit edit on an earlier note may insert a version; later versions and check-ins stay intact. */
export function setDefinitionVersion(definition:Definition,next:DefinitionVersion):Definition {
 const version={...next,title:next.title.trim(),weekdays:[...next.weekdays],items:next.items.map(item=>({...item,title:item.title.trim()}))};
 const result={...definition,versions:[...definition.versions.filter(v=>v.effectiveDate!==next.effectiveDate),version].sort((a,b)=>a.effectiveDate.localeCompare(b.effectiveDate))};
 validateRecord(result);return result;
}
export function newCheckin(definition: Definition, value: LocalDate): Checkin {
  const version = definitionAt(definition, value);
  if (!version || !version.weekdays.includes(weekday(value))) throw i18nError(i18nMessage("lists.notScheduled"));
  return { ...base(checkinId(definition.id, value)), kind: 'checkin', definitionId: definition.id, date: value, definitionType: definition.type,
    title: version.title, items: version.items.map(item => ({ ...item })), states: {}, finalized: false, comment: '' };
}
