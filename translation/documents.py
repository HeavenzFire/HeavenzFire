"""Local document text extraction and safe text output."""
from pathlib import Path

def read_document(path):
    p = Path(path); ext = p.suffix.lower()
    if ext in (".txt", ".md", ".markdown"): return p.read_text(encoding="utf-8")
    if ext == ".docx":
        try: from docx import Document
        except ImportError as exc: raise RuntimeError("Install python-docx for DOCX support") from exc
        return "\n".join(x.text for x in Document(p).paragraphs)
    if ext == ".pdf":
        try: from pypdf import PdfReader
        except ImportError as exc: raise RuntimeError("Install pypdf for PDF support") from exc
        return "\n".join(page.extract_text() or "" for page in PdfReader(str(p)).pages)
    raise ValueError(f"Unsupported document type: {ext}")

def write_document(path, text):
    p = Path(path)
    if p.suffix.lower() not in (".txt", ".md", ".markdown"): raise ValueError("Output supports TXT and Markdown only")
    p.write_text(text, encoding="utf-8")
