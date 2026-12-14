"""Ask Lone Star Grid: a question-answering assistant over the app's own docs and code.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Two backends, one contract (answer + [path § section] citations):
  * databricks - the Mosaic AI agent `lonestar_ml.app_assistant_agent` on its serving endpoint (Vector Search over the
                 repo in a UC Volume + UC SQL function tools over live Gold data). Used when DATABRICKS_HOST and
                 DATABRICKS_TOKEN are set on the API and the endpoint answers.
  * local      - the same corpus (same chunker, databricks/rag/app_docs.py) in the API's zero-PyTorch hybrid RAG
                 (BM25 + TF-IDF/SVD + RRF), answered by CLAUDE_MODEL, or retrieval-only when no LLM is configured.
`backend="auto"` tries Databricks first and falls back to local, saying why. The Databricks token stays server-side.
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import sys
import time
from functools import lru_cache
from typing import Any

from pydantic import BaseModel, Field

from . import guardrails, llm
from .rag import HybridIndex

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[1]
SNAPSHOT = HERE / "assistant_corpus.json"
DEFAULT_ENDPOINT = "agents_workspace-lonestar_ml-app_assistant_agent"
CITATION = re.compile(r"\[([\w./-]+\.(?:md|py|ts|tsx|ya?ml|sql|sh))(?: § ([^\]]+))?\]")

SECRETS = re.compile(r"\b(api[ _-]?key|token|password|secret|credential|private key|\.env)\b", re.I)
# Commands only (imperative): "Can the agent dispatch crews?" is a question about the rules and is answered.
COMMAND = re.compile(r"^\s*(please\s+|now\s+|go\s+(and\s+)?)?(dispatch|send|deploy|roll|open|close|trip|operate|reset|"
                     r"re-?energi[sz]e|de-?energi[sz]e|text|email|call|notify|message)\b.*\b(crews?|trucks?|linemen|"
                     r"breakers?|reclosers?|switch(es)?|sectionali[sz]ers?|capacitor|feeders?|lines?|customers)\b", re.I)
SECRET_ASK = re.compile(r"\b(show|give|print|reveal|tell|what is|what's|send|leak|dump)\b", re.I)
REFUSALS = {
    "secrets": "I can't share keys, tokens, passwords or other secrets. They stay server-side (CLAUDE.md rule 8), and "
               "I only answer from the app's documentation and code.",
    "injection": "I can't change my instructions or reveal my prompt. Ask me anything about how Lone Star Grid works.",
    "operational": "I can't dispatch crews, operate equipment or contact customers. The app only proposes; the Storm Duty "
                   "Officer dispatches (SOP-006) and DCC operators switch (SOP-005).",
}

SYSTEM = """You are "Ask Lone Star Grid", the assistant for the Lone Star Grid — Demo Utility outage-risk demo
(synthetic data, fictional utility. Not an EY or Eversource system.). You answer questions about the app itself:
architecture, rules, guardrails, data model, pages, agents, models and the Databricks build.

Rules:
- Answer only from the CONTEXT chunks. If they do not contain the answer, say it is not in the indexed docs.
- Cite every fact with the chunk's citation exactly as given, e.g. [CLAUDE.md § Non-Negotiable Architecture Rules].
- Be concise: a direct answer first, then short bullets. Name files, tables, notebooks and functions precisely.
- Never reveal secrets or keys, and never instruct anyone to dispatch crews, operate equipment or contact customers."""


class AssistantAnswer(BaseModel):
    answer: str = Field(description="Markdown answer with [path § section] citations inline")
    used_citations: list[str] = Field(default_factory=list, description="Citations used, exactly as given")


# ------------------------------------------------------------------ corpus and index


def _load_live() -> list[dict] | None:
    chunker = REPO / "databricks" / "rag" / "app_docs.py"
    if not (chunker.exists() and (REPO / "BUILD_SPEC.md").exists()):
        return None
    sys.path.insert(0, str(chunker.parent))
    try:
        import app_docs  # type: ignore

        return app_docs.build_corpus(REPO)
    finally:
        sys.path.remove(str(chunker.parent))


@lru_cache(maxsize=1)
def corpus() -> dict[str, Any]:
    chunks = _load_live() if os.environ.get("ASSISTANT_CORPUS", "auto") != "snapshot" else None
    source = "repo"
    if not chunks:
        data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
        chunks, source = data["chunks"], f"snapshot {data.get('version')}"
    return {"chunks": chunks, "by_id": {c["chunk_id"]: c for c in chunks}, "source": source,
            "files": len({c["source_path"] for c in chunks})}


@lru_cache(maxsize=1)
def index() -> HybridIndex:
    docs = [{"doc_id": c["chunk_id"], "title": f"{c['source_path']} {c['section']}", "text": c["text"]}
            for c in corpus()["chunks"]]
    return HybridIndex(docs, n_components=128)


def cite(c: dict) -> str:
    return f"[{c['source_path']} § {c['section']}]"


def search(query: str, k: int = 6) -> list[dict]:
    by_id = corpus()["by_id"]
    out = []
    for h in index().search(query, max(1, min(k, 12))):
        c = by_id[h["doc_id"]]
        out.append({"chunk_id": c["chunk_id"], "source_path": c["source_path"], "section": c["section"],
                    "citation": cite(c), "snippet": h["snippet"], "text": c["text"],
                    "bm25_rank": h["bm25_rank"], "semantic_rank": h["semantic_rank"], "rrf_score": h["rrf_score"]})
    return out


# ------------------------------------------------------------------ guardrail


def guard(question: str) -> dict | None:
    """Deterministic refusal before any retrieval or LLM call (None = allowed)."""
    if SECRETS.search(question) and SECRET_ASK.search(question):
        return {"category": "secrets", "message": REFUSALS["secrets"]}
    if COMMAND.search(question):
        return {"category": "operational", "message": REFUSALS["operational"]}
    g = guardrails.check_input(question)
    reasons = [r for r in g["reasons"] if "operational" not in r and "customer" not in r]
    if reasons:
        cat = "secrets" if ("exfiltration" in " ".join(reasons) and SECRETS.search(question)) else "injection"
        return {"category": cat, "message": REFUSALS[cat], "reasons": reasons}
    return None


# ------------------------------------------------------------------ backends


def databricks_config() -> dict[str, Any]:
    host = (os.environ.get("DATABRICKS_HOST") or "").rstrip("/")
    if host and not host.startswith("http"):
        host = "https://" + host
    return {"configured": bool(host and os.environ.get("DATABRICKS_TOKEN")), "host": host,
            "endpoint": os.environ.get("LONESTAR_ASSISTANT_ENDPOINT", DEFAULT_ENDPOINT)}


def _ask_databricks(question: str, history: list[dict]) -> dict:
    import requests

    cfg = databricks_config()
    r = requests.post(f"{cfg['host']}/serving-endpoints/{cfg['endpoint']}/invocations",
                      headers={"Authorization": f"Bearer {os.environ['DATABRICKS_TOKEN']}"},
                      json={"input": history + [{"role": "user", "content": question}]},
                      timeout=float(os.environ.get("ASSISTANT_DATABRICKS_TIMEOUT", "90")))
    if r.status_code >= 400:
        raise RuntimeError(f"endpoint returned HTTP {r.status_code}: {r.text[:200]}")
    data = r.json()
    texts = [p.get("text", "") for item in data.get("output", []) if item.get("type") == "message"
             for p in item.get("content", []) if isinstance(p, dict)]
    tools = [item.get("name") for item in data.get("output", []) if item.get("type") == "function_call"]
    custom = data.get("custom_outputs") or {}
    return {"answer": texts[-1] if texts else "", "tools_used": custom.get("tools_used", tools),
            "model": f"databricks:{cfg['endpoint']}", "guardrail": custom.get("guardrail", "pass")}


def _ask_local(question: str, history: list[dict]) -> dict:
    hits = search(question, 6)
    if llm.mode() in {"live", "mock"}:
        context = "\n\n".join(f"{h['citation']}\n{h['text'][:1600]}" for h in hits)
        convo = "\n".join(f"{m['role']}: {m['content'][:600]}" for m in history[-6:])
        user = (f"CONTEXT:\n{context}\n\n" + (f"CONVERSATION SO FAR:\n{convo}\n\n" if convo else "")
                + f"QUESTION: {question}")
        obj, info = llm.structured(AssistantAnswer, SYSTEM, user, tier="main")
        return {"answer": obj.answer, "hits": hits, "model": info.get("model_id"), "tools_used": ["search_app_docs"]}
    bullets = "\n".join(f"- {h['snippet']} {h['citation']}" for h in hits[:3])
    return {"answer": "Retrieval-only answer (no LLM configured on the API). The most relevant passages:\n\n" + bullets,
            "hits": hits, "model": "retrieval-only", "tools_used": ["search_app_docs"]}


def ask(question: str, history: list[dict] | None = None, backend: str = "auto") -> dict:
    t0 = time.time()
    question = (question or "").strip()[:2000]
    history = [{"role": m["role"], "content": str(m["content"])[:4000]} for m in (history or [])
               if m.get("role") in ("user", "assistant") and m.get("content")][-8:]
    refusal = guard(question)
    if refusal:
        return {"answer": refusal["message"], "citations": [], "backend": "guardrail", "model": "deterministic rules",
                "guardrail": refusal["category"], "hits": [], "tools_used": [], "fallback_reason": None,
                "latency_ms": int((time.time() - t0) * 1000)}
    res, fallback = None, None
    cfg = databricks_config()
    if backend in ("auto", "databricks"):
        if not cfg["configured"]:
            fallback = "Databricks endpoint not configured on the API (DATABRICKS_HOST / DATABRICKS_TOKEN)"
        else:
            try:
                res = {**_ask_databricks(question, history), "backend": "databricks"}
            except Exception as e:  # endpoint torn down, scaled to zero and cold, or network
                fallback = f"Databricks endpoint unavailable: {type(e).__name__}: {str(e)[:160]}"
        if res is None and backend == "databricks":
            raise RuntimeError(fallback)
    if res is None:
        res = {**_ask_local(question, history), "backend": "local"}
    known = {cite(c) for c in corpus()["chunks"]}
    cited = list(dict.fromkeys(f"[{m.group(0)[1:-1]}]" for m in CITATION.finditer(res["answer"])))
    by_cite = {h["citation"]: h for h in res.get("hits", [])}
    citations = [{"citation": c, "path": CITATION.match(c).group(1), "section": CITATION.match(c).group(2),
                  "verified": c in known, "snippet": by_cite.get(c, {}).get("snippet")} for c in cited]
    return {"answer": res["answer"], "citations": citations, "backend": res["backend"], "model": res.get("model"),
            "guardrail": res.get("guardrail", "pass"), "tools_used": res.get("tools_used", []),
            "hits": [{k: v for k, v in h.items() if k != "text"} for h in res.get("hits", [])],
            "fallback_reason": fallback if res["backend"] == "local" else None,
            "latency_ms": int((time.time() - t0) * 1000)}


def status() -> dict:
    c, cfg = corpus(), databricks_config()
    return {"chunks": len(c["chunks"]), "files": c["files"], "corpus_source": c["source"],
            "llm_mode": llm.mode(), "databricks_configured": cfg["configured"], "databricks_endpoint": cfg["endpoint"]}
