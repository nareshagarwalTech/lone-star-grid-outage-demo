"""RAG quality scores for Ask Lone Star Grid (recorded answers, live re-scoring of search, checks on new answers)."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from domain import live_quality, rag_quality

router = APIRouter(prefix="/api/rag-quality", tags=["rag-quality"])


@router.get("")
def report() -> dict:
    return rag_quality.report()


@router.get("/retrieval")
def retrieval(k: int = Query(6, ge=1, le=rag_quality.MAX_K), keyword_weight: float = Query(0.5, ge=0, le=1),
              rrf_k: int = Query(60, ge=1, le=200), rerank: bool = True) -> dict:
    return rag_quality.retrieval(k, keyword_weight, rrf_k, rerank)


@router.get("/questions/{question_id}")
def question(question_id: str) -> dict:
    """One labelled question with every number behind its scores."""
    row = rag_quality.trace(question_id)
    if row is None:
        raise HTTPException(404, "No labelled question with this id has scores to trace")
    return row


@router.get("/live")
def live(limit: int = Query(50, ge=1, le=live_quality.KEEP)) -> dict:
    """Scores of new answers people got from Ask (no answer key, so no recall, ranking or correctness)."""
    return live_quality.report(limit)


@router.get("/live/{check_id}")
def live_one(check_id: str) -> dict:
    row = live_quality.get(check_id)
    if row is None:
        raise HTTPException(404, "This check is no longer stored")
    return row
