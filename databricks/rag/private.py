"""Keeps notes to the presenter out of the Ask knowledge base. This file is never indexed itself.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Ask answers in Demo mode, on a shared screen, so whatever it indexes can be read out there. Two rules:
  * Files that coach the presenter are not in app_docs.SOURCES: web/lib/learning.ts, deepdive.ts, walkthrough.ts,
    databricksQA.ts and every DEMO_*.md. api/tests/test_assistant.py checks this.
  * public_text() takes such notes out of files that mix them with facts.
"""
from __future__ import annotations

import re

COACHING = re.compile(r"\binterview|\bdemo script\b|\bhonesty lines?\b|\bif asked\b|\blearning[- ]mode\b|\blearning\.ts\b|\bLearnNote\b", re.I)
HEADING = re.compile(r"^(#{1,4})\s+(.+?)\s*#*\s*$")
# A line for the presenter to speak: `say: "..."` in the content files.
SAY = re.compile(r"""^[ \t]*say\??: ?(?:"(?:[^"\\\n]|\\.)*"|string);?,?[ \t]*""", re.M)
LEARN_LINK = re.compile(r"""\blearn(?:Href|Label)\??: ?(?:"[^"]*"|string);?,?\s?""")


def public_text(text: str, kind: str) -> str:
    """The file without spoken lines, lines that mention coaching, and whole headed sections about it."""
    if kind == "ts":
        text = LEARN_LINK.sub("", SAY.sub("", text))
    out, dropped = [], 0  # dropped = heading level of the section being left out
    for line in text.splitlines():
        h = HEADING.match(line) if kind == "markdown" else None
        if h and (not dropped or len(h.group(1)) <= dropped):
            dropped = len(h.group(1)) if COACHING.search(h.group(2)) else 0
        if not dropped and not COACHING.search(line):
            out.append(line)
    return "\n".join(out)
