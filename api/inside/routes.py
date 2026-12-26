"""Routes of the Inside the System page. None of them changes the app's data or another visitor's results."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from domain import access
from domain.features import FEATURE_NAMES
from routers.system import require_budget, visitor

from . import caches, data, evaluation, ingestion, lab, runs, search, sqlcheck, training, tree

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


# ------------------------------------------------------------------ search, prompt and answer


class Comparison(Sentence):
    chunk_id: str = Field(max_length=220)


@router.post("/search")
def search_one(body: Sentence) -> dict:
    return search.search(body.text)


@router.post("/search/compare")
def search_compare(body: Comparison) -> dict:
    return _found(search.compare(body.text, body.chunk_id), "chunk")


@router.get("/prompt/saved")
def prompt_saved() -> dict:
    return search.saved()


@router.post("/prompt")
def prompt_one(body: Sentence) -> dict:
    """Builds the prompt and does not send it."""
    return search.prompt(body.text)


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


@router.post("/caches/key")
def caches_key(body: Sentence) -> dict:
    return caches.key(body.text)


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


# ------------------------------------------------------------------ data questions


class Statement(BaseModel):
    sql: str = Field(min_length=1, max_length=sqlcheck.MAX_SQL)


@router.get("/sql")
def sql_about() -> dict:
    return sqlcheck.about()


@router.post("/sql/check")
def sql_check(body: Statement) -> dict:
    """Reads the query and never runs it."""
    return sqlcheck.check(body.sql)


@router.get("/sql/recorded/{n}")
def sql_recorded(n: int) -> dict:
    return _found(sqlcheck.run_recorded(n), "recorded question")


# ------------------------------------------------------------------ outage data

Segment = Query(pattern=r"^SEG-\d{4}$")


@router.get("/data/tables")
def data_tables() -> dict:
    return {**data.tables(), "examples": data.examples()}


@router.get("/data/record")
def data_record(id: str = Query(pattern=r"^[A-Za-z0-9-]{1,20}$")) -> dict:
    return _found(data.record(id), "outage")


@router.get("/data/facts")
def data_facts(segment: str = Segment) -> dict:
    return _found(data.facts(segment), "line")


@router.get("/data/fact-rows")
def data_fact_rows(fact: str = Query(max_length=40), segment: str = Segment) -> dict:
    return _found(data.fact_rows(segment, fact), "fact")


# ------------------------------------------------------------------ model training

Day = Literal["normal", "alpha", "bravo", "charlie"]


@router.get("/training")
def training_overview() -> dict:
    return training.overview()


@router.get("/training/row")
def training_row(outage: bool, segment: str = Segment) -> dict:
    return _found(training.row(segment, outage), "training row for this line")


@router.get("/training/hand")
def training_hand() -> dict:
    return training.hand()


@router.get("/training/small")
def training_small(rate: Literal["0.04", "0.1", "0.3"] = "0.04", leaves: Literal["4", "31"] = "31") -> dict:
    """Trains a small model on a sample and forgets it. The active model is not touched."""
    return training.small(float(rate), int(leaves))


@router.get("/training/calibration")
def training_calibration() -> dict:
    return training.calibration()


@router.get("/training/ranking")
def training_ranking() -> dict:
    return training.ranking()


@router.get("/training/thresholds")
def training_thresholds() -> dict:
    return training.thresholds()


@router.get("/training/reasons")
def training_reasons(day: Day = "normal", segment: str = Segment) -> dict:
    return _found(training.reasons(segment, day), "line")


@router.get("/training/shift")
def training_shift(fact: Literal[tuple(FEATURE_NAMES)] = "asset_age_years", day: Day = "normal") -> dict:  # type: ignore[valid-type]
    return training.shift(fact, day)


# ------------------------------------------------------------------ the model


@router.get("/model")
def model_files() -> dict:
    return tree.files()


@router.get("/model/lesson")
def model_lesson(outage: bool, segment: str = Segment) -> dict:
    return _found(tree.lesson(segment, outage), "training row for this line")


@router.get("/model/score")
def model_score(day: Day = "normal", n: int = Query(1, ge=1, le=5000), segment: str = Segment) -> dict:
    return _found(tree.score(segment, day, n), "line or tree")


# ------------------------------------------------------------------ agents, checks and hosting


@router.get("/agent")
def agent_states() -> dict:
    return runs.agent()


@router.get("/checks/trace/{kind}")
def checks_trace(kind: Literal["docs", "data", "briefing"]) -> dict:
    return runs.trace(kind)


@router.post("/checks/rules")
def checks_rules(body: Sentence) -> dict:
    return runs.rules(body.text)


@router.get("/checks/attacks")
def checks_attacks() -> dict:
    return runs.attacks()


@router.get("/hosting")
def hosting() -> dict:
    return runs.hosting()


# ------------------------------------------------------------------ evaluation


class Judged(BaseModel):
    id: str = Field(max_length=8)
    text: str = Field(min_length=3, max_length=300)


def _judge(request: Request, run):
    """Judging costs money, so it counts towards the visitor's questions and the day's spending."""
    if not access.may_ask(visitor(request), request.headers.get(access.HEADER)):
        raise HTTPException(429, f"That is {access.ASKS_PER_WINDOW} questions in {access.WINDOW_S // 60} minutes, the limit for "
                                 "one visitor. Wait a few minutes and try again.")
    require_budget()
    try:
        return run()
    except evaluation.NoJudge as e:
        raise HTTPException(409, str(e)) from e
    except Exception as e:
        raise HTTPException(502, "The judge did not answer this time. Try again in a moment.") from e


@router.get("/evaluation")
def evaluation_overview() -> dict:
    return evaluation.overview()


@router.get("/evaluation/question")
def evaluation_question(id: str = Query(max_length=8)) -> dict:
    return _found(evaluation.question(id), "test question with facts")


@router.get("/evaluation/compare")
def evaluation_compare() -> dict:
    return evaluation.compare()


@router.get("/evaluation/sql/{n}")
def evaluation_sql(n: int) -> dict:
    return _found(evaluation.sql(n), "recorded question")


@router.get("/evaluation/judge")
def evaluation_judge() -> dict:
    return evaluation.judge_about()


@router.post("/evaluation/judge")
def evaluation_judge_one(body: Judged, request: Request) -> dict:
    """The statement is sent to Claude and not stored."""
    return _found(_judge(request, lambda: evaluation.judge_one(body.id, body.text)), "statement")


@router.post("/evaluation/exam")
def evaluation_exam(request: Request) -> dict:
    return _judge(request, evaluation.exam)


@router.get("/evaluation/statements")
def evaluation_statements() -> dict:
    return evaluation.statements()


@router.get("/evaluation/passages")
def evaluation_passages(id: str = Query(max_length=8)) -> dict:
    return _found(evaluation.passages(id), "statement")


@router.get("/evaluation/key")
def evaluation_key() -> dict:
    return evaluation.key()
