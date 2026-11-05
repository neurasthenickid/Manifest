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
