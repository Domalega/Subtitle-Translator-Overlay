(function initOutputRouter(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.OutputRouterModule = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createOutputRouter() {
  class OutputRouter {
    constructor({ mainOutput, nearSourceOutput }) {
      this.mainOutput = mainOutput;
      this.nearSourceOutput = nearSourceOutput;
      this.displayMode = 'panel';
      this.gameMode = false;
      this.overlayVisible = true;
      this.lastTranslationSource = '';
      this.lastRecognizedText = '';
      this.lastTranslation = '';
    }

    setDisplayMode(mode) {
      this.displayMode = ['panel', 'overlay', 'both'].includes(mode) ? mode : 'panel';
      if (!this.shouldUseOverlay()) {
        this.nearSourceOutput.setVisible(false);
      } else if (this.overlayVisible && this.lastTranslation) {
        this.nearSourceOutput.showTranslation(this.lastTranslation, this.lastTranslationSource);
      }
    }

    setGameMode(enabled) {
      this.gameMode = Boolean(enabled);
      if (this.gameMode) this.nearSourceOutput.setVisible(false);
      else this.setDisplayMode(this.displayMode);
    }

    shouldUseOverlay() {
      return !this.gameMode && (this.displayMode === 'overlay' || this.displayMode === 'both');
    }

    shouldUsePanel() {
      return this.gameMode || this.displayMode === 'panel' || this.displayMode === 'both';
    }

    showRecognizedText(text) {
      this.lastRecognizedText = typeof text === 'string' ? text : '';
      this.mainOutput.showRecognizedText(text);
      if (this.shouldUseOverlay()) this.nearSourceOutput.showRecognizedText(text);
    }

    showTranslationPending(sourceText) {
      this.mainOutput.showTranslationPending(sourceText);
      if (this.shouldUseOverlay()) this.nearSourceOutput.showTranslationPending(sourceText);
    }

    showTranslation(translatedText, sourceText) {
      if (typeof sourceText === 'string') this.lastRecognizedText = sourceText;
      if (typeof translatedText === 'string' && translatedText.trim()) { this.lastTranslation = translatedText; this.lastTranslationSource = sourceText || this.lastRecognizedText; this.overlayVisible = true; }
      // In English-only mode the overlay uses the source until the reading arrives.
      const englishOnly = translatedText === '' && sourceText;
      if (englishOnly) {
        this.lastTranslation = this.lastTranslationSource = sourceText;
        this.overlayVisible = true;
      }
      this.mainOutput.showTranslation(translatedText, sourceText);
      if (this.shouldUseOverlay()) this.nearSourceOutput.showTranslation(englishOnly || translatedText, sourceText || this.lastRecognizedText);
      if (typeof process !== 'undefined' && process.env?.OCR_DEBUG === '1') console.debug('[OCR] output routed', { panel: this.shouldUsePanel(), overlay: this.shouldUseOverlay(), textLength: String(translatedText || '').length });
    }

    showTranslationError(error) {
      this.mainOutput.showTranslationError(error);
      if (this.shouldUseOverlay()) this.nearSourceOutput.showTranslationError(error);
    }

    setStatus(status) { this.mainOutput.setStatus(status); }

    clear() {
      this.lastRecognizedText = '';
      this.lastTranslation = '';
      this.lastTranslationSource = '';
      this.overlayVisible = false;
      this.mainOutput.clear();
      this.nearSourceOutput.clear();
    }

    hideOverlay() { this.overlayVisible = false; this.nearSourceOutput.setVisible(false); }

    setVisible(visible) {
      this.overlayVisible = Boolean(visible);
      this.mainOutput.setVisible(visible);
      if (!visible || this.shouldUseOverlay()) this.nearSourceOutput.setVisible(visible);
    }
  }

  return { OutputRouter };
}));
