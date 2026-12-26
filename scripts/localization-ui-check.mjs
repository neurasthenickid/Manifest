import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const output='test-results/localization';await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:process.env.MANIFEST_BROWSER_CHANNEL||undefined,headless:true});
const checks=[],errors=[],network=[];
const languages=['ru','en','de','fr','nl','pl','es','pt'];
const step=async(name,fn)=>{await fn();checks.push({name,status:'PASS'});console.log('PASS '+name);};
let page;
const api=(method,...args)=>page.evaluate(([m,a])=>window.localizationTest[m](...a),[method,args]);
const text=key=>page.evaluate(key=>window.localizationTest.text(window.localizationTest.language(),key),key);
const paint=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const fits=async()=>{await paint();const sizes=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,widget:document.querySelector('#widget').getBoundingClientRect().width,taskBodies:[...document.querySelectorAll('.lp-task-row .lp-task-body')].filter(n=>n.getBoundingClientRect().width).map(n=>n.getBoundingClientRect().width)}));assert.ok(sizes.document<=sizes.viewport+1,JSON.stringify(sizes));for(const width of sizes.taskBodies)assert.ok(width>=95,'Task text squeezed to '+width+'px');};
const capture=async name=>{await paint();await page.screenshot({path:`${output}/${name}.png`,fullPage:true});};
async function fresh(lang,width=390,large=false,dark=false){
 const context=await browser.newContext({viewport:{width,height:width===844?390:950},hasTouch:width<1000,isMobile:width<1000,timezoneId:'Europe/Moscow'});
 page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4175/')&&!r.url().startsWith('blob:http://127.0.0.1:4175/'))network.push(r.url());});
 await page.clock.setFixedTime(new Date('2026-11-05T09:30:00Z'));await page.goto(`http://127.0.0.1:4175/?lang=${lang}`);await page.waitForFunction(()=>window.localizationTest?.ready,null,{timeout:15000});
 if(large)await page.addStyleTag({content:'html{font-size:22px!important}body{font-size:22px!important} .life-planner{font-size:22px!important}'});
 await api('theme',dark);return context;
}
try{
 for(const lang of languages)for(const width of [390,1360]){
  const context=await fresh(lang,width,false,width===1360);
  await step(`${lang}/${width}: print preview, language change and local PDF`,async()=>{
   const before=await api('snapshot');
   const launcher=page.locator('.lp-day-print').first();
   assert.equal(await launcher.textContent(),await text('print.go'));
   await launcher.click();
   const panel=page.locator('.lp-print'),select=panel.locator('select'),canvas=panel.locator('canvas').first();
   await canvas.waitFor({state:'visible',timeout:10000});
   assert.equal(await panel.locator('.lp-print-bar strong').textContent(),await text('print.preview'));
   assert.ok((await panel.locator('h3').textContent()).includes(await text('print.day')));
   assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'Print panel overflow');
   assert.ok(await canvas.evaluate(n=>Math.abs(n.width/n.height-210/297)<.001));
   await select.selectOption('line');
   await panel.locator('.lp-print-bar button').last().click();
   await api('setLanguage',lang==='en'?'de':'en');
   assert.equal(await select.inputValue(),'line');
   assert.equal(await panel.locator('.lp-print-bar button').last().textContent(),await text('print.fit'));
   assert.equal(await select.getAttribute('aria-label'),await text('print.cover'));
   assert.equal(await panel.locator('.lp-print-preview').getAttribute('aria-label'),await text('print.preview'));
   await api('setLanguage',lang);
   assert.equal(await panel.locator('option[value=am]').textContent(),await text('print.am'));
   await panel.locator('.lp-print-bar button').last().click();
   const actions=panel.locator('.lp-print-buttons button');
   assert.equal(await actions.nth(1).textContent(),await text('print.save'));
   await actions.nth(1).click();
   await page.waitForFunction(()=>window.localizationTest.printedPdf()?.bytes>0);
   const saved=await api('printedPdf');
   assert.equal(saved.date,'2026-11-05');assert.equal(saved.signature,'%PDF-');
   await actions.last().click();
   assert.deepEqual(await api('snapshot'),before);
  });
  await step(`${lang}/${width}: five periods and all live section headings`,async()=>{
   for(const type of ['day','week','month','quarter','year']){
    await api('open',type);await fits();
    assert.equal(await page.locator('.lp-nav .lp-tab.is-active').innerText(),await text('period.'+type));
    assert.ok(await page.locator('#widget .lp-section').count()>3);
    const other=lang==='en'?'de':'en';await api('setLanguage',other);
    // Section descriptors must remain live even when their metadata was created before the change.
    if(type!=='day')assert.equal(await page.locator('[data-statistic="workout-stats"] h3').innerText(),await text('statistics.workoutsTitle'));
    await api('setLanguage',lang);
   }
  });
  await step(`${lang}/${width}: real task form keeps draft, selection, identity and saves once`,async()=>{
   await api('open','day');const before=await api('snapshot');
   await page.getByRole('button',{name:await text('tasks.add'),exact:true}).click();
   const input=page.locator('dialog[open] input[type="text"]').first();await input.fill('Семья — draft ä ñ 文字');
   await input.evaluate(n=>{n.focus();n.setSelectionRange(2,8);window.localizationDraft=n;});
   for(const next of languages)await api('setLanguage',next);
   assert.equal(await input.getAttribute('aria-label'),await text('common.name'));
   assert.deepEqual(await input.evaluate(n=>({same:n===window.localizationDraft,value:n.value,start:n.selectionStart,end:n.selectionEnd,focused:document.activeElement===n})),{same:true,value:'Семья — draft ä ñ 文字',start:2,end:8,focused:true});
   assert.deepEqual(await api('snapshot'),before);
   await api('setLanguage',lang);await page.locator('dialog[open] button[type="submit"]').click();
   await page.waitForFunction(()=>!document.querySelector('dialog[open]'));
   const created=(await api('records')).filter(r=>r.kind==='task'&&r.title==='Семья — draft ä ñ 文字');assert.equal(created.length,1);assert.equal(created[0].version,1);
  });
  await step(`${lang}/${width}: kanban status, menus and in-place language changes`,async()=>{
   await page.getByRole('button',{name:await text('tasks.kanban'),exact:true}).click();
   const board=page.locator('.lp-kanban');assert.equal(await board.count(),1);
   const tab=board.locator('[data-drop-status="doing"]');if(width<700){await tab.click();await board.locator('.lp-kanban-column.is-selected .lp-mobile-task-menu').first().click();}else{assert.equal(await board.locator('.lp-kanban-column:visible').count(),3);await board.locator('.lp-card-menu summary').first().click();}
   const before=await api('snapshot');await api('setLanguage',lang==='en'?'fr':'en');
   assert.equal(await tab.getAttribute('aria-selected'),String(width<700));assert.deepEqual(await api('snapshot'),before);
   assert.equal(await tab.locator('span').innerText(),await text('tasks.doing'));
   if(width<700){assert.equal(await page.locator('dialog[open] .lp-sheet-close').innerText(),await text('tasks.closeActions'));await page.keyboard.press('Escape');}else assert.equal(await board.locator('.lp-card-menu[open]').count(),1);
   await api('setLanguage',lang);await fits();
  });
  await step(`${lang}/${width}: statistics picker, details and saved selection`,async()=>{
   await api('open','month');const tabs=page.locator('.lp-stat-tabs').first();
   await tabs.getByRole('button',{name:await text('statistics.daily'),exact:true}).click();
   const date=page.locator('.lp-stat-day-picker input[type="date"]');await date.fill('2026-11-03');await date.dispatchEvent('change');
   const before=await api('snapshot');const details=page.locator('details.lp-task-stat-card').first();await details.evaluate(n=>n.open=true);
   await api('setLanguage',lang==='en'?'pl':'en');assert.equal(await date.inputValue(),'2026-11-03');assert.ok(await details.evaluate(n=>n.open));assert.deepEqual(await api('snapshot'),before);
   await api('setLanguage',lang);await fits();await capture(`${lang}-${width}-statistics`);await page.locator('.lp-space-results').screenshot({path:`${output}/${lang}-${width}-cards.png`});
  });
  await step(`${lang}/${width}: all settings, cloud drafts and static collection`,async()=>{
   for(const section of ['periods','calendar','cloud','areas','daily','appearance','data']){
    await api('showSettings',section);await fits();
    assert.ok(await page.locator('#settings h3').innerText());
    if(section==='cloud'){
     const server=page.locator('#settings input[type="text"]').first();if(await server.count()){await server.fill('https://example.invalid/user-draft');const before=await api('snapshot');await api('setLanguage',lang==='en'?'de':'en');assert.equal(await server.inputValue(),'https://example.invalid/user-draft');assert.deepEqual(await api('snapshot'),before);await api('setLanguage',lang);}
     await capture(`${lang}-${width}-cloud`);
    }
    if(section==='appearance')await capture(`${lang}-${width}-appearance`);
   }
   // Native language names never depend on the selected locale; real settings change persists.
   const select=page.locator('#settings select').first(),next=lang==='en'?'de':'en';assert.equal(await select.locator('option').count(),9);await select.selectOption(next);assert.equal(await api('language'),next);assert.equal(await page.locator('.lp-sidebar-nav button').first().getAttribute('aria-label'),await text('calendar.previousMonth'));await page.reload();await page.waitForFunction(()=>window.localizationTest?.ready);assert.equal(await api('language'),next);await api('setLanguage',lang);
  });
  await step(`${lang}/${width}: activity editors and real static header`,async()=>{
   await api('open','day');for(let index=0;index<4;index++){
    await page.locator('#widget .lp-section-gear').nth(index).click();assert.ok(await page.locator('dialog[open]').count());await page.keyboard.press('Escape');
   }
   const img=page.locator('.lp-note-banner img');await img.evaluate(n=>n.decode());await paint();await page.evaluate(()=>scrollTo(0,0));await capture(`${lang}-${width}-day`);await page.screenshot({path:`${output}/${lang}-${width}-top.png`});await fits();
  });
  await context.close();
 }
 for(const lang of ['de','fr','pl','pt']){
  const context=await fresh(lang,320,true);
  await step(`${lang}/320 large text: calendar, forms, statistics, settings`,async()=>{
   await fits();await capture(`${lang}-320-large-day`);await api('open','week');await fits();await api('open','month');await fits();await capture(`${lang}-320-large-statistics`);
   for(const section of ['periods','cloud','appearance','data']){await api('showSettings',section);await fits();}
   await capture(`${lang}-320-large-settings`);await page.locator('#settings').screenshot({path:`${output}/${lang}-320-large-settings-panel.png`});
  });await context.close();
 }
 for(const width of [360,412,844]){const context=await fresh('fr',width,true,true);await step(`fr/${width}: additional width and landscape with large text`,async()=>{for(const type of ['day','week','month']){await api('open',type);await fits();}await api('showSettings','cloud');await fits();});await context.close();}
 const context=await fresh('en',390);
 await step('live touch-range draft survives language changes; cancel does not save; finish saves once',async()=>{
  const range=page.locator('input[type="range"]').first();await range.scrollIntoViewIfNeeded();const before=await api('snapshot');
  const gesture=async(type,x)=>range.evaluate((n,{type,x})=>{const r=n.getBoundingClientRect();(type==='pointerdown'?n:window).dispatchEvent(new PointerEvent(type,{pointerId:71,pointerType:'touch',button:0,clientX:r.left+r.width*x,clientY:r.top+4,bubbles:true}));},{type,x});
  await range.evaluate(n=>window.localizationRange=n);await gesture('pointerdown',0.4);await gesture('pointermove',0.8);const draft=await range.inputValue();
  for(const lang of languages)await api('setLanguage',lang);
  assert.equal(await range.inputValue(),draft);assert.ok(await range.evaluate(n=>n===window.localizationRange));assert.deepEqual(await api('snapshot'),before);
  await gesture('pointercancel',0.8);assert.deepEqual(await api('snapshot'),before);await gesture('pointerdown',0.35);await gesture('pointerup',0.35);
  await page.waitForFunction(before=>JSON.stringify(window.localizationTest.snapshot())!==JSON.stringify(before),before);
  const changed=Object.entries(await api('snapshot')).filter(([k,v])=>before[k]!==v),records=changed.filter(([k])=>k.includes('/records/'));assert.equal(records.length,1);assert.equal(changed.length,2,'one current record plus its existing backup mechanism');const record=JSON.parse(records[0][1]);assert.equal(record.version,2);
 });
 await step('auto follows explicit host language, unsupported host falls back to English, persisted setting',async()=>{await api('setLanguage','auto');await api('hostLanguage','pt-BR');assert.equal(await api('language'),'pt');await api('hostLanguage','ja');assert.equal(await api('language'),'en');await page.reload();await page.waitForFunction(()=>window.localizationTest?.ready);assert.equal((await api('settings')).language,'auto');assert.equal(await api('language'),'ru');});
 await context.close();assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
 await writeFile(`${output}/browser-results.json`,JSON.stringify({status:'PASS',checks,errors,externalRequests:network,nativeObsidian:'NOT RUN',phones:'NOT RUN',realYandex:'NOT RUN'},null,2));
 console.log(`${checks.length} localization browser groups PASS`);
}catch(error){if(page&&!page.isClosed()){await capture('failure');await writeFile(`${output}/failure.txt`,String(error)+'\n'+JSON.stringify(errors));}throw error;}finally{await browser.close();}
