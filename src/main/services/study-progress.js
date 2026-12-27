'use strict';
const { JsonFileStore } = require('./json-file-store');
const steps = [1, 3, 7, 14];

function studyKey(item) {
  const text = item.english || item.sourceText;
  if (typeof text !== 'string' || !text.trim() || text.length > 500) throw Error('Invalid study term');
  const sense = item.senseId;
  if (sense != null && (typeof sense !== 'string' || !/^[a-z .-]{1,60}$/.test(sense))) throw Error('Invalid sense');
  if (sense) return JSON.stringify([item.targetLanguage || 'ru',sense]);
  return (item.targetLanguage || 'ru') + ':' + text.toLowerCase().replace(/’/g, "'").trim().replace(/\s+/g, ' ');
}

class StudyProgress {
  constructor(filePath) {
    this.store = new JsonFileStore({ filePath, defaults: {}, normalize(value) {
      if (!value || Array.isArray(value) || typeof value !== 'object') throw Error('Invalid study history');
      return value;
    } });
  }

  async list(entries, includeExercises = false) {
    await this.store.tail;
    const history = this.store.read();
    const cards = [];
    for (const entry of entries) {
      const term = entry.english || entry.sourceText;
      if (!term?.trim() || term.length > 500) { cards.push(entry); continue; }
      const key = studyKey(entry);
      cards.push(history[key] ? { ...entry, progress: history[key] } : entry);
    }
    if (includeExercises) {
      const known = new Set(cards.map(entry => entry.progress));
      for (const progress of Object.values(history)) {
        if (!known.has(progress) && progress.example) cards.push({ ...progress, progress });
      }
    }
    return cards;
  }

  async grade(entry, correct, now = Date.now()) {
    if (typeof correct !== 'boolean') throw Error('Missing answer');
    const key = studyKey(entry);
    const history = await this.store.update(all => {
      const previous = all[key];
      const stage = !correct ? 0 : previous?.due > now ? previous.stage : Math.min(steps.length, (previous?.stage || 0) + 1);
      const due = new Date(now);
      if (stage && previous?.due > now) due.setTime(previous.due);
      else if (stage) due.setDate(due.getDate() + steps[stage - 1]);
      return { ...all, [key]: {
        ...(entry.senseId ? {senseId:entry.senseId} : {}),
        english: entry.english || entry.sourceText, targetLanguage: entry.targetLanguage || 'ru',
        example: String(entry.example || previous?.example || '').slice(0, 1500),
        russian: String(entry.russian || previous?.russian || '').slice(0, 500),
        stage, due: due.getTime(), attempts: (previous?.attempts || 0) + 1,
        errors: (previous?.errors || 0) + Number(!correct)
      } };
    });
    return history[key];
  }

  remove(entry) {
    return this.store.update(all => { delete all[studyKey(entry)]; return all; });
  }
}
module.exports = { StudyProgress };
