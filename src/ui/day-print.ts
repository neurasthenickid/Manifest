import type {WidgetActions} from './widget';
import type {PlannerStore,Period} from '../model';
import type {PlannerSettings} from '../settings';
import {today} from '../periods';
import {displayDate,displayNumber,liveText,message,onLanguageChange,setAttribute,t} from '../i18n';
import {printDay,printCover} from '../day-print';
import {renderPrint,type Cover} from '../print-layout';
import {printPdf} from '../print-pdf';
import {el,detachedEl,button,select} from './elements';

function send(parent:HTMLElement,pages:HTMLCanvasElement[]){
 parent.querySelector('.lp-print-frame')?.remove();
 const frame=el('iframe',parent,undefined,'lp-print-frame');
 frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');
 const doc=frame.contentDocument,win=frame.contentWindow;
 if(!doc||!win||!doc.body)throw Error(t('print.error'));
 const style=detachedEl(parent,'style');
 style.textContent='@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0}canvas{display:block;width:210mm;height:296.8mm;break-after:page}canvas:last-child{break-after:auto}';
 doc.head.append(style);
 for(const page of pages){
  const copy=detachedEl(parent,'canvas');
  copy.width=page.width;copy.height=page.height;
  copy.getContext('2d')!.drawImage(page,0,0);
  doc.body.append(copy);
 }
 win.print();
}
export function printDialog(parent:HTMLElement,close:()=>void,store:PlannerStore,settings:PlannerSettings,p:Period,actions:WidgetActions){
 const now=new Date(),date=today(now);
 const box=el('div',parent,undefined,'lp-print');
 const tools=el('div',box,undefined,'lp-print-tools');
 el('h3',tools,liveText(()=>t('print.day')+' · '+displayDate(p.start)));
 const info=el('div',tools,undefined,'lp-print-info');
 const choice=select(tools,message('print.cover'),[
  {id:'am',title:message('print.am')},{id:'line',title:message('print.line')},{id:'off',title:message('print.off')}
 ],settings.decoration.enabled?'am':'off');
 const optional=el('label',tools,undefined,'lp-print-backlog');
 optional.hidden=true;
 const backlog=el('input',optional);backlog.type='checkbox';
 const caption=el('span',optional,t('print.backlog'));
 const buttons=el('div',tools,undefined,'lp-print-buttons');
 let pages:HTMLCanvasElement[]=[],generation=0;
 const go=button(buttons,message('print.go'),()=>{
  try{send(box,pages);}catch{status.textContent=t('print.help');}
 },'mod-cta');
 const save=button(buttons,message('print.save'),()=>{
  if(!actions.savePrint)return;
  save.disabled=true;
  const token=generation;
  void Promise.resolve().then(()=>actions.savePrint!(p.start,printPdf(pages))).then(path=>{
   if(token===generation)status.textContent=path;
  }).catch(()=>{if(token===generation)status.textContent=t('print.error');})
   .finally(()=>{if(token===generation)save.disabled=false;});
 });
 button(buttons,message('common.close'),close);
 const status=el('div',tools);
 status.setAttribute('role','status');
 el('small',tools,message('print.help'),'lp-muted');
 const viewer=el('div',box,undefined,'lp-print-viewer');
 const bar=el('div',viewer,undefined,'lp-print-bar');
 el('strong',bar,message('print.preview'));
 let current=0,large=false;
 const prev=button(bar,'‹',()=>show(current-1));
 setAttribute(prev,'aria-label',message('print.prevPage'));
 const pos=el('span',bar);pos.setAttribute('aria-live','polite');
 const next=button(bar,'›',()=>show(current+1));
 setAttribute(next,'aria-label',message('print.nextPage'));
 const zoom=button(bar,t('print.zoom'),()=>{
  large=!large;
  preview.classList.toggle('is-enlarged',large);
  zoom.textContent=large?t('print.fit'):t('print.zoom');
  preview.scrollTop=preview.scrollLeft=0;
 });
 const preview=el('div',viewer,undefined,'lp-print-preview');
 preview.tabIndex=0;
 setAttribute(preview,'aria-label',message('print.preview'));
 function show(index:number){
  current=Math.max(0,Math.min(index,pages.length-1));
  prev.hidden=next.hidden=pos.hidden=pages.length<2;
  prev.disabled=current===0;next.disabled=current>=pages.length-1;
  zoom.disabled=!pages.length;
  pos.textContent=pages.length?displayNumber(current+1)+' / '+displayNumber(pages.length):'';
  preview.replaceChildren();
  if(pages.length)preview.append(pages[current]);
  preview.scrollTop=preview.scrollLeft=0;
 }
 async function render(target=0){
  const token=++generation;
  go.disabled=save.disabled=true;pages=[];show(0);
  box.querySelector('.lp-print-frame')?.remove();
  status.textContent=info.textContent='';
  if(actions.issues().length){status.textContent=t('export.readErrors');return;}
  const mode=choice.value as Cover;
  let img:HTMLImageElement|undefined;
  if(mode==='am'&&actions.readPrintImage){
   const media=printCover(settings,p,now,(file,builtin)=>!!actions.resolveMedia?.(file,builtin));
   if(media){
    try{
     const bytes=await actions.readPrintImage(media.file,media.builtin);
     const url=URL.createObjectURL(new Blob([bytes]));
     try{
      const image=detachedEl(parent,'img');image.src=url;await image.decode();img=image;
     }finally{URL.revokeObjectURL(url);}
    }catch{img=undefined;}
   }
  }
  if(token!==generation||!box.isConnected)return;
  const day=printDay(store,settings,p,date,backlog.checked);
  optional.hidden=!day.backlogCount;
  caption.textContent=t('print.backlog')+' ('+displayNumber(day.backlogCount??0)+')';
  const result=renderPrint(day,()=>detachedEl(parent,'canvas'),mode,img);
  pages=result.canvases;
  const details=[t('print.pages')+' — '+displayNumber(pages.length),t('print.areas')];
  if(day.forecast)details.push(t('print.next'));
  if(!result.wide&&mode!=='off')details.push(t('print.off'));
  else if(mode==='am'&&!img)details.push(t('print.missing'));
  info.textContent=details.join(' · ');info.classList.toggle('lp-print-multiple',pages.length>1);
  show(target);
  go.disabled=false;save.disabled=!actions.savePrint;
 }
 const update=(target=0)=>{
  const pending=render(target),token=generation;
  void pending.catch(()=>{if(token===generation)status.textContent=t('print.error');});
 };
 const refresh=()=>update();
 choice.addEventListener('change',refresh);backlog.addEventListener('change',refresh);refresh();
 const unsubscribe=onLanguageChange(()=>{
  zoom.textContent=large?t('print.fit'):t('print.zoom');
  update(current);
 });
 return ()=>{generation++;unsubscribe();};
}
