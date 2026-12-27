'use strict';
const { localLine, consistent } = require('./context-translation');
class TranslationError extends Error {
  constructor(message, code, cause) { super(message, { cause }); this.name = 'TranslationError'; this.code = code; }
}
class TranslationService {
  constructor(options = {}) {
    this.fetch = options.fetch || fetch;
    this.timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 8000;
    this.cacheMax = Number.isInteger(options.cacheMax) && options.cacheMax >= 0 ? options.cacheMax : 500;
    this.deepLKey = options.deepLKey;
    this.reader = options.reader;
    this.modelWaitMs = options.modelWaitMs ?? 1100;
    this.cache = new Map();
    this.controllers = new Map();
    this.requestCounter = 0;
    this.latestRequestByScope = new Map();
    this.lastSuccessfulTranslation = '';
  }
  cacheKey(text, sourceLanguage, targetLanguage) { return `${sourceLanguage}:${targetLanguage}:${text}`; }
  setCache(key, value) {
    this.cache.delete(key); this.cache.set(key, value);
    while (this.cache.size > this.cacheMax) this.cache.delete(this.cache.keys().next().value);
  }
  abortScope(scope) {
    this.controllers.get(scope)?.abort();
    this.controllers.delete(scope);
    this.latestRequestByScope.delete(scope);
  }
  async translate(text, sourceLanguage = 'en', targetLanguage = 'ru', options = {}) {
    const sourceText = String(text || '');
    const scope = options.scope || null;
    const requestId = ++this.requestCounter;
    if (scope) this.abortScope(scope);
    if (options.controller?.signal.aborted) throw new TranslationError('Translation request was cancelled', 'ABORTED');
    if (!sourceText.trim()) return '';
    const scene = sourceLanguage === 'en' && targetLanguage === 'ru' &&
      (Array.isArray(options.context) || options.mode === 'local');
    const history = scene && Array.isArray(options.context) ? options.context.slice(-10) : [];
    const mode = scene ? options.mode || 'auto' : 'network';
    const key = scene ? JSON.stringify([mode,this.deepLKey ? 'deepl' : 'default',history,sourceText]) :
      this.cacheKey(sourceText, sourceLanguage, targetLanguage);
    if (this.cache.has(key)) {
      this.lastSuccessfulTranslation = this.cache.get(key);
      return this.lastSuccessfulTranslation;
    }
    const controller = new AbortController();
    if (scope) { this.controllers.set(scope, controller); this.latestRequestByScope.set(scope, requestId); }
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    const signal = options.controller?.signal;
    signal?.addEventListener('abort', onExternalAbort, { once: true });
    let onAbort;
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(new TranslationError(timedOut ? 'Translation request timed out' : 'Translation request was cancelled', timedOut ? 'TIMEOUT' : 'ABORTED'));
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, mode === 'local' ? 35000 : this.timeoutMs);
    let cacheable = true;
    try {
      const network = async (networkSignal = controller.signal) => {
        if (scene) {
          if (this.deepLKey) {
            const host = this.deepLKey.endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
            try {
              const reply = await this.fetch('https://' + host + '/v2/translate', {
                method:'POST', redirect:'error', signal:AbortSignal.any([networkSignal,AbortSignal.timeout(2400)]),
                headers:{'Content-Type':'application/json',Authorization:'DeepL-Auth-Key ' + this.deepLKey},
                body:JSON.stringify({text:[sourceText],source_lang:'EN',target_lang:'RU',context:history.slice(-2).join('\n').slice(-1500)})
              });
              const value = reply.ok && (await reply.json()).translations?.[0]?.text;
              if (value && consistent(sourceText,value)) return value;
            } catch { networkSignal.throwIfAborted(); }
          }
        }
        const query = new URLSearchParams({ client: 'gtx', sl: sourceLanguage, tl: targetLanguage, dt: 't', q: sourceText });
        const response = await this.fetch(`https://translate.googleapis.com/translate_a/single?${query}`, { signal: networkSignal });
        if (!response.ok) throw new TranslationError(`Translate request failed: ${response.status}`, 'HTTP_ERROR');
        let data;
        try { data = await response.json(); }
        catch (error) { throw new TranslationError('Translate response JSON is invalid', 'INVALID_JSON', error); }
        if (!Array.isArray(data?.[0]) || !data[0].length || data[0].some(part => !Array.isArray(part) || typeof part[0] !== 'string')) {
          throw new TranslationError('Translate response contains no translation', 'INVALID_RESPONSE');
        }
        const translated = data[0].map(part => part[0]).join('');
        if (!translated.trim()) throw new TranslationError('Translate response is empty', 'INVALID_RESPONSE');
        return translated;
      };
      const work = async () => {
        if (!scene) return network();
        const fixed = localLine(sourceText,history);
        if (fixed) return fixed;
        const inference = new AbortController();
        const modelSignal = AbortSignal.any([controller.signal,inference.signal]);
        const requestModel = async () => {
          if (!this.reader?.available()) return '';
          try { return await this.reader.translate(sourceText,history,modelSignal); }
          catch { return ''; }
        };
        if (mode === 'local') {
          const local = await requestModel();
          if (!local) throw new TranslationError('Локальный перевод недоступен для этой реплики', 'LOCAL_UNAVAILABLE');
          return local;
        }
        // While the model loads, keep the current subtitle responsive.
        // No previous lines go to the default network provider.
        if (!this.reader?.available()) return network();
        const candidate = requestModel();
        const provider = new AbortController();
        // A stalled provider must not consume the whole subtitle timeout
        // when there is already a usable offline result.
        const slow = setTimeout(async () => {
          if (await candidate) provider.abort();
        }, Math.min(2800, this.timeoutMs * 0.6));
        let limit;
        try {
          let draft;
          try { draft = await network(AbortSignal.any([controller.signal,provider.signal])); }
          catch (error) {
            controller.signal.throwIfAborted();
            const offline = await candidate;
            if (offline) return offline;
            throw error;
          }
          const choose = async () => {
            const local = await candidate;
            modelSignal.throwIfAborted();
            if (!local || local === draft) return draft;
            if (!consistent(sourceText,draft)) return local;
            return await this.reader.preferLocal(sourceText,history,draft,local,modelSignal) ? local : draft;
          };
          const deadline = new Promise(resolve => {
            limit = setTimeout(()=>{ cacheable = false; resolve(draft); },this.modelWaitMs);
          });
          return await Promise.race([choose().catch(()=>draft),deadline,aborted]);
        } finally {
          clearTimeout(slow);
          clearTimeout(limit);
          inference.abort();
        }
      };
      const translated = await Promise.race([work(), aborted]);
      if (controller.signal.aborted) throw new TranslationError('Translation request was cancelled', 'ABORTED');
      if (scope && this.latestRequestByScope.get(scope) !== requestId) throw new TranslationError('Translation request is stale', 'STALE');
      if (cacheable && (!scene || consistent(sourceText,translated))) this.setCache(key, translated);
      this.lastSuccessfulTranslation = translated;
      return translated;
    } catch (error) {
      if (error instanceof TranslationError) throw error;
      throw new TranslationError(error?.message || 'Translation failed', controller.signal.aborted ? 'ABORTED' : 'NETWORK_ERROR', error);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onExternalAbort);
      controller.signal.removeEventListener('abort', onAbort);
      if (scope && this.controllers.get(scope) === controller) { this.controllers.delete(scope); this.latestRequestByScope.delete(scope); }
    }
  }
}
module.exports = { TranslationService, TranslationError };
