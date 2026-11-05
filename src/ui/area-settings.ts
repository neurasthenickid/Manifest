import {setText as uiSetText} from '../i18n';
import {t as i18nT} from '../i18n';
import {message as i18nMessage} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setAttribute as uiSetAttr} from '../i18n';

import {setIcon} from 'obsidian';
import type {LifeArea} from '../model';
import {AREA_ICONS,renameArea} from '../areas';
import {button,el,field,select} from './elements';
/** Approved compact list. Changes retain stable area IDs and never edit records. */
export function renderAreaSettings(host:HTMLElement,areas:readonly LifeArea[],update:(edit:(areas:LifeArea[])=>void)=>void,error:HTMLElement,openArea?: (id:string)=>Promise<void>,run:(fn:()=>Promise<unknown>)=>void=fn=>{void fn();}){
 const header=el('div',host,undefined,'lp-area-settings-heading'),heading=host.querySelector(':scope >h3');if(heading)header.append(heading);
 const add=button(header,uiLiveText(()=>uiReadText(i18nT("areas.add"))),()=>update(list=>{list.push({id:'area-'+crypto.randomUUID(),title:i18nT("areas.newNumbered",{p0:(list.length+1)}),color:'#8873bf',icon:'circle',enabled:true,titleHistory:[]});}));const plus=el('span',add);plus.setAttribute('aria-hidden','true');setIcon(plus,'plus');add.prepend(plus);
 el('p',host,uiLiveText(()=>uiReadText(i18nT("areas.vaultHelp"))),'lp-muted');
 if(!areas.some(a=>a.enabled))el('p',host,uiLiveText(()=>uiReadText(i18nT("areas.noneEnabledHistory"))),'lp-muted');
 const list=el('div',host,undefined,'lp-area-settings-list');
 for(const [index,area]of areas.entries()){
  const row=el('section',list,undefined,'lp-area-setting lp-area-setting-compact');row.dataset.area=area.id;row.style.setProperty('--lp-area',area.color);row.classList.toggle('is-disabled',!area.enabled);
  const identity=el('div',row,undefined,'lp-area-identity'),mark=el('span',identity,undefined,'lp-area-mark');mark.dataset.icon=area.icon;mark.setAttribute('aria-hidden','true');setIcon(mark,area.icon);el('span',identity,uiLiveText(()=>uiReadText(area.title)),'lp-area-name');
  const label=el('label',row,undefined,'lp-area-setting-toggle lp-switch-hit'),toggle=el('input',label);toggle.type='checkbox';toggle.className='lp-toggle';toggle.setAttribute('role','switch');uiSetAttr(toggle,'aria-label',uiLiveText(()=>uiReadText(i18nT("areas.enabledLabel",{p0:area.title}))));toggle.checked=area.enabled;el('span',label,uiLiveText(()=>uiReadText(area.enabled?i18nT("areas.enabled"):i18nT("areas.disabled"))));toggle.addEventListener('change',()=>update(list=>{list.find(a=>a.id===area.id)!.enabled=toggle.checked;}));
  const tools=el('div',row,undefined,'lp-area-order');for(const [delta,name,title]of [([-1,'arrow-up',i18nMessage("common.moveUp")] as const),([1,'arrow-down',i18nMessage("common.moveDown")] as const)] as const){const b=button(tools,'',()=>update(list=>{const i=list.findIndex(a=>a.id===area.id);[list[i],list[i+delta]]=[list[i+delta],list[i]];}));uiSetAttr(b,'aria-label',uiLiveText(()=>uiReadText(uiReadText(title)+': '+area.title)));b.disabled=index+delta<0||index+delta>=areas.length;const icon=el('span',b);icon.setAttribute('aria-hidden','true');setIcon(icon,name);}
  const editor=el('div',undefined,undefined,'lp-area-editor');editor.id='lp-area-editor-'+crypto.randomUUID();editor.hidden=!area.title.startsWith(i18nT("areas.new"));
  const edit=button(row,uiLiveText(()=>uiReadText(i18nMessage("common.edit"))),()=>{editor.hidden=!editor.hidden;edit.setAttribute('aria-expanded',String(!editor.hidden));if(!editor.hidden)editor.querySelector('input')?.focus({preventScroll:true});},'lp-area-edit');uiSetAttr(edit,'aria-label',uiLiveText(()=>uiReadText(i18nT("common.editNamed",{p0:area.title}))));edit.setAttribute('aria-controls',editor.id);edit.setAttribute('aria-expanded',String(!editor.hidden));row.append(editor);
  const name=field(editor,uiLiveText(()=>uiReadText(i18nT("areas.name"))),area.title),color=field(editor,uiLiveText(()=>uiReadText(i18nT("areas.color"))),area.color,'color'),icon=select(editor,uiLiveText(()=>uiReadText(i18nT("areas.icon"))),AREA_ICONS,area.icon);name.maxLength=120;
  button(editor,uiLiveText(()=>uiReadText(i18nT("areas.save"))),()=>{if(!name.value.trim()||name.value.trim().length>120){uiSetText(error,uiLiveText(()=>i18nT("areas.nameLength")));return;}update(list=>{const i=list.findIndex(a=>a.id===area.id);list[i]={...renameArea(list[i],name.value),color:color.value,icon:icon.value};});});
  if(openArea)button(editor,uiLiveText(()=>uiReadText(i18nT("areas.openNote"))),()=>run(()=>openArea(area.id)),'lp-area-open-note');
 }
}
