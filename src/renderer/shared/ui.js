(() => {
  const api = window.overlayApi;
  window.Appearance = { apply(settings) {
    if(settings.locale !== undefined) window.applyInterfaceLocale(settings.locale);
    if(settings.theme) window.Themes.apply(document,settings.theme);
    if(settings.font) document.body.style.fontFamily=({system:'"Segoe UI", Arial, sans-serif',inter:'Inter, "Segoe UI", sans-serif','segoe ui':'"Segoe UI", sans-serif',arial:'Arial, sans-serif',consolas:'Consolas, monospace','jetbrains mono':'"JetBrains Mono", Consolas, monospace','dot matrix':'Consolas, monospace'})[settings.font] || '"Segoe UI", Arial, sans-serif';
  } };
  window.uiReady = api.getUiSettings().then(settings => { window.Appearance.apply(settings); document.body.dataset.theme = window.Themes.normalizeId(settings.theme); return settings; }).catch(() => { window.Themes.apply(document, 'dark'); return {}; });
  document.addEventListener('click', event => { document.querySelectorAll('details.menu[open]').forEach(menu => { if (!menu.contains(event.target) || event.target.closest('button')) menu.open = false; }); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach(menu => { menu.open = false; menu.querySelector('summary').focus(); }); });
  let previousFocus = new WeakMap();
  window.Dialogs = {
    show(element) { previousFocus.set(element, document.activeElement); element.setAttribute('role','dialog'); element.setAttribute('aria-modal','true'); const heading=element.querySelector('h2'); if(heading) { heading.id ||= element.id+'Title'; element.setAttribute('aria-labelledby',heading.id); } for(const sibling of element.parentElement.children) if(sibling!==element && sibling.tagName!=='SCRIPT') sibling.inert=true; element.classList.add('show'); element.querySelector('button,input,select')?.focus(); },
    hide(element) { element.classList.remove('show'); for(const sibling of element.parentElement.children) sibling.inert=false; previousFocus.get(element)?.focus(); }
  };
  document.addEventListener('keydown', event => {
    const modal = document.querySelector('.modal.show'); if (!modal) return;
    if (event.key === 'Escape') { event.preventDefault(); window.Dialogs.hide(modal); }
    if (event.key !== 'Tab') return;
    const items = [...modal.querySelectorAll('button:not(:disabled),input,select,[tabindex="0"]')].filter(el=>!el.hidden && el.style.display !== 'none');
    const first=items[0], last=items[items.length-1];
    if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
  });
})();

// Shared by the dictionary and the reader. Audio never leaves this device.
window.StudyVoice = (() => {
  let context, source, recording, revision = 0;
  const accent = () => localStorage.getItem('voice-accent') === 'UK' ? 'UK' : 'US';
  function stop() {
    revision++;
    window.speechSynthesis?.cancel();
    recording?.pause();
    recording = null;
    source?.stop();
    source = null;
  }
  async function play(text, options = {}) {
    stop();
    const id = revision;
    const region = options.accent || accent();
    if (options.accent) localStorage.setItem('voice-accent',region);
    const slow = localStorage.getItem('voice-speed') === 'slow';
    const male = localStorage.getItem('voice-gender') === 'male';
    const status = options.status;
    if (status) { status.hidden = true; status.textContent = ''; }
    const word = text.trim().toLowerCase();
    if (window.AudioContext && !male && region === 'UK' && ['bank','door','key'].includes(word)) {
      try {
        recording = new Audio('../../assets/pronunciation/En-uk-' + word + '.ogg');
        recording.preservesPitch = true;
        recording.playbackRate = slow ? 0.78 : 1;
        await recording.play();
        return;
      } catch { if (id !== revision) return; }
    }
    if (window.AudioContext && window.overlayApi?.speakEnglish) {
      try {
        context ??= new AudioContext();
        await context.resume();
        if (id !== revision) return;
        const samples = await window.overlayApi.speakEnglish({text,accent:region,slow,male,sense:options.sense});
        if (id !== revision) return;
        if (samples?.length) {
          const buffer = context.createBuffer(1,samples.length,24000);
          buffer.copyToChannel(new Float32Array(samples),0);
          source = context.createBufferSource();
          source.buffer = buffer;
          source.connect(context.destination);
          source.start();
          return;
        }
      } catch { /* Use an installed voice of the same locale if available. */ }
    }
    if (id !== revision) return;
    const locale = region === 'UK' ? 'en-GB' : 'en-US';
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices?.().find(v => v.localService && v.lang.replace('_','-') === locale);
    const available = !!synth && (!!voice || !synth.getVoices);
    if (status) {
      status.hidden = false;
      status.textContent = region + (available ? ' · системный голос' : ' · произношение недоступно');
    }
    if (!available) return;
    const line = new SpeechSynthesisUtterance(text);
    if (voice) line.voice = voice;
    line.lang = locale;
    line.rate = slow ? 0.78 : options.rate || 1;
    synth.speak(line);
  }
  return {play,stop,accent};
})();
