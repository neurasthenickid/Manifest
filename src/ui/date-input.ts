import {field} from './elements';
import {dateText,setProperty,type TextSource} from '../i18n';
import {assertLocalDate,isLocalDate} from '../periods';
import {localizedError,message} from '../i18n';
/** All supported locales use day-month-year (English uses en-GB). Accept their separators and legacy dot dates without changing machine dates. */
export function parseInputDate(value:string):string {
 const input=value.trim();if(isLocalDate(input))return input;
 const match=/^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(input);
 if(!match)throw localizedError(message('calendar.invalidInputDate'));
 const iso=`${match[4]}-${match[3].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
 try{assertLocalDate(iso);}catch{throw localizedError(message('calendar.invalidInputDate'));}return iso;
}

/** Localized format guidance without binding or rewriting the user's editable value. */
export function dateField(parent:HTMLElement,title:TextSource,value=''){const input=field(parent,title,value);setProperty(input,'placeholder',dateText('2026-11-05'));return input;}
