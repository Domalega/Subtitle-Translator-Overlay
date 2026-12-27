(function init(root) {
  'use strict';
  function key(text) { return text.toLowerCase().replace(/’/g,"'").trim().replace(/\s+/g,' '); }
  class LearnerVocabulary {
    constructor(cards=[]) {
      this.terms = new Map();
      this.senses = new Map();
      for (const card of cards) {
        const text = card?.english || card?.sourceText;
        if (typeof text !== 'string' || !text.trim() || (card.targetLanguage || 'ru') !== 'ru') continue;
        // Two spaced, successful reviews count as familiar. A miss resets stage.
        const state = card.progress?.stage >= 2 ? 'known' : 'learning';
        if (card.senseId) this.senses.set(card.senseId,state);
        else this.terms.set(key(text),state);
      }
    }
    annotation(word, matches, entries, level, reduce) {
      const match = matches.find(item => word.start >= item.start && word.end <= item.end);
      if (match) return match.state;
      const entry = entries.find(item => word.start >= item.start && word.end <= item.end);
      if (entry && /\s/.test(entry.text)) return 'phrase';
      if (reduce && ['C1','C2','Native'].includes(level)) return '';
      return entry || word.text.length >= (reduce && ['B1','B2'].includes(level) ? 7 : 4) ? 'new' : '';
    }
    recallHint(lesson, selection, level) {
      const known = this.match(lesson.source,lesson.words,lesson.entries).some(item =>
        item.state === 'known' && item.start === selection.start && item.end === selection.end);
      if (['C1','C2','Native'].includes(level)) return known ? 'none' : 'position';
      if (known) return ['A1','A2'].includes(level) ? 'position' : 'none';
      return 'letter';
    }
    match(source,words,entries) {
      const result = [];
      if (!this.senses.size && !this.terms.size) return result;
      for (let i=0;i<words.length;i++) {
        const start = words[i].start;
        const entry = entries.find(item=>item.start===start && this.senses.has(item.senseId));
        if (entry) {
          result.push({start,end:entry.end,text:entry.text,state:this.senses.get(entry.senseId)});
          while (words[i+1]?.start < entry.end) i++;
          continue;
        }
        // Try phrases before single words. Never match a substring inside a word.
        for (let j=Math.min(i+5,words.length-1);j>=i;j--) {
          const end=words[j].end;
          const text=source.slice(start,end);
          const state=this.terms.get(key(text));
          if (!state) continue;
          result.push({start,end,text,state});
          i=j;
          break;
        }
      }
      return result;
    }
  }
  if (typeof module === 'object' && module.exports) module.exports = {LearnerVocabulary};
  else root.LearnerVocabulary = LearnerVocabulary;
})(globalThis);
