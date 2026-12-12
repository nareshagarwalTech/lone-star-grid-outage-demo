"""Chunking for parsed equipment manuals (pure Python, so it is unit-tested off-cluster).

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Input: the ordered `document.elements` of one ai_parse_document result (schema 2.0), each a dict with
type, content, description and page. Two strategies are built so the retrieval eval can compare them:

structure_chunks  (the one the assistant uses)
  * drops layout noise: page headers, footers and page numbers (the repeated disclaimer would match
    every query otherwise)
  * follows the numbered section headers ("4.1 Fault and alarm codes"), so a chunk never spans two sections
    and carries its section id ("MRA-R27 4.1") as metadata for filtering, citation and labelled eval
  * keeps every table whole as its own chunk, converted from HTML to "a | b | c" rows, with its caption;
    fault-code lookups ("what is E-47") need the whole row, and splitting a table separates codes from actions
  * turns figures into chunks from the AI-generated description plus the caption
  * packs body text up to ~max_chars, and prefixes every chunk with a breadcrumb
    "MRA-R27 Three-Phase ... > 4.4 Battery and charger troubleshooting" so the embedding knows the context

fixed_chunks  (baseline)
  * the same text, concatenated and cut every `size` characters with `overlap`; a chunk is labelled with
    every section it touches, which is generous to the baseline in the recall@k comparison
"""
from __future__ import annotations

import html
import re

SKIP_TYPES = {"page_header", "page_footer", "page_number"}
HEADING = re.compile(r"^(\d{1,2}(?:\.\d{1,2})?)\s+([A-Z][A-Za-z0-9-]+,?(?: [^\n]{1,68})?)$")


def html_table_to_text(markup: str) -> str:
    """'<table><tr><th>Code</th><th>Meaning</th></tr>...' -> 'Code | Meaning' lines."""
    if "<t" not in (markup or ""):
        return (markup or "").strip()
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", markup, flags=re.S | re.I):
        cells = [html.unescape(re.sub(r"<[^>]+>", " ", c)) for c in
                 re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", tr, flags=re.S | re.I)]
        cells = [re.sub(r"\s+", " ", c).strip() for c in cells]
        if any(cells):
            rows.append(" | ".join(cells))
    return "\n".join(rows)


def _key(num: str) -> tuple[int, ...]:
    return tuple(int(x) for x in num.split("."))


def heading_of(el: dict, current: str = "0") -> tuple[str, str] | None:
    """(number, title) if the element is a numbered section header that moves the numbering forward.

    The forward-only rule stops a wrapped table cell such as "10 C) and vent screens" being read as a heading."""
    text = re.sub(r"\s+", " ", (el.get("content") or "")).strip()
    m = HEADING.match(text)
    if not m:
        return None
    if _key(m.group(1)) <= _key(current):
        return None
    if el.get("type") in ("section_header", "title") or len(text) <= 60:
        return m.group(1), m.group(2).strip()
    return None


def structure_chunks(elements: list[dict], manual: dict, max_chars: int = 1000) -> list[dict]:
    model, title = manual["model"], manual["title"]
    chunks: list[dict] = []
    sec_num, sec_title = "0", "Front matter"
    buf: list[str] = []
    buf_page = None
    pending_caption = ""

    def emit(kind: str, body: str, page):
        body = body.strip()
        if not body:
            return
        crumb = f"{title} > {sec_num} {sec_title}" if sec_num != "0" else f"{title} > {sec_title}"
        chunks.append({
            "chunk_id": f"{manual['manual_id']}#{len(chunks):03d}", "manual_id": manual["manual_id"],
            "model": model, "equipment_class": manual.get("equipment_class"), "section_id": f"{model} {sec_num}",
            "section_title": sec_title, "chunk_type": kind, "page": page, "text": body,
            "content": f"{crumb}\n{body}"})

    def flush():
        nonlocal buf, buf_page
        if buf:
            emit("text", "\n".join(buf), buf_page)
        buf, buf_page = [], None

    for el in elements:
        kind = el.get("type") or "text"
        if kind in SKIP_TYPES:
            continue
        head = heading_of(el, sec_num) if kind in ("section_header", "title", "text") else None
        if head:
            flush()
            sec_num, sec_title = head
            continue
        content = (el.get("content") or "").strip()
        if kind == "caption":
            if chunks and chunks[-1]["chunk_type"] == "figure" and not buf and "Figure" in content:
                chunks[-1]["text"] += f"\n{content}"
                chunks[-1]["content"] += f"\n{content}"
            else:
                pending_caption = content
            continue
        if kind == "table":
            flush()
            emit("table", f"{pending_caption}\n{html_table_to_text(content)}", el.get("page"))
            pending_caption = ""
            continue
        if kind == "figure":
            flush()
            desc = (el.get("description") or "").strip()
            emit("figure", "\n".join(x for x in (pending_caption, desc, content) if x), el.get("page"))
            pending_caption = ""
            continue
        if kind == "title":  # the manual title on the cover page
            continue
        if pending_caption:
            content, pending_caption = f"{pending_caption}\n{content}", ""
        if buf and sum(len(b) for b in buf) + len(content) > max_chars:
            flush()
        if buf_page is None:
            buf_page = el.get("page")
        buf.append(content)
    flush()
    return chunks


def fixed_chunks(elements: list[dict], manual: dict, size: int = 800, overlap: int = 150) -> list[dict]:
    """Baseline: fixed-size character windows over the same text, no structure awareness."""
    model = manual["model"]
    text, marks, sec = "", [], "0"
    for el in elements:
        if el.get("type") in SKIP_TYPES:
            continue
        head = heading_of(el, sec) if el.get("type") in ("section_header", "title", "text") else None
        if head:
            sec = head[0]
        content = el.get("content") or ""
        if el.get("type") == "table":
            content = html_table_to_text(content)
        elif el.get("type") == "figure":
            content = "\n".join(x for x in ((el.get("description") or ""), content) if x)
        marks.append((len(text), sec))
        text += content.strip() + "\n"
    chunks, start, step = [], 0, max(1, size - overlap)
    while start < len(text):
        end = min(len(text), start + size)
        secs = sorted({s for off, s in marks if start <= off < end} | {_section_at(marks, start)})
        chunks.append({"chunk_id": f"{manual['manual_id']}~{len(chunks):03d}", "manual_id": manual["manual_id"],
                       "model": model, "equipment_class": manual.get("equipment_class"),
                       "section_id": f"{model} {secs[0]}", "section_ids": [f"{model} {s}" for s in secs],
                       "chunk_type": "fixed", "text": text[start:end], "content": text[start:end]})
        if end == len(text):
            break
        start += step
    return chunks


def _section_at(marks: list[tuple[int, str]], offset: int) -> str:
    sec = "0"
    for off, s in marks:
        if off > offset:
            break
        sec = s
    return sec


def elements_from_plain_text(pages: list[str]) -> list[dict]:
    """Fallback when ai_parse_document is unavailable: pypdf page text, one element per line."""
    els = []
    for p, page_text in enumerate(pages):
        for line in page_text.splitlines():
            line = line.strip()
            if not line or line.startswith(("Mesquite Ridge Apparatus", "Fictional manual for")):
                continue
            kind = "section_header" if HEADING.match(line) and len(line) <= 60 else "text"  # order checked later
            els.append({"type": kind, "content": line, "page": p})
    return els


def recall_at_k(retrieved: list[list[str]], expected: list[str], k: int) -> float:
    """retrieved: per-rank list of section ids a chunk covers. Hit if any expected section is in the top k."""
    want = set(expected)
    return 1.0 if any(want & set(secs) for secs in retrieved[:k]) else 0.0
