import {t as i18nT,setText as uiSetText} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setAttribute as uiSetAttr} from '../i18n';
import {message as i18nMessage,setText as i18nText} from '../i18n';
import {freeNotesHeadings} from './free-notes-position';
import {detachedEl} from './elements';
import {LEGACY_WIDGET_START,LEGACY_WIDGET_END,WIDGET_START,WIDGET_END} from '../notes';
/** Hide only exact reserved marker paragraphs in reading view. Never changes Markdown. */
export function hidePlannerMarkers(container:HTMLElement){
 const markers=[LEGACY_WIDGET_START,LEGACY_WIDGET_END,WIDGET_START,WIDGET_END];
 for(const p of [container,...container.querySelectorAll<HTMLElement>('p')])if(markers.includes(p.textContent?.trim()??''))p.hidden=true;
}

/** Native editor action on a user-owned callout. Handlers live only on its DOM. */
export function bindFreeNotes(container:HTMLElement,edit:()=>void){
 const boxes=[...container.querySelectorAll<HTMLElement>('.callout[data-callout="lp-notes"],.lp-free-notes[data-callout="lp-notes"]')];
 if(container.matches('.callout[data-callout="lp-notes"],.lp-free-notes[data-callout="lp-notes"]'))boxes.unshift(container);
 for(const box of boxes){
  if(box.dataset.lpNotesBound)continue;
  const title=box.querySelector<HTMLElement>('.callout-title');if(!title)continue;
  box.dataset.lpNotesBound='true';box.classList.remove('callout','is-collapsed','is-collapsible');box.classList.add('lp-free-notes');const heading=detachedEl(box,'div');heading.className='lp-notes-heading';const text=detachedEl(box,'h2');i18nText(text,i18nMessage("notes.free"));heading.append(text);title.replaceWith(heading);
  const action=detachedEl(box,'button');action.type='button';action.className='lp-free-notes-edit';uiSetText(action,uiLiveText(()=>uiReadText(box.querySelector('.callout-content')?.textContent?.trim()?i18nT("common.edit"):i18nT("notes.write"))));uiSetAttr(action,'aria-label',uiLiveText(()=>uiReadText(i18nT("notes.editFree"))));heading.append(action);
  action.addEventListener('click',event=>{event.stopPropagation();edit();});
  box.addEventListener('click',event=>{
   const target=event.target;if(!target||!('closest' in target)||(target as Element).closest('a,button,input,textarea,select,.callout-fold'))return;
   if(box.ownerDocument.getSelection()?.toString())return;edit();
  });
 }
 const headings=[...container.querySelectorAll<HTMLElement>('h2,h3,h4')];if(container.matches('h2,h3,h4'))headings.unshift(container);
 for(const heading of headings){
  if(!freeNotesHeadings.has(heading.textContent?.trim()??'')||heading.closest('.life-planner,.lp-free-notes')||heading.dataset.lpNotesBound)continue;
  heading.dataset.lpNotesBound='true';const action=detachedEl(heading,'button');action.type='button';action.className='lp-free-notes-edit';i18nText(action,i18nMessage("common.edit"));uiSetAttr(action,'aria-label',uiLiveText(()=>uiReadText(i18nT("notes.editFree"))));action.addEventListener('click',e=>{e.stopPropagation();edit();});if(heading.parentElement){const row=detachedEl(heading,'div');row.className='lp-notes-heading';heading.before(row);row.append(heading,action);}else heading.append(action);
 }
}
