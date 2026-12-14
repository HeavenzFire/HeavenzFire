"""Deterministic local glossary."""
import json
from pathlib import Path

class Glossary:
    def __init__(self, entries): self.entries = list(entries)
    @classmethod
    def load(cls, path):
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if not isinstance(data, list): raise ValueError("glossary root must be a list")
        for item in data:
            if not all(isinstance(item.get(k), str) and item[k] for k in ("source", "target", "from", "to")):
                raise ValueError("each entry requires source, target, from, and to")
        return cls(data)
    def apply(self, text, source, target):
        count = 0
        entries = sorted((e for e in self.entries if e["from"] == source and e["to"] == target), key=lambda e: len(e["source"]), reverse=True)
        for e in entries:
            old = text
            text = text.replace(e["source"], e["target"])
            if old != text: count += old.count(e["source"])
        return text, count
