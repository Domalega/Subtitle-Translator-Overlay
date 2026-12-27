const $ = id => document.getElementById(id);
const statusElement = $('status');
window.overlayApi.appVersion().then(version => {
  const label = document.createElement('small');
  label.className = 'hint';
  label.textContent = 'v' + version;
  document.querySelector('.toolTitlebar strong').after(label);
});
$('themeSelect').replaceChildren(...Object.values(window.Themes.registry).map(theme=>{ const option=document.createElement('option'); option.value=theme.id; if(theme.labelKey) option.dataset.i18n=theme.labelKey; option.textContent=theme.labelKey ? window.I18n.t(theme.labelKey) : theme.name; return option; }));
$('localeSelect').replaceChildren(...Object.entries(window.I18n.languages).map(([id,label])=>{ const option=document.createElement('option'); option.value=id; option.textContent=label; return option; }));
$('targetLanguageSelect').replaceChildren(...Object.entries(window.I18n.languages).map(([id,label])=>{ const option=document.createElement('option'); option.value=id; option.textContent=label; return option; }));
function addTranslationSelect(id, title, labels) {
  const row = document.createElement('label');
  const label = document.createElement('span');
  label.dataset.i18n = title;
  label.textContent = window.I18n.t(title);
  const control = document.createElement('select');
  control.id = id;
  for (const [value,key] of Object.entries(labels)) {
    const option = new Option(window.I18n.t(key),value);
    option.dataset.i18n = key;
    control.add(option);
  }
  row.append(label, control);
  $('targetLanguageSelect').closest('.formGrid').insertBefore(row, $('selectOcrArea').parentElement);
  return control;
}

function addProfileControls() {
  const group = document.createElement('div');
  group.className = 'fieldGroup';
  const label = document.createElement('label');
  const title = document.createElement('span');
  title.dataset.i18n = 'profiles.label';
  title.textContent = window.I18n.t(title.dataset.i18n);
  const list = document.createElement('select');
  list.id = 'profileList';
  label.append(title,list);
  const name = document.createElement('input');
  name.id = 'profileName';
  name.type = 'text';
  name.setAttribute('data-i18n-placeholder','profiles.label');
  name.setAttribute('data-i18n-aria-label','profiles.label');
  name.maxLength = 60;
  name.placeholder = title.textContent;
  name.setAttribute('aria-label',title.textContent);
  const actions = document.createElement('div');
  for (const action of ['Save','Apply','Delete']) {
    const button = document.createElement('button');
    button.id = 'profile'+action;
    button.dataset.i18n = 'profiles.'+action.toLowerCase();
    button.textContent = window.I18n.t(button.dataset.i18n);
    actions.append(button);
  }
  group.append(label,name,actions);
  $('selectOcrArea').parentElement.after(group);
}
addProfileControls();

const provider = addTranslationSelect('subtitleTranslation','subtitle.provider',{auto:'subtitle.auto',local:'subtitle.local'});
const gender = addTranslationSelect('voiceGender','speech.voice',{female:'speech.female',male:'speech.male'});
// Keep the existing shared preference so a selected voice survives upgrades.
gender.value = localStorage.getItem('voice-gender') === 'male' ? 'male' : 'female';
gender.onchange = () => localStorage.setItem('voice-gender',gender.value);

// Keep transfers in the main process so closing this window never loses progress.
const modelPanel = document.createElement('div');
modelPanel.className = 'fieldGroup';
const modelRow = document.createElement('div');
modelRow.className = 'row';
modelRow.style.flexWrap = 'wrap';
const modelName = document.createElement('strong');
modelName.textContent = 'Qwen3.5-2B';
const modelSize = document.createElement('small');
modelSize.style.marginRight = 'auto';
const modelAction = document.createElement('button');
modelAction.id = 'modelAction';
const modelProgress = document.createElement('progress');
modelProgress.style.width = '100%';
modelProgress.setAttribute('aria-label','Qwen3.5-2B');
const modelHint = document.createElement('p');
modelHint.className = 'hint';
modelHint.setAttribute('role','status');
modelRow.append(modelName,modelSize,modelAction);
modelPanel.append(modelRow,modelProgress,modelHint);
modelPanel.hidden = true;
provider.parentElement.after(modelPanel);

let modelState;
function renderModel(state) {
  if (!state?.state) return;
  modelState = state;
  const {state:phase,bytes,total,error} = state;
  const {t,locale} = window.I18n;
  const size = new Intl.NumberFormat(locale,{style:'unit',unit:'gigabyte',maximumFractionDigits:2}).format(total/1e9);
  const installed = phase==='ready';
  const downloading = phase==='downloading';
  const progress = downloading || phase==='paused';
  modelPanel.hidden = false;
  modelSize.textContent = [installed ? t('model.ready') : '',size,progress ? Math.floor(100*bytes/total)+'%' : ''].filter(Boolean).join(' · ');
  modelProgress.hidden = !progress;
  modelProgress.max = total;
  modelProgress.value = bytes;
  modelAction.hidden = phase==='conflict' || phase==='error';
  modelAction.disabled = phase==='checking';
  modelAction.dataset.action = installed ? 'remove' : downloading ? 'pause' : 'download';
  const key = {ready:'delete',downloading:'model.pause',paused:'model.resume',checking:'model.checking'}[phase];
  modelAction.textContent = t(key || 'model.download');
  modelHint.textContent = error ? t('model.'+error) : phase==='conflict' ? t('model.conflict') :
    installed || downloading || phase==='checking' ? '' : provider.value==='local' ? t('model.required') : t('model.info');
  modelHint.hidden = !modelHint.textContent;
  provider.options[0].textContent = t(installed ? 'subtitle.auto' : 'model.online');
  provider.options[1].disabled = !installed && provider.value !== 'local';
}
async function requestModel(action) {
  modelAction.disabled = true;
  try { renderModel(await window.overlayApi.readerModel(action)); }
  catch { renderModel({state:'error',total:modelState?.total || 1280835840,error:'disk'}); }
}
modelAction.onclick = () => requestModel(modelAction.dataset.action);
window.overlayApi.onModelProgress(renderModel);
requestModel('status');


const personalLabel = document.createElement('label');
personalLabel.className = 'check';
const personalToggle = document.createElement('input');
personalToggle.type = 'checkbox';
personalToggle.id = 'personalizeEnglish';
const personalText = document.createElement('span');
personalText.dataset.i18n = 'study.personal';
personalText.textContent = window.I18n.t('study.personal');
personalLabel.append(personalToggle,personalText);
$('deleteConfirmToggle').closest('label').before(personalLabel);

let savedSettings = {}, uiSettingSaveQueue = Promise.resolve();
const numericKeys = ['fontScale','contextCount','nearSourceFontSize','nearSourceVerticalOffset','nearSourceMaxWidth','nearSourceMaxLines'];
const checkboxKeys = ['personalizeEnglish','deleteConfirm','developerMode'];
const controls = { personalizeEnglish:'personalizeEnglish', subtitleTranslation:'subtitleTranslation', targetLanguage:'targetLanguageSelect', locale:'localeSelect', theme:'themeSelect', font:'fontSelect', fontScale:'fontScale', displayMode:'displayMode', nearSourcePlacement:'nearSourcePlacement', nearSourceFontSize:'nearSourceFontSize', nearSourceVerticalOffset:'nearSourceVerticalOffset', nearSourceMaxWidth:'nearSourceMaxWidth', nearSourceMaxLines:'nearSourceMaxLines', nearSourceBackgroundOpacity:'nearSourceBackgroundOpacity', deleteConfirm:'deleteConfirmToggle', developerMode:'developerModeToggle', contextCount:'contextCountSelect' };
function setStatus(message, error=false) { statusElement.textContent=message; statusElement.hidden=!message; statusElement.classList.toggle('notice',error); }
function applySettings(settings) {
  savedSettings={...settings};
  const list = $('profileList');
  const previous = list.value;
  list.replaceChildren(...(settings.subtitleProfiles || []).map(({name})=>new Option(name,name)));
  if ([...list.options].some(option=>option.value===previous)) list.value=previous;
  $('profileApply').disabled = $('profileDelete').disabled = !list.value;
  window.Appearance.apply(settings);
  window.Themes.apply(document,settings.theme); document.body.dataset.theme=window.Themes.normalizeId(settings.theme);
  for(const [key,id] of Object.entries(controls)) { if(settings[key]===undefined) continue; if(checkboxKeys.includes(key)) $(id).checked=settings[key]; else $(id).value=key==='nearSourceBackgroundOpacity' ? Math.round(settings[key]*100) : settings[key]; }
  $('gameHotkey').value=(settings.hotkey || 'CommandOrControl+Shift+T').replace('CommandOrControl','Ctrl');
  document.dispatchEvent(new CustomEvent('developer-mode-changed',{detail:{enabled:settings.developerMode===true}}));
  updatePreview();
}
function updatePreview() {
  renderModel(modelState);
  provider.parentElement.hidden = $('targetLanguageSelect').value !== 'ru';
  $('nearSourceSettings').hidden=$('displayMode').value==='panel';
  for(const key of ['fontScale','nearSourceFontSize','nearSourceVerticalOffset','nearSourceMaxWidth','nearSourceMaxLines','nearSourceBackgroundOpacity']) $(key+'Value').textContent=$(key).value+(key==='nearSourceMaxLines' ? '' : key==='fontScale'||key==='nearSourceBackgroundOpacity' ? '%' : ' px');
  const preview=$('subtitlePreview'); preview.style.fontSize=$('nearSourceFontSize').value+'px';
  const opacity=Number($('nearSourceBackgroundOpacity').value)/100;
  preview.style.background='rgba(16,20,26,'+opacity+')'; preview.style.maxWidth=$('nearSourceMaxWidth').value+'px';
  preview.style.display='-webkit-box'; preview.style.webkitBoxOrient='vertical'; preview.style.webkitLineClamp=$('nearSourceMaxLines').value;
  preview.style.marginBlock=$('nearSourceVerticalOffset').value+'px';
}
function setUiSettingQueued(key,value) {
  uiSettingSaveQueue=uiSettingSaveQueue.then(async()=>{
    try { if(!await window.overlayApi.setUiSetting(key,value)) throw new Error(window.I18n.t("setting.was.not.saved")); savedSettings[key]=value; if(key==='locale') applySettings({...savedSettings,targetLanguage:value}); }
    catch(error) { applySettings(await window.overlayApi.getUiSettings().catch(()=>savedSettings)); setStatus(window.I18n.t("could.not.save.settings")+error.message,true); return false; }
    return true;
  }); return uiSettingSaveQueue;
}
for(const [key,id] of Object.entries(controls)) {
  const input=$(id);
  input.addEventListener(input.type==='range'?'input':'change',()=>{
    updatePreview(); const value=checkboxKeys.includes(key)?input.checked:key==='nearSourceBackgroundOpacity'?Number(input.value)/100:numericKeys.includes(key)?Number(input.value):input.value;
    // Range controls preview continuously and persist once at the end of the gesture.
    if(input.type!=='range') setUiSettingQueued(key,value);
  });
  if(input.type==='range') input.addEventListener('change',()=>setUiSettingQueued(key,key==='nearSourceBackgroundOpacity'?Number(input.value)/100:Number(input.value)));
}
$('gameHotkey').addEventListener('keydown',async event=>{
  if(event.key==='Tab') return; event.preventDefault();
  if(event.key==='Escape') { $('gameHotkey').value=(savedSettings.hotkey||'CommandOrControl+Shift+T').replace('CommandOrControl','Ctrl'); $('gameHotkey').blur(); return; }
  if(['Control','Alt','Shift','Meta'].includes(event.key)) return;
  if(!event.ctrlKey&&!event.altKey) { setStatus(window.I18n.t("use.ctrl.or.alt.together.with.a.letter.number.or.function.key"),true); return; }
  const key=event.key.length===1?event.key.toUpperCase():event.key;
  const accelerator=[event.ctrlKey?'Control':null,event.altKey?'Alt':null,event.shiftKey?'Shift':null,key].filter(Boolean).join('+');
  try { if(!await window.overlayApi.setGameHotkey(accelerator)) throw new Error(window.I18n.t("this.shortcut.is.unavailable.choose.another")); savedSettings.hotkey=accelerator; $('gameHotkey').value=accelerator.replace('Control','Ctrl'); setStatus(window.I18n.t("shortcut.saved")); }
  catch(error) { $('gameHotkey').value=(savedSettings.hotkey||'CommandOrControl+Shift+T').replace('CommandOrControl','Ctrl'); setStatus(error.message,true); }
});
$('closeWindow').addEventListener('click',()=>window.overlayApi.closeCurrentWindow());
$('profileList').onchange = () => { $('profileName').value = $('profileList').value; };
for (const action of ['Save','Apply','Delete']) {
  $('profile'+action).onclick = async () => {
    const list = $('profileList');
    const name = action === 'Save' ? $('profileName').value.trim() : list.value;
    try {
      await uiSettingSaveQueue;
      if (!await window.overlayApi.subtitleProfile(action.toLowerCase(),name)) {
        return setStatus(window.I18n.t('profiles.error'),true);
      }
      applySettings(await window.overlayApi.getUiSettings());
      if (action !== 'Delete') list.value=name;
      $('profileName').value = list.value;
      setStatus(window.I18n.t('profiles.done'));
    } catch (error) { setStatus(error.message,true); }
  };
}
$('selectOcrArea').addEventListener('click',()=>window.overlayApi.selectOcrArea().catch(error=>setStatus(error.message,true)));
$('restoreSize').addEventListener('click',()=>window.overlayApi.restoreWindowSize().then(()=>setStatus(window.I18n.t("window.size.and.position.restored"))).catch(error=>setStatus(error.message,true)));
$('resetDefaults').addEventListener('click',()=>window.Dialogs.show($('resetModal')));
$('cancelReset').addEventListener('click',()=>window.Dialogs.hide($('resetModal')));
$('confirmReset').addEventListener('click',async()=>{
  $('confirmReset').disabled=true;
  try { await uiSettingSaveQueue; const settings=await window.overlayApi.resetUiSettings(); localStorage.removeItem('voice-gender'); gender.value='female'; applySettings(settings); window.Dialogs.hide($('resetModal')); setStatus(window.I18n.t("settings.restored.your.dictionary.was.kept")); }
  catch(error) { window.Dialogs.hide($('resetModal')); setStatus(window.I18n.t("could.not.reset.settings")+error.message,true); }
  finally { $('confirmReset').disabled=false; }
});
window.overlayApi.onApplyUiSetting(({key,value})=>applySettings({...savedSettings,[key]:value}));
window.overlayApi.onApplyUiSettings(applySettings);
window.uiReady.then(applySettings);

const sectionButtons=[...document.querySelectorAll('[data-settings-section]')];
sectionButtons.forEach(button=>button.addEventListener('click',()=>{
  sectionButtons.forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
  document.querySelectorAll('[data-settings-panel]').forEach(panel=>panel.hidden=panel.dataset.settingsPanel!==button.dataset.settingsSection);
  document.querySelector('.settingsContent').scrollTop=0;
}));
