'use strict';
const fs=require('node:fs');const path=require('node:path');
async function runUiSmokeTest({app,mainWindow,createToolWindow,createSelectionWindow,createCaptureWindow,createNearSourceWindow,getSelectionWindow,getCaptureWindow}) {
  const failures=[];
  const screenshotRoot=path.resolve(__dirname,'../../.agent/tmp/ui-preview');fs.mkdirSync(screenshotRoot,{recursive:true});
  const loaded=win=>new Promise((resolve,reject)=>{ if(!win.webContents.isLoading())return resolve();win.webContents.once('did-stop-loading',resolve);win.webContents.once('did-fail-load',(_e,_code,message)=>reject(Error(message))); });
  const evaluate=async(win,code)=>{let timer;try{return await Promise.race([(async()=>{await loaded(win);if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');const reply=await win.webContents.debugger.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true});if(reply.exceptionDetails)throw Error(JSON.stringify(reply.exceptionDetails));return reply.result.value})(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('UI evaluation timed out: '+code.slice(0,120))),7000)})]);}finally{clearTimeout(timer)}};
  const watch=(win,name)=>{win.webContents.on('console-message',({level,message})=>{if(level==='error')failures.push(name+': '+message)});};
  const settle=()=>new Promise(resolve=>setTimeout(resolve,100));
  const screenshot=async(win,name)=>{console.log('UI preview: '+name);await settle();win.hide();fs.writeFileSync(path.join(screenshotRoot,name+'.png'),(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG());win.showInactive();};
  const check=(ok,message)=>{if(!ok)failures.push(message);};
  try {
    check(!mainWindow.isContentProtected(), 'Main window is excluded from Windows screenshots');
    watch(mainWindow,'main');mainWindow.setPosition(-10000,-10000);mainWindow.showInactive();await loaded(mainWindow);await settle();
    check(await evaluate(mainWindow,"document.documentElement.lang==='en' && !document.getElementById('gameModeToggle') && !document.getElementById('focusToggle') && !document.getElementById('developerTools')"),'Removed modes or diagnostics remain in main UI');
    check(await evaluate(mainWindow,"!document.getElementById('captureHotkey') && document.getElementById('status').hidden && getComputedStyle(document.querySelector('.footer')).display==='none'"),'Main status or hotkey is visible outside developer mode');
    await evaluate(mainWindow,"window.overlayApi.setUiSetting('developerMode',true)"); await settle();
    check(await evaluate(mainWindow,"!document.getElementById('status').hidden && getComputedStyle(document.querySelector('.footer')).display!=='none'"),'Developer mode did not reveal status');
    await evaluate(mainWindow,"window.overlayApi.setUiSetting('developerMode',false)"); await settle();
    await screenshot(mainWindow,'main-first-run-dark');
    const fits = () => evaluate(mainWindow, `(() => {
      const workspace = document.querySelector('.workspace');
      const buttons = [...document.querySelectorAll('.toolbar button:not([hidden])')];
      return workspace.scrollHeight <= workspace.clientHeight + 1 && workspace.scrollWidth <= workspace.clientWidth + 1
        && buttons.filter(b => b.classList.contains('primary')).length === 1
        && buttons.every(b => b.getBoundingClientRect().bottom <= innerHeight && b.getBoundingClientRect().right <= innerWidth);
    })()`);
    check(await fits(), 'Initial controls overflow or have competing primary actions');
    await evaluate(mainWindow, "window.applyInterfaceLocale('ru')");
    await screenshot(mainWindow,'start-ru');
    await evaluate(mainWindow,"document.getElementById('openLesson').click()");
    await screenshot(mainWindow,'lesson-ru');
    await evaluate(mainWindow, "document.getElementById('simplify').click()");
    check(await evaluate(mainWindow, "document.getElementById('lessonVariant').dataset.level==='A1' && document.getElementById('lessonLevel').value==='A2'"), 'Simplification changed saved level');
    await evaluate(mainWindow, "document.getElementById('reviewScene').click()");
    await screenshot(mainWindow,'scene-review');
    check(await evaluate(mainWindow, "document.getElementById('reviewChoices').children.length===2 && !document.querySelector('.lessonContent').offsetHeight"), 'Mini-lesson shows answers');
    await evaluate(mainWindow, "document.querySelector('#reviewChoices button').click()");
    await screenshot(mainWindow,'scene-answer');
    await evaluate(mainWindow, "document.getElementById('reviewScene').click()");
    await evaluate(mainWindow,`(() => {
      const level=document.getElementById('lessonLevel');
      level.value='C2'; level.dispatchEvent(new Event('change'));
      document.getElementById('reviewScene').click();
    })()`);
    await settle();
    await evaluate(mainWindow, "document.querySelector('#reviewChoices button').click()");
    check(await evaluate(mainWindow,"document.getElementById('reviewFeedback').textContent.includes('determine') && !document.getElementById('lessonVariant').offsetHeight"), 'Register quiz did not hide hints and explain the choice');
    await screenshot(mainWindow,'lesson-register');
    await evaluate(mainWindow, "document.getElementById('reviewScene').click()");
    await evaluate(mainWindow,"document.getElementById('lessonLevel').value='A2';document.getElementById('lessonLevel').dispatchEvent(new Event('change'))");
    check(await evaluate(mainWindow,`document.getElementById('lessonVariant').textContent === "I don't understand what is happening." && document.querySelector('.workspace').hidden`), 'Lesson did not open with graded reading');
    mainWindow.setSize(620,260);
    await evaluate(mainWindow,"document.getElementById('markTerms').click()");
    check(await evaluate(mainWindow,"!!document.querySelector('#lessonSource [data-study=phrase]')"),'Missing expression markup');
    await evaluate(mainWindow,"document.getElementById('practice').click()");
    check(await evaluate(mainWindow,"document.getElementById('lessonTranslation').hidden && !document.querySelector('#lessonSource [data-study]')"),'Recall exposes translation or markup');
    await screenshot(mainWindow,'lesson-recall-small');
    check(await evaluate(mainWindow,"document.activeElement.id === 'recallAnswer' && ['.lessonBar','.lessonContent'].every(selector=>{const el=document.querySelector(selector);return el.scrollWidth<=el.clientWidth+1})"), 'Lesson exercise overflows the minimum window');
    await evaluate(mainWindow,"document.getElementById('lessonBack').click()");
    mainWindow.setSize(980,360);
    check(await evaluate(mainWindow, "document.querySelector('.scene').naturalWidth > 0 && document.querySelector('.results').hidden && !document.getElementById('selectOcrArea').hidden && document.getElementById('playLabel').textContent===window.I18n.t('start.translation')"),'Missing automatic start or manual fallback');
    await evaluate(mainWindow, 'hasOcrArea=true; updateControls()');
    await screenshot(mainWindow,'ready-ru');
    await evaluate(mainWindow, "isOcrRunning=true; englishTextElement.textContent='Follow the river until you reach the old bridge.'; russianTextElement.textContent='Иди вдоль реки до старого моста.'; updateControls()");
    await screenshot(mainWindow,'live-ru');
    await evaluate(mainWindow, `
      englishTextElement.textContent="It's been a while since I've had a roommate.";
      russianTextElement.textContent="Давно у меня не было соседа по комнате.";
      document.getElementById('lessonLevel').value='C2';
      document.getElementById('lessonLevel').dispatchEvent(new Event('change'));
      updateControls()`);
    check(await evaluate(mainWindow, "document.getElementById('readingLabel').textContent==='C2' && document.getElementById('readingText').textContent.includes('good long while') && document.getElementById('readingText').offsetHeight>0"), 'Missing C2 paraphrase');
    await screenshot(mainWindow,'roommate-c2');
    await evaluate(mainWindow, `
      document.getElementById('lessonLevel').value='A2';
      document.getElementById('lessonLevel').dispatchEvent(new Event('change'));
      englishTextElement.textContent='Can you help me?';
      russianTextElement.textContent='Можешь мне помочь?';
      updateControls();
      document.getElementById('openLesson').click()`);
    await screenshot(mainWindow,'can-you-study');
    if (process.env.VOICE_SMOKE) {
      for (const accent of ['US','UK']) {
        const length = await evaluate(mainWindow, "window.overlayApi.speakEnglish({text:'Can you help me?',accent:'" + accent + "'}).then(a=>a?.length)");
        check(length>10000, 'Missing voice '+accent);
      }
    }
    await evaluate(mainWindow, "document.getElementById('reviewScene').click()");
    await settle();
    check(await evaluate(mainWindow, "document.getElementById('reviewSource').textContent==='Your bag is too heavy.' && !document.getElementById('lessonNotes').offsetHeight && !document.getElementById('lessonTranslation').offsetHeight && !document.getElementById('lessonSource').offsetHeight"), 'Request exercise exposes previous text');
    await screenshot(mainWindow,'can-you-review');
    await evaluate(mainWindow, "document.getElementById('reviewScene').click(); document.getElementById('listenReview').click()");
    await settle();
    check(await evaluate(mainWindow, "!document.getElementById('reviewSound').hidden && !document.getElementById('lessonNotes').offsetHeight && !document.getElementById('reviewSource').textContent.includes('Can you')"), 'Listening exercise reveals the source');
    await screenshot(mainWindow,'listening-review');
    await evaluate(mainWindow, "document.getElementById('lessonBack').click()");
    await evaluate(mainWindow, `
      englishTextElement.textContent="We're running out of time.";
      russianTextElement.textContent="У нас заканчивается время.";
      updateControls(); document.getElementById('openLesson').click();
      document.querySelectorAll('#lessonSource button')[1].click()`);
    await screenshot(mainWindow,'context-card');
    check(await evaluate(mainWindow, "document.getElementById('lessonTerm').textContent==='run out of' && document.getElementById('listenUS').offsetHeight>0"), 'Missing phrasal verb');
    await evaluate(mainWindow,"document.getElementById('lessonBack').click()");
    await evaluate(mainWindow, `
      englishTextElement.textContent='We use this software every day.';
      russianTextElement.textContent='Мы пользуемся этой программой каждый день.';
      updateControls(); document.getElementById('openLesson').click();
      document.querySelectorAll('#lessonSource button')[3].click()`);
    await screenshot(mainWindow,'software-card');
    check(await evaluate(mainWindow, `document.getElementById('lessonTerm').textContent==='software' &&
      !document.getElementById('voiceGender') && document.getElementById('lessonNote').getBoundingClientRect().bottom
      <= document.getElementById('lessonMeaning').getBoundingClientRect().top &&
      document.getElementById('exampleTranslation').offsetHeight>0`), 'Gloss must precede its translation');
    mainWindow.setSize(620,260);
    await screenshot(mainWindow,'software-compact');
    check(await evaluate(mainWindow, "document.querySelector('.lessonContent').scrollWidth <= document.querySelector('.lessonContent').clientWidth+1"), 'Compact word card overflows');
    mainWindow.setSize(980,360);
    await evaluate(mainWindow,"document.getElementById('lessonBack').click()");
    if (process.env.READER_SMOKE) {
      await evaluate(mainWindow, `englishTextElement.textContent='Despite the torrential downpour, we decided to proceed with our journey.';
        russianTextElement.textContent='Несмотря на ливень, мы решили продолжить путь.'; updateControls()`);
      for (let i=0; i<250 && await evaluate(mainWindow,"document.getElementById('lessonLevel').getAttribute('aria-busy')==='true'"); i++) await settle();
      const rewritten=await evaluate(mainWindow,"document.getElementById('readingText').textContent");
      check(/rain/i.test(rewritten) && /decided/i.test(rewritten), 'Unexpected A2 reading: '+rewritten);
      await screenshot(mainWindow,'reader-local');
    }
    await evaluate(mainWindow, `englishTextElement.textContent="I can't figure out what's going on."; russianTextElement.textContent="Я никак не могу понять, что происходит."; updateControls()`);
    check(await evaluate(mainWindow, "['englishText','readingText','russianText'].every(id=>document.getElementById(id).offsetHeight>0)"), 'Reading requires expanding a line');
    await screenshot(mainWindow,'reader-ru');
    for (const scale of [1, 1.25, 1.5]) {
      const debuggerApi = mainWindow.webContents.debugger;
      try {
        await debuggerApi.sendCommand('Emulation.setDeviceMetricsOverride', {
          width: 620, height: 260, mobile: false, deviceScaleFactor: scale
        });
        await settle();
        const ratio = await evaluate(mainWindow, 'window.devicePixelRatio');
        console.log('Emulated reader scale:', ratio);
        check(Math.abs(ratio-scale)<0.01 && await fits() && await evaluate(mainWindow,
          "document.getElementById('russianText').getBoundingClientRect().bottom<=document.querySelector('.subtitleBox').getBoundingClientRect().bottom+1"),
          'Reader overflow or failed emulation at '+scale);
      } finally { await debuggerApi.sendCommand('Emulation.clearDeviceMetricsOverride'); }
    }
    await evaluate(mainWindow, "document.getElementById('showRussian').click()");
    check(await evaluate(mainWindow, "russianTextElement.offsetHeight===0 && document.getElementById('readingText').offsetHeight>0"), 'English-only mode hid the reading');
    await screenshot(mainWindow,'reader-en');
    await evaluate(mainWindow, "document.getElementById('showRussian').click()");
    mainWindow.setSize(620,260);
    await screenshot(mainWindow,'small-ru');
    await evaluate(mainWindow,"document.getElementById('moreMenu').open=true");
    await screenshot(mainWindow,'compact-menu');
    check(await evaluate(mainWindow,"document.querySelector('#moreMenu > div').getBoundingClientRect().bottom<=innerHeight && document.querySelector('#moreMenu #editOriginal') && !!document.querySelector('#moreMenu #captureTranslate')"),'Result tools are not accessible in the compact menu');
    await evaluate(mainWindow,"document.getElementById('moreMenu').open=false");
    check(await fits(), 'Russian controls overflow the minimum window');
    await evaluate(mainWindow, "isOcrRunning=false; document.getElementById('editOriginal').click()");
    await screenshot(mainWindow,'edit-ru');
    check(await fits(), 'Editing has competing actions or clipped controls');
    await evaluate(mainWindow, "document.getElementById('cancelEdit').click();  englishTextElement.textContent=''; russianTextElement.textContent=''; hasOcrArea=false; window.applyInterfaceLocale('en'); updateControls()");
    mainWindow.setSize(980,360);await settle();
    const settings=createToolWindow('renderer/settings/settings.html','Settings',600,760);
    const dictionary=createToolWindow('renderer/dictionary/dictionary.html','Dictionary',720,620);
    for(const [win,name] of [[settings,'settings'],[dictionary,'dictionary']]){watch(win,name);win.setPosition(-10000,-10000);win.showInactive();await loaded(win);}
    check(await evaluate(settings,`(async()=>{
      const api=window.overlayApi;
      await api.completeOcrArea({x:10,y:15,width:310,height:65});
      await api.setUiSetting('nearSourceFontSize',29);
      if (!await api.subtitleProfile('save','Game')) return false;
      await api.completeOcrArea({x:50,y:55,width:210,height:45});
      await api.setUiSetting('nearSourceFontSize',24);
      if (!await api.subtitleProfile('apply','Game')) return false;
      const saved=await api.getUiSettings();
      await api.subtitleProfile('delete','Game');
      await api.setUiSetting('nearSourceFontSize',24);
      return saved.ocrArea.x===10 && saved.nearSourceFontSize===29 && !(await api.getUiSettings()).subtitleProfiles.length;
    })()`),'Subtitle profile failed to restore area and font');
    check(await evaluate(settings,"JSON.stringify([...document.getElementById('themeSelect').options].map(x=>x.value))===JSON.stringify(['dark','light'])"),'Theme picker must have exactly dark and light');
    await evaluate(settings,"document.getElementById('displayMode').value='both';document.getElementById('displayMode').dispatchEvent(new Event('change'));uiSettingSaveQueue");
    await evaluate(settings,"document.querySelector('[data-settings-section=display]').click()");await screenshot(settings,'settings-dark');
    for(const theme of ['light','dark']){
      await evaluate(settings,`document.getElementById('themeSelect').value='${theme}';document.getElementById('themeSelect').dispatchEvent(new Event('change'));uiSettingSaveQueue`);await settle();
      for(const [win,name] of [[mainWindow,'main'],[settings,'settings'],[dictionary,'dictionary']])check(await evaluate(win,`document.documentElement.dataset.theme==='${theme}'`),name+' did not adopt '+theme);
      await screenshot(settings,'settings-'+theme);await evaluate(settings,"document.querySelector('[data-settings-section=appearance]').click()");await screenshot(settings,'appearance-'+theme);await evaluate(settings,"document.querySelector('[data-settings-section=display]').click()");
      await evaluate(mainWindow,"document.getElementById('welcome').hidden=true;document.getElementById('englishText').textContent='There is always another way to see the world.';document.getElementById('russianText').textContent='Всегда есть другой способ увидеть мир.';hasOcrArea=true;document.getElementById('areaStatus').textContent='Subtitle area selected';updateControls()");
      await screenshot(mainWindow,'main-'+theme);
      mainWindow.setSize(620,260);await settle();
      check(await evaluate(mainWindow,"document.documentElement.scrollWidth <= innerWidth && document.querySelector('.workspace').clientHeight>50 && document.getElementById('playPause').getBoundingClientRect().width>0"),'Minimum main size loses controls');
      await screenshot(mainWindow,'main-small-'+theme);mainWindow.setSize(980,360);
    }
    // Cancel a real selection window; text and controller state must survive.
    await evaluate(mainWindow,"document.getElementById('captureTranslate').click()");await settle();
    check(await evaluate(mainWindow,"capturePending && document.getElementById('playPause').disabled"),'Capture did not pause controls');
    const capture=getCaptureWindow();check(Boolean(capture),'Capture window was not created');
    if(capture)await evaluate(mainWindow,'window.overlayApi.cancelCaptureTranslate()');await settle();
    check(await evaluate(mainWindow,"!capturePending && document.getElementById('russianText').textContent==='Всегда есть другой способ увидеть мир.'"),'Cancel lost previous translation');
    // Rendering a long result must keep every line reachable.
    await evaluate(mainWindow,"document.getElementById('russianText').textContent='A long translated line. '.repeat(150);updateControls()");
    check(await evaluate(mainWindow,"getComputedStyle(document.querySelector('.subtitleBox')).overflowY==='auto' && document.querySelector('.subtitleBox').scrollHeight>document.querySelector('.subtitleBox').clientHeight"),'Long results are not scrollable');
    await evaluate(mainWindow,"Promise.all(Array.from({length:23},(_,i)=>window.overlayApi.dictionaryAdd({english:'Example word '+i,russian:'Пример перевода '+i})))");await settle();
    check(await evaluate(dictionary,"document.querySelectorAll('.dictionaryItem').length===20 && !document.getElementById('dictionaryNext').disabled"),'Dictionary paging failed');
    await screenshot(dictionary,'dictionary-dark');
    check(await evaluate(dictionary,"document.getElementById('studyButton').getBoundingClientRect().width > 0 && document.getElementById('exportButton').getAttribute('aria-label')==='Export dictionary'"),'Dictionary review or export is inaccessible');
    await evaluate(dictionary,"document.getElementById('studyButton').click()");await settle();
    check(await evaluate(dictionary,"document.getElementById('studyModal').getAttribute('role')==='dialog' && document.getElementById('studyModal').contains(document.activeElement)"),'Review dialog focus failed');
    await screenshot(dictionary,'review-dark');
    await evaluate(dictionary,"document.getElementById('closeStudyModal').click()");
    await evaluate(settings,"document.getElementById('resetDefaults').click()");await settle();
    check(await evaluate(settings,"document.getElementById('resetModal').classList.contains('show') && document.querySelector('.settingsContent').inert"),'Reset confirmation did not isolate focus');
    await evaluate(settings,"document.getElementById('cancelReset').click()");
    for(const create of [createSelectionWindow,createCaptureWindow]) create();
    check(!createNearSourceWindow().isContentProtected(), 'Near-source window is excluded from Windows screenshots');
    for(const win of [getSelectionWindow(),getCaptureWindow(),createNearSourceWindow()]){
      watch(win,'auxiliary');check(await evaluate(win,"typeof require==='undefined' && Boolean(window.overlayApi)"),'Auxiliary isolation failed');
    }
    for (const picker of [getSelectionWindow(), getCaptureWindow()]) {
      check(await evaluate(picker, `(() => {
        const box = document.getElementById('selection');
        const before = box.getBoundingClientRect();
        window.dispatchEvent(new WheelEvent('wheel', {deltaY:-100}));
        const after = box.getBoundingClientRect();
        return before.width >= 20 && before.height >= 20 && after.height === before.height + 10
          && after.bottom <= innerHeight && after.right <= innerWidth;
      })()`), 'Area preview failed to resize inside the display');
    }
    await evaluate(mainWindow,"outputRouter.clear()");
    // Real Electron windows receive locale broadcasts and render every shipped script.
    for (const locale of ['ru','zh','hi','es','en']) {
      await evaluate(settings, "document.querySelector('[data-settings-section=appearance]').click(); var picker=document.getElementById('localeSelect'); picker.value="+JSON.stringify(locale)+"; picker.dispatchEvent(new Event('change'))"); await settle();
      for (const win of [mainWindow,settings,dictionary]) check(await evaluate(win,"document.documentElement.lang==="+JSON.stringify(locale)), 'Locale broadcast failed: '+locale);
      check(await evaluate(settings,"document.documentElement.scrollWidth<=innerWidth && document.getElementById('localeSelect').value==="+JSON.stringify(locale)), 'Language picker layout failed: '+locale);
      check(await evaluate(settings,"document.getElementById('targetLanguageSelect').value==="+JSON.stringify(locale)), 'Translation language did not follow locale: '+locale);
      check(await evaluate(mainWindow,"targetLanguage==="+JSON.stringify(locale)), 'Main translation target differs: '+locale);
      mainWindow.setSize(620,260);await settle();
      check(await fits(), 'Minimum main layout failed: '+locale);
      mainWindow.setSize(980,360);
      await screenshot(settings,'settings-language-'+locale);
    }
    await evaluate(settings,"window.overlayApi.setUiSetting('locale','ru')"); await settle();
    check(await evaluate(settings,"(async()=>document.getElementById('modelAction').dataset.action === ((await window.overlayApi.readerModel('status')).state === 'ready' ? 'remove' : 'download'))()"), 'Incorrect model action');
    await evaluate(settings,"document.querySelector('[data-settings-section=translation]').click()");
    settings.webContents.send('model-progress',{state:'missing',total:1280835840,bytes:0});
    await screenshot(settings,'model-optional');
    check(await evaluate(settings,"document.getElementById('modelAction').textContent==='Скачать' && document.getElementById('subtitleTranslation').options[1].disabled"),'Missing model should offer a download');
    settings.webContents.send('model-progress',{state:'downloading',total:1280835840,bytes:640417920});
    await settle();
    check(await evaluate(settings,"document.getElementById('modelAction').textContent==='Пауза' && document.querySelector('progress').position===0.5"),'Download progress or pause missing');
    settings.webContents.send('model-progress',{state:'ready',total:1280835840,bytes:1280835840});
    await settle();
    await evaluate(settings,`document.querySelector('[data-settings-section=translation]').click();
      document.getElementById('voiceGender').value='male';
      document.getElementById('voiceGender').dispatchEvent(new Event('change'));
      document.getElementById('subtitleTranslation').value='local';
      document.getElementById('subtitleTranslation').dispatchEvent(new Event('change'))`);
    await settle();
    await screenshot(settings,'voice-settings');
    check(await evaluate(mainWindow, "localStorage.getItem('voice-gender')==='male'"),'Voice preference did not reach reader');
    check(await evaluate(settings, "document.getElementById('voiceGender').offsetHeight>0 && document.getElementById('subtitleTranslation').offsetHeight>0"), 'Missing voice or translation settings');
    await evaluate(settings,"document.querySelector('[data-settings-section=translation]').click(); document.getElementById('targetLanguageSelect').value='hi'; document.getElementById('targetLanguageSelect').dispatchEvent(new Event('change'))"); await settle();
    await screenshot(settings,'translation-language-picker');
    check(await evaluate(settings,"document.getElementById('targetLanguageSelect').getBoundingClientRect().width > 150 && document.querySelector('.settingsContent').scrollWidth <= document.querySelector('.settingsContent').clientWidth"),'Translation settings overflow or language selector is too narrow');
    settings.close();await settle();const reopened=createToolWindow('renderer/settings/settings.html','Settings',600,760);await loaded(reopened);await settle();
    check(await evaluate(reopened,"document.getElementById('voiceGender').value==='male' && document.getElementById('subtitleTranslation').value==='local'"),'Settings lost on reopen');
    check(await evaluate(reopened,"document.getElementById('targetLanguageSelect').value==='hi'"),'Independent translation target did not persist');
    check(await evaluate(reopened,"document.documentElement.lang==='ru' && document.getElementById('localeSelect').value==='ru'"),'Language did not persist after reopen');
    check(await evaluate(reopened,"document.getElementById('themeSelect').value==='dark' && document.getElementById('displayMode').value==='both'"),'Settings did not persist after reopen');
    reopened.close();
    getSelectionWindow()?.close();
    getCaptureWindow()?.close();
    await settle();
    await require('./auto-search-smoke')(mainWindow,evaluate);
  }catch(error){failures.push(error.stack||error.message);}
  if(failures.length){console.error('UI smoke test failed:\n'+failures.join('\n'));app.exit(1);}else{console.log('UI smoke test passed. Previews: '+screenshotRoot);app.exit(0);}
}
module.exports={runUiSmokeTest};
