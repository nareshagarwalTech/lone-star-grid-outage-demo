"""Routes of the Inside the System page. None of them changes the app's data or another visitor's results."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from domain import access
from routers.system import require_budget, visitor

from . import caches, ingestion, lab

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


# ------------------------------------------------------------------ caches

Session = Field(pattern=r"^[0-9a-f]{16,40}$", description="A random name for this visit, made in the browser")


class Switches(BaseModel):
    exact: bool = True
    similar: bool = True
    search: bool = True
    prompt: bool = True


class LabQuestion(BaseModel):
    session: str = Session
    question: str = Field(min_length=2, max_length=300)
    switches: Switches = Switches()


class LabVisit(BaseModel):
    session: str = Session


@router.get("/caches/status")
def caches_status() -> dict:
    return caches.status()


@router.get("/caches/try/{name}")
def caches_try(name: Literal["embedding", "search", "sql", "index", "kv"], on: bool) -> dict:
    return caches.TRIES[name](on)


@router.get("/caches/look-alikes")
def caches_look_alikes() -> dict:
    return caches.look_alikes()


@router.get("/caches/stale")
def caches_stale(check: bool) -> dict:
    return caches.stale(check)


@router.post("/caches/ask")
def caches_ask(body: LabQuestion, request: Request) -> dict:
    """Only a run that reaches Claude counts towards the visitor's questions and the day's spending."""
    def may_call_claude() -> None:
        if not access.may_ask(visitor(request), request.headers.get(access.HEADER)):
            raise HTTPException(429, f"That is {access.ASKS_PER_WINDOW} questions in {access.WINDOW_S // 60} minutes, the "
                                     "limit for one visitor. Wait a few minutes and try again.")
        require_budget()

    try:
        return lab.run(body.session, body.question, body.switches.model_dump(), may_call_claude)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, "Claude did not answer this time. Try again in a moment.") from e


@router.post("/caches/forget")
def caches_forget(body: LabVisit) -> dict:
    lab.forget(body.session)
    return {"forgotten": True}
