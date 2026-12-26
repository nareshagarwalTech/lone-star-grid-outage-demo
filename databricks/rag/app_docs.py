"""The "Ask Lone Star Grid" knowledge base: which repo files it indexes and how each kind is chunked.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Pure Python (standard library only), so the same code runs in three places:
  * databricks/notebooks/25_app_docs_index.py  - files copied to the UC Volume lonestar_docs.app_docs, chunked here,
                                                 landed in lonestar_docs.app_doc_chunks under a Delta Sync index
  * databricks/rag/build_app_corpus.py         - writes the API's offline snapshot (api/domain/assistant_corpus.json)
  * api/domain/assistant.py                     - local hybrid-RAG fallback when the Databricks endpoint is off

Each file kind gets a chunker that follows its own structure, so a chunk never straddles two topics and carries a
`section` that the assistant cites as [path § section]:
  markdown  -> heading path ("BUILD_SPEC.md § 7. Scoring, Storm Mode & Patrol Feedback (P0)")
  notebook  -> Databricks notebook cells, grouped under the nearest %md heading
  python    -> module docstring, then one chunk per top-level def / class (constants grouped)
  yaml      -> top-level keys and resources (jobs.medallion, apps.storm_desk, ...)
  sql       -> statements
  ts        -> entries of the explanatory content files (Q&A items, concepts, glossary terms, page notes)
Every chunk's `content` (what gets embedded) starts with a breadcrumb "path | section" so the embedding knows
where it sits.
"""
from __future__ import annotations

import fnmatch
import pathlib
import re

from private import public_text

TITLE = "Lone Star Grid"
MAX_CHARS = 1800
MIN_CHARS = 160
MIN_PROSE = 20  # a shorter entry of a content file is a label, not a passage

# Some files must never be added, and parts of others are left out: read private.py first.
# Order matters only for display. Never add .env files, keys or anything under data/ (generated, may be large).
SOURCES: list[tuple[str, str]] = [
    # pattern, kind
    ("BUILD_SPEC.md", "markdown"),
    ("CLAUDE.md", "markdown"),
    ("README.md", "markdown"),
    ("databricks/README.md", "markdown"),
    ("databricks/docs/*.md", "markdown"),
    ("databricks.yml", "yaml"),
    ("render.yaml", "yaml"),
    ("databricks/notebooks/*.py", "notebook"),
    ("databricks/sql/*.sql", "sql"),
    ("databricks/agent/*.py", "python"),
    ("databricks/rag/*.py", "python"),
    ("databricks/apps/storm_desk/app.py", "python"),
    ("databricks/genie/create_space.py", "python"),
    ("databricks/migration/migration_lib.py", "python"),
    ("databricks/scripts/teardown_ai.sh", "text"),
    ("api/domain/*.py", "python"),
    ("api/routers/*.py", "python"),
    ("web/lib/aiArchitecture.ts", "ts"),
    ("web/lib/underHood.ts", "ts"),
    ("web/lib/howItWorks.ts", "ts"),
    ("web/lib/api.ts", "ts"),
    ("web/lib/databricksConcepts.ts", "ts"),
    ("web/lib/glossary.ts", "ts"),
    ("web/lib/agentNarration.ts", "ts"),
]
# Eval sets are excluded so the retrieval eval cannot match its own questions, and failures.py because it holds
# deliberately wrong facts that Ask could repeat as true.
NEVER = ("DEMO_*", "*/private.py", "*domain/failures.py", "*eval_questions.py", "*.env", "*.env.*", "*secret*", "*credential*", "*/data/*", "*__init__.py", "*__pycache__*", "*assistant_corpus.json")


def kind_of(path: str) -> str | None:
    if any(fnmatch.fnmatch(path, p) for p in NEVER):
        return None
    for pat, kind in SOURCES:
        if fnmatch.fnmatch(path, pat) and path.count("/") == pat.count("/"):
            return kind
    return None


def list_sources(root: str | pathlib.Path) -> list[tuple[str, str]]:
    """(relative path, kind) for every file under root that the knowledge base indexes."""
    root = pathlib.Path(root)
    out, seen = [], set()
    for pat, _ in SOURCES:
        for p in sorted(root.glob(pat)):
            rel = p.relative_to(root).as_posix()
            k = kind_of(rel)
            if p.is_file() and k and rel not in seen:
                seen.add(rel)
                out.append((rel, k))
    return out


# ------------------------------------------------------------------ packing


def _split_long(text: str, max_chars: int) -> list[str]:
    """Cut an oversized unit at line boundaries (never mid-line unless one line is itself too long)."""
    parts, cur = [], ""
    for line in text.splitlines(keepends=True):
        while len(line) > max_chars:
            if cur:
                parts.append(cur)
                cur = ""
            parts.append(line[:max_chars])
            line = line[max_chars:]
        if len(cur) + len(line) > max_chars and cur:
            parts.append(cur)
            cur = ""
        cur += line
    if cur.strip():
        parts.append(cur)
    return parts


def pack(units: list[tuple[str, str]], max_chars: int = MAX_CHARS, min_chars: int = MIN_CHARS) -> list[tuple[str, str]]:
    """Merge consecutive units of the same section up to max_chars; split units that are too long."""
    out: list[tuple[str, str]] = []
    for section, text in units:
        text = text.strip("\n")
        if not text.strip():
            continue
        for piece in _split_long(text, max_chars):
            if out and out[-1][0] == section and len(out[-1][1]) + len(piece) + 2 <= max_chars:
                out[-1] = (section, out[-1][1] + "\n\n" + piece)
            elif out and len(out[-1][1]) < min_chars and len(out[-1][1]) + len(piece) + 1 <= max_chars:
                out[-1] = (section, out[-1][1] + "\n" + piece)  # a bare heading or parent key joins what follows
            else:
                out.append((section, piece))
    return out


def _clean_section(s: str) -> str:
    s = re.sub(r"[`*\[\]]", "", s).strip()
    return re.sub(r"\s+", " ", s)[:120] or "overview"


# ------------------------------------------------------------------ chunkers per kind

MD_HEADING = re.compile(r"^(#{1,4})\s+(.+?)\s*#*\s*$")


def markdown_units(text: str) -> list[tuple[str, str]]:
    """One unit per paragraph, labelled with the heading path. Code fences stay with their paragraph."""
    units, stack, buf, fence = [], [], [], False

    def flush():
        if buf:
            section = " > ".join(t for _, t in stack[-2:]) if stack else "overview"
            units.append((_clean_section(section), "\n".join(buf)))
            buf.clear()

    for line in text.splitlines():
        if line.strip().startswith("```"):
            fence = not fence
        m = None if fence else MD_HEADING.match(line)
        if m:
            flush()
            level = len(m.group(1))
            stack = [(lv, t) for lv, t in stack if lv < level] + [(level, m.group(2))]
            buf.append(line)
            continue
        if not line.strip() and not fence:
            flush()
            continue
        buf.append(line)
    flush()
    # A heading on its own becomes part of the next paragraph of the same section.
    merged: list[tuple[str, str]] = []
    for sec, t in units:
        if merged and merged[-1][0] == sec and MD_HEADING.match(merged[-1][1].strip()) and "\n" not in merged[-1][1]:
            merged[-1] = (sec, merged[-1][1] + "\n" + t)
        else:
            merged.append((sec, t))
    return merged


CELL = re.compile(r"^# COMMAND -{5,}\s*$", re.M)


def notebook_units(text: str) -> list[tuple[str, str]]:
    """Databricks source-format notebook: %md cells become prose and name the section for the code below."""
    units, section = [], "overview"
    for cell in CELL.split(text.replace("# Databricks notebook source", "", 1)):
        cell = cell.strip("\n")
        if not cell.strip():
            continue
        lines = cell.splitlines()
        if lines[0].startswith("# MAGIC"):
            body = "\n".join(re.sub(r"^# MAGIC ?", "", ln) for ln in lines)
            body = re.sub(r"^%(md|sql|pip|sh|restart_python)\s?", "", body.strip())
            if body.startswith(("-q ", "install ")) or "restart_python" in cell:
                continue  # %pip installs carry no meaning for questions
            h = re.search(r"^#{1,4}\s+(.+)$", body, re.M)
            if h:
                section = _clean_section(h.group(1))
            elif len(body) < 80:
                section = _clean_section(body)
            units.append((section, body))
        else:
            units.append((section, cell))
    return units


TOP_LEVEL = re.compile(r"^(?:@|def |async def |class )")


def python_units(text: str) -> list[tuple[str, str]]:
    """Module docstring, then top-level definitions (decorators kept with their def), constants grouped."""
    units = []
    m = re.match(r'\s*(?:from __future__[^\n]*\n)?\s*("""|\'\'\')(.*?)\1', text, re.S)
    rest = text
    if m:
        units.append(("module docstring", m.group(2).strip()))
        rest = text[m.end():]
    blocks: list[list[str]] = [[]]
    for line in rest.splitlines():
        starts = TOP_LEVEL.match(line) and not (blocks[-1] and blocks[-1][-1].startswith("@"))
        if starts:
            blocks.append([])
        blocks[-1].append(line)
    for b in blocks:
        body = "\n".join(b).strip("\n")
        if not body.strip():
            continue
        first = next((ln for ln in b if ln.startswith(("def ", "async def ", "class "))), "")
        name = re.match(r"(?:async )?(def|class) (\w+)", first)
        section = f"{name.group(1)} {name.group(2)}" if name else "module constants and imports"
        if section == "module constants and imports":
            body = "\n".join(ln for ln in b if not re.match(r"^(import |from \S+ import )", ln)).strip("\n")
        units.append((section, body))
    return units


YAML_KEY = re.compile(r"^( {0,4})([A-Za-z_][\w-]*):\s*(?:#.*)?$")


def yaml_units(text: str) -> list[tuple[str, str]]:
    """Split at keys indented 0-4 spaces; the section is the key path, e.g. resources.jobs.medallion."""
    units, stack, buf, section, pending_comments = [], [], [], "header comments", []
    for line in text.splitlines():
        m = YAML_KEY.match(line)
        if m:
            if buf:
                units.append((section, "\n".join(buf)))
            indent = len(m.group(1))
            stack = [(i, k) for i, k in stack if i < indent] + [(indent, m.group(2))]
            section = ".".join(k for _, k in stack)
            buf = pending_comments + [line]
            pending_comments = []
        elif line.strip().startswith("#") and not line.startswith("      "):
            pending_comments.append(line)
        else:
            buf += pending_comments + [line]
            pending_comments = []
    buf += pending_comments
    if buf:
        units.append((section, "\n".join(buf)))
    return units


def sql_units(text: str) -> list[tuple[str, str]]:
    units = []
    for stmt in re.split(r";\s*\n", text):
        head = re.search(r"(CREATE[^\n(]*|SELECT[^\n]*|INSERT[^\n]*|ALTER[^\n]*)", stmt, re.I)
        units.append((_clean_section(head.group(1)[:80]) if head else "statements", stmt))
    return units


TS_ENTRY = re.compile(r"^\s{0,8}(?:\{ ?(?:id|q|href|title|term|key|name|step|label):|\"[^\"]{2,60}\": \{|// -{3,}|export (?:const|function|type|interface) )")
TS_KEY = re.compile(r"^\s{0,8}\"([^\"]{2,60})\": \{")
TS_LABEL = re.compile(r"\b(?:q|name|title|term|label):\s*[\"'`]([^\"'`]{3,100})[\"'`]")


def ts_units(text: str) -> list[tuple[str, str]]:
    """Explanatory content files: one unit per entry, labelled by the entry's question / name / title."""
    units, buf, section = [], [], "overview"
    for line in text.splitlines():
        if TS_ENTRY.match(line) and buf:
            units.append((section, "\n".join(buf)))
            buf = []
        if not buf:
            exp = re.match(r"\s*export (?:const|function|type|interface) (\w+)", line)
            lab = TS_LABEL.search(line)
            dash = re.match(r"\s*// -{3,}\s*(.+?)\s*-*\s*$", line)
            key = TS_KEY.match(line)
            if key:
                section = _clean_section(key.group(1))
            elif lab:
                section = _clean_section(lab.group(1))
            elif exp:
                section = exp.group(1)
            elif dash:
                section = _clean_section(dash.group(1))
        buf.append(line)
    if buf:
        units.append((section, "\n".join(buf)))
    return units


# Settings of the drawing and the page, and sample questions that would match themselves in a search.
TS_NOISE = re.compile(r'\b(?:id|find|live|x|y|w|h|size|kind|lane|tone|where|at|from|href|hrefLabel|opens|example|notebook|bend|optional|small)'
                      r'\??: ?(?:"(?:[^"\\]|\\.)*"|-?[\d.]+|true|false),? ?')
TS_STRING = re.compile(r'"((?:[^"\\]|\\.)*)"')


def ts_prose(body: str) -> str:
    """An entry of a content file as readable text: only its wording, one sentence after another."""
    lines = []
    for line in body.splitlines():
        words = [w.replace('\\"', '"').strip() for w in TS_STRING.findall(TS_NOISE.sub("", line))]
        words = [w for w in words if w]
        if words:
            lines.append(" ".join(w if w[-1] in ".!?:" else w + "." for w in words))
    return "\n".join(lines)


def says_more(section: str, prose: str) -> bool:
    """False for an entry with no wording beyond its own name, such as a title over a group. It answers no question."""
    return len(prose) >= MIN_PROSE and prose.rstrip(".") != section


def text_units(text: str) -> list[tuple[str, str]]:
    return [("script", text)]


UNITS = {"markdown": markdown_units, "notebook": notebook_units, "python": python_units, "yaml": yaml_units,
         "sql": sql_units, "ts": ts_units, "text": text_units}


def chunk_file(path: str, text: str, kind: str | None = None, max_chars: int = MAX_CHARS) -> list[dict]:
    """Chunks for one file: chunk_id, source_path, source_kind, section, seq, text, content, chars."""
    kind = kind or kind_of(path) or "text"
    out = []
    units, min_chars = UNITS[kind](public_text(text, kind)), MIN_CHARS
    if kind == "ts" and path != "web/lib/api.ts":  # api.ts is code; the other content files are wording in code form
        units = [(section, prose) for section, body in units if says_more(section, prose := ts_prose(body))]
        min_chars = 0  # each entry has its own name, so a short one must not swallow the next
    for seq, (section, body) in enumerate(pack(units, max_chars, min_chars)):
        section = section.replace("§", "-")
        out.append({
            "chunk_id": f"{path}#{seq:03d}", "source_path": path, "source_kind": kind, "section": section,
            "seq": seq, "text": body, "chars": len(body),
            "content": f"{TITLE} | {path} | {section}\n{body}",
        })
    return out


def build_corpus(root: str | pathlib.Path, max_chars: int = MAX_CHARS) -> list[dict]:
    root = pathlib.Path(root)
    chunks = []
    for rel, kind in list_sources(root):
        chunks += chunk_file(rel, (root / rel).read_text(encoding="utf-8", errors="replace"), kind, max_chars)
    return chunks


def citation(chunk: dict) -> str:
    return f"[{chunk['source_path']} § {chunk['section']}]"


CITATION = re.compile(r"\[([\w./-]+\.(?:md|py|ts|tsx|ya?ml|sql|sh))(?: § ([^\]]+))?\]")


def recall_at_k(retrieved_paths: list[str], expected_paths: list[str], k: int) -> float:
    """1.0 if any expected source file is among the first k retrieved chunks' files."""
    want = set(expected_paths)
    return 1.0 if want & set(retrieved_paths[:k]) else 0.0
