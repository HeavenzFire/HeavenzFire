"""Optional Docling extraction adapter; base imports stay dependency-light."""
from __future__ import annotations
from pathlib import Path
from typing import Any

def parse_document(path: str | Path, converter: Any | None = None) -> str:
    source=Path(path)
    if not source.is_file(): raise FileNotFoundError(source)
    if converter is None:
        try: from docling.document_converter import DocumentConverter
        except ImportError as exc: raise RuntimeError("install requirements-knowledge-docling.txt") from exc
        converter=DocumentConverter()
    result=converter.convert(str(source))
    document=getattr(result,"document",None)
    if document is None or not callable(getattr(document,"export_to_markdown",None)):
        raise RuntimeError("docling_returned_no_markdown_document")
    markdown=document.export_to_markdown()
    if not isinstance(markdown,str) or not markdown.strip(): raise RuntimeError("docling_returned_empty_document")
    return markdown
