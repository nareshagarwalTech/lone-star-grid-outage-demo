"""Routes of the Inside the System page. All read-only."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from . import ingestion

router = APIRouter(prefix="/api/inside", tags=["inside"])


class Sentence(BaseModel):
    text: str = Field(min_length=1, max_length=300)


def _found(value: dict | None, what: str) -> dict:
    if value is None:
        raise HTTPException(404, f"No such {what}")
    return value


@router.get("/ingestion/files")
def ingestion_files() -> dict:
    return ingestion.files()


@router.get("/ingestion/file")
def ingestion_file(path: str = Query(max_length=200)) -> dict:
    return _found(ingestion.file(path), "indexed file")


@router.get("/ingestion/chunk")
def ingestion_chunk(id: str = Query(max_length=220)) -> dict:
    return _found(ingestion.chunk(id), "chunk")


@router.get("/ingestion/storage")
def ingestion_storage() -> dict:
    return ingestion.storage()


@router.post("/ingestion/try")
def ingestion_try(body: Sentence) -> dict:
    """POST, so the sentence stays out of addresses and server logs. It changes nothing."""
    return ingestion.try_text(body.text)
