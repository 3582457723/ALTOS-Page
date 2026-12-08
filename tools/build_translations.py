"""Build static translations locally or in Actions; never send visitor text to a service."""
import argparse
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
OUT = DOCS / "i18n"
JAPANESE = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")
ATTRS = {"aria-label", "title", "placeholder", "alt"}
SKIP = {"script", "style", "svg", "noscript"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

def clean(s):
    return s.strip()

class SourceParser(HTMLParser):
    def __init__(self, include_english=False):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.strings = set()
        self.include_english = include_english

    def add(self, s):
        s = clean(s or "")
        if s and (JAPANESE.search(s) or self.include_english and re.search(r"[A-Za-z]", s)):
            self.strings.add(s)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        blocked = bool(self.stack and self.stack[-1][1]) or tag in SKIP or attrs.get("id") in {
            "welcome-box", "altos-text", "altos-status", "altos-language-bar"
        } or "altos-footer-copyright" in attrs.get("class", "").split()
        if not blocked:
            for attr in ATTRS:
                self.add(attrs.get(attr))
            if tag == "meta" and attrs.get("name") == "description":
                self.add(attrs.get("content"))
        if tag not in VOID:
            self.stack.append((tag, blocked))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if not self.stack or not self.stack[-1][1]:
            self.add(data)

def collect():
    strings = set()
    for page in DOCS.rglob("index.html"):
        parser = SourceParser(include_english=page.parent.name == "404")
        parser.feed(page.read_text(encoding="utf-8"))
        strings |= parser.strings
    # Script-created comparison cells, FAQ counter, consultation status, and hero copy.
    # Extract quoted literals without evaluating any source JavaScript.
    for path in [DOCS / "script" / "functions.js", DOCS / "script" / "faq.js", DOCS / "script" / "main.js"]:
        source = path.read_text(encoding="utf-8")
        for raw in re.findall(r'"([^"\\\n]*(?:\\.[^"\\\n]*)*)"', source):
            try:
                val = json.loads('"' + raw + '"')
            except ValueError:
                continue
            if JAPANESE.search(val):
                strings.add(clean(val))
    return sorted(strings)

def locale_codes():
    src = (DOCS / "script" / "locales.js").read_text(encoding="utf-8")
    return list(json.loads(src[src.index("{"):src.rindex("}")+1]))

def read_map(code):
    path = OUT / (code + ".json")
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}

def save(code, data):
    OUT.mkdir(exist_ok=True)
    (OUT / (code + ".json")).write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True)+"\n", encoding="utf-8")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--locale", choices=[*locale_codes(), "all"], default="en")
    parser.add_argument("--extract-only", action="store_true")
    parser.add_argument("--model", default="google/madlad400-3b-mt")
    args = parser.parse_args()
    strings = collect()
    if args.extract_only:
        print(json.dumps(strings, ensure_ascii=False, indent=2))
        return
    import torch
    from transformers import AutoTokenizer, AutoModelForSeq2SeqLM
    torch.set_num_threads(max(1, min(4, __import__("os").cpu_count() or 1)))
    tokenizer = AutoTokenizer.from_pretrained(args.model, trust_remote_code=False)
    model = AutoModelForSeq2SeqLM.from_pretrained(args.model, trust_remote_code=False).eval()
    code_map = {"zh-Hans":"zh", "zh-Hant":"zh_Hant", "pt-BR":"pt_br"}
    codes = [c for c in locale_codes() if c != "ja"] if args.locale == "all" else [args.locale]
    for code in codes:
        if code == "ja":
            continue
        target = code_map.get(code, code)
        token = "<2" + target + ">"
        if tokenizer.convert_tokens_to_ids(token) == tokenizer.unk_token_id:
            raise ValueError("Unsupported model language token: " + token)
        translations = read_map(code)
        todo = [s for s in strings if not translations.get(s)]
        print(f"{code}: {len(todo)} new strings / {len(strings)} total", flush=True)
        for i in range(0, len(todo), 12):
            batch = todo[i:i+12]
            inputs = tokenizer([token + " " + s for s in batch], return_tensors="pt", padding=True, truncation=False)
            with torch.inference_mode():
                output = model.generate(**inputs, max_new_tokens=384, num_beams=2)
            for src, dst in zip(batch, tokenizer.batch_decode(output, skip_special_tokens=True)):
                dst = dst.strip()
                # Never silently publish empty output or lose/alter numeric values.
                numbers = lambda t: Counter(re.findall(r"\d+(?:[.,]\d+)*", t))
                if dst and numbers(src) == numbers(dst):
                    translations[src] = dst
            save(code, translations)
        missing = [s for s in strings if s not in translations]
        print(f"{code}: {len(missing)} strings need review (Japanese fallback)", flush=True)

if __name__ == "__main__":
    main()
