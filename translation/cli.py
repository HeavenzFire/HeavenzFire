import argparse
from .engine import TranslationEngine
from .glossary import Glossary
from .documents import read_document, write_document

def main(argv=None):
    p=argparse.ArgumentParser(description="Offline HeavenzFire translation")
    p.add_argument("input"); p.add_argument("--from",dest="source",required=True); p.add_argument("--to",dest="target",required=True)
    p.add_argument("--output",required=True); p.add_argument("--glossary")
    a=p.parse_args(argv)
    g=Glossary.load(a.glossary) if a.glossary else None
    result=TranslationEngine(glossary=g).translate(read_document(a.input),a.source,a.target)
    write_document(a.output,result.text)
    print(f"backend={result.backend} glossary_terms_applied={result.glossary_terms_applied} output={a.output}")

if __name__ == "__main__": main()
