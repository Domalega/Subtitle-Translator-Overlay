(function initTextUtils(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TextUtils = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createTextUtils() {
  function cleanScreenOcrText(text) {
    const cleaned = String(text || '')
      .replace(/[‘’]/g, "'")
      // A narrow capital I is often read as a pipe. Require a verb or
      // contraction so UI separators and stray vertical strokes stay noise.
      .replace(/(^|\s)\|(?='(?:m|ve|ll|d)\b|\s+(?:am|do|did|can|could|will|would|should|have|had|was|know|think|want|need)(?:n't)?\b)/gi, '$1I')
      .replace(/[|_{}[\]<>~`^]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    return cleaned;
  }

  function normalizeOcrText(text) {
    return String(text || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^\s*[\-–—]\s*/, '')
      .trim()
      .toLowerCase();
  }

  // The English model can read other scripts and desktop chrome as confident
  // Latin text. Look for clusters of broken words, not just a letter count.
  function hasOcrNoise(text) {
    const tokens = text.match(/[a-z0-9]+(?:['’][a-z]+)*/gi) || [];
    if (/^\s*(?:(?:HP|MP|XP|FPS|GPU|CPU|RAM|LVL|PING)\s*:?\s*\d+(?:\s*[/.-]\s*\d+)?\s*(?:%|ms|MB|GB)?\s*)+$/i.test(text)) return true;
    if (/^\s*\d{1,2}:\d\d(?:\s*(?:am|pm))?(?:\s+\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})?\s*$/i.test(text)) return true;
    let broken = 0, singles = 0, numbers = 0, words = 0, innerCapitals = 0;
    for (const token of tokens) {
      if (/^\d+$/.test(token)) { numbers++; continue; }
      if (token.length === 1) {
        if (!/^[ai]$/i.test(token)) singles++;
        continue;
      }
      words++;
      if (token.length > 4 && /[a-z][A-Z][a-z]/.test(token)) innerCapitals++;
      const mixedCase = /[a-z][A-Z]{2,}[a-z]|[A-Z]{2}[a-z]+[A-Z]|[a-z][A-Z].*[a-z][A-Z]/.test(token);
      const embeddedDigit = /[a-z]{2}\d+[a-z]{2}/i.test(token);
      const noVowel = token.length >= 5 && !/[aeiouy]/i.test(token);
      if (mixedCase || embeddedDigit || noVowel) broken++;
    }
    const clutter = (text.match(/[@©®=|<>_~]/g) || []).length;
    if (innerCapitals >= 2 && innerCapitals * 2 >= words && !/\b(the|is|it|you|to|of|and|in|my|for)\b/i.test(text)) return true;
    if (numbers >= 4 && (clutter >= 2 || singles >= 3 || broken >= 2)) return true;
    if (broken >= 2 && (broken * 3 >= words || singles >= 2)) return true;
    if (singles >= 3 && singles >= words && !/\b(?:the|is|it|you|to|of|and|in)\b/i.test(text)) return true;
    return words <= 2 && /\b([a-z]{2,4})\1\1[a-z]*\b/i.test(text) && !/\b(?:ha|he|ho){3,}\b/i.test(text);
  }

  function hasLetterDensity(text, minimum) {
    const letters = (text.match(/[a-z]/gi) || []).length;
    if (letters >= text.length * minimum) return true;
    // Keep spoken times, dates and codes when there is a sentence around
    // them. Bare counters and timestamps are still not dialogue.
    return (text.match(/\b[a-z]{2,}\b/gi) || []).length >= 3
      && /\b(?:the|is|it|you|to|of|and|in|at|on|we|are|my|for)\b/i.test(text)
      && letters >= text.replace(/\d/g, '').length * minimum;
  }

  function isLikelySubtitle(text) {
    if (!text || text.length < 2 || text.length > 180) return false;
    if (!/[a-zA-Z]/.test(text)) return false;
    if (/[&=:%]{2,}/.test(text)) return false;
    if (!hasLetterDensity(text, 0.45)) return false;
    if (hasOcrNoise(text) || /\b(?:Tosapminzam|zay2o0e|FBRo|Screen OCR|Click-through)\b/i.test(text)) return false;
    return !/^\d{1,2}:\d{2}/.test(text);
  }

  function evaluateOcrResult({ text, confidence }) {
    const value = String(text || '').trim();
    const words = value.match(/[A-Za-z]+(?:['-][A-Za-z]+)*/g) || [];
    const symbols = (value.match(/[^A-Za-z0-9\s.,!?;:'"()\-]/g) || []).length;
    const singleLetters = words.filter(word => word.length === 1 && !/^[IaA]$/.test(word)).length;
    const confidenceIsLow = Number.isFinite(confidence) && confidence < 35;
    const hasShortValidPhrase = /^(?:no|go|wait|run|help|yes)[.!?]?$/i.test(value);
    const isValid = (hasShortValidPhrase && !confidenceIsLow) || (
      isLikelySubtitle(value)
      && words.length > 0
      && singleLetters / words.length < 0.5
      && !words.every(word => word.length === 1)
      && symbols <= Math.max(2, Math.floor(value.length * 0.15))
      && hasLetterDensity(value, 0.55)
      && !confidenceIsLow
    );
    return { accepted: isValid, reason: isValid ? 'valid' : confidenceIsLow ? 'low-confidence' : 'artifact' };
  }

  function isSimilarText(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    const meaningTokens = value => value.toLowerCase().match(/\b(?:no|not|never|without|cannot|[a-z]+n['’]t)\b|\d+/g) || [];
    if (JSON.stringify(meaningTokens(a)) !== JSON.stringify(meaningTokens(b))) return false;
    const maxLen = Math.max(a.length, b.length);
    if (maxLen < 20) return false;
    const minLen = Math.min(a.length, b.length);
    if (minLen / maxLen < 0.55) return false;
    const wordsA = a.split(/\s+/);
    const wordsB = b.split(/\s+/);
    const setA = new Set(wordsA);
    const setB = new Set(wordsB);
    let intersection = 0;
    for (const word of setA) {
      if (setB.has(word)) intersection += 1;
    }
    const commonA = wordsA.filter(word => setB.has(word)).filter((word, index, all) => index === 0 || word !== all[index - 1]);
    const commonB = wordsB.filter(word => setA.has(word)).filter((word, index, all) => index === 0 || word !== all[index - 1]);
    if (commonA.join(' ') !== commonB.join(' ')) return false;
    const union = setA.size + setB.size - intersection;
    if (union === 0) return false;
    return (intersection / union) >= 0.75;
  }

  function isGrowingSubtitle(normalizedText, previousText) {
    return Boolean(previousText && (normalizedText.startsWith(previousText) || previousText.startsWith(normalizedText)));
  }

  function compareSubtitleText(normalizedText, previousText) {
    if (normalizedText === previousText) return 'same';
    if (isGrowingSubtitle(normalizedText, previousText)) return 'growing';
    if (isSimilarText(normalizedText, previousText)) return 'similar';
    return 'new';
  }

  return {
    cleanScreenOcrText,
    hasOcrNoise,
    normalizeOcrText,
    isLikelySubtitle,
    evaluateOcrResult,
    isSimilarText,
    isGrowingSubtitle,
    compareSubtitleText
  };
}));
