"""RAG quality scores for Ask Lone Star Grid (no LLM call: recorded answers + live re-scoring of search)."""
from __future__ import annotations

from fastapi import APIRouter, Query

from domain import rag_quality

router = APIRouter(prefix="/api/rag-quality", tags=["rag-quality"])


@router.get("")
def report() -> dict:
    return rag_quality.report()


@router.get("/retrieval")
def retrieval(k: int = Query(6, ge=1, le=rag_quality.MAX_K), keyword_weight: float = Query(0.5, ge=0, le=1),
              rrf_k: int = Query(60, ge=1, le=200)) -> dict:
    return rag_quality.retrieval(k, keyword_weight, rrf_k)
