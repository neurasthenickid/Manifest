import {t as i18nT} from '../i18n';
import {message as i18nMessage,setAttribute as uiSetAttr} from '../i18n';
import {liveText as uiLiveText,readText as uiReadText,setText as uiSetText} from '../i18n';

import {button,el} from './elements';
import type {HeaderCollection} from '../headers/collection';
export const HEADER_CREDIT=i18nT("headers.attribution");
export function renderHeaderCollection(host:HTMLElement,collection:HeaderCollection){
 host.className='lp-header-collection';el('h4',host,uiLiveText(()=>uiReadText(i18nT("headers.collection"))));const status=el('p',host);status.setAttribute('role','status');status.setAttribute('aria-live','polite');const progress=el('progress',host);uiSetAttr(progress,'aria-label',uiLiveText(()=>uiReadText(i18nT("headers.downloadSection"))));const controls=el('div',host,undefined,'lp-header-download-actions');const download=button(controls,uiLiveText(()=>uiReadText(i18nT("headers.downloadAll"))),()=>{void collection.download();}),cancel=button(controls,uiLiveText(()=>uiReadText(i18nMessage("common.cancel"))),()=>collection.cancel()),check=button(controls,uiLiveText(()=>uiReadText(i18nT("headers.checkUpdate"))),()=>{void collection.check();});el('small',host,uiLiveText(()=>uiReadText(HEADER_CREDIT)),'lp-muted');
 const refresh=()=>{const s=collection.state,busy=s.phase==='downloading'||s.phase==='checking';uiSetText(status,uiLiveText(()=>uiReadText(s.message+` · ${s.total} изображений · ${(s.totalBytes/1_000_000).toFixed(2)} МБ`+(s.version?' · '+s.version:''))));progress.hidden=s.phase!=='downloading';progress.max=Math.max(1,s.totalBytes);progress.value=s.bytes;download.disabled=busy;download.hidden=s.phase==='installed';uiSetText(download,uiLiveText(()=>uiReadText(s.phase==='update'?i18nT("headers.update"):s.phase==='error'||s.phase==='cancelled'?i18nT("headers.retryDownload"):i18nT("headers.downloadAll"))));cancel.hidden=!busy;check.disabled=busy;check.hidden=s.phase!=='installed'&&s.phase!=='update';};refresh();return collection.subscribe(refresh);
}
