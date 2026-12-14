"""Offline translation orchestration; no network fallback."""
from dataclasses import dataclass

class ArgosBackend:
    name = "argos-translate"
    def translate(self, text, source, target):
        try:
            import argostranslate.translate as argos
        except ImportError as exc:
            raise RuntimeError("Argos Translate is not installed; provision packages and models offline.") from exc
        langs = argos.get_installed_languages()
        src = next((x for x in langs if x.code == source), None)
        dst = next((x for x in langs if x.code == target), None)
        if src is None or dst is None:
            raise RuntimeError(f"No locally installed language: {source}->{target}")
        pair = src.get_translation(dst)
        if pair is None:
            raise RuntimeError(f"No locally installed model pair: {source}->{target}")
        return pair.translate(text)

@dataclass(frozen=True)
class TranslationResult:
    text: str
    source: str
    target: str
    backend: str
    glossary_terms_applied: int = 0

class TranslationEngine:
    def __init__(self, backend=None, glossary=None):
        self.backend = backend or ArgosBackend()
        self.glossary = glossary
    def translate(self, text, source, target):
        if not isinstance(text, str) or not text.strip():
            raise ValueError("text must be non-empty")
        if not source or not target or source == target:
            raise ValueError("source and target must be distinct language codes")
        translated = self.backend.translate(text, source, target)
        count = 0
        if self.glossary is not None:
            translated, count = self.glossary.apply(translated, source, target)
        return TranslationResult(translated, source, target, self.backend.name, count)
