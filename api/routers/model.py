from __future__ import annotations

import time

from fastapi import APIRouter, HTTPException

from domain import audit, db, model, pipeline, scoring, train_job
from domain.features import registry_payload

router = APIRouter(prefix="/api/model", tags=["model"])


def _train(progress) -> dict:
    """Train a candidate. The active model keeps scoring until a person switches."""
    res = model.train(pipeline.active_seed(), progress, activate=False)
    audit.write("MODEL_TRAIN", f"Trained {res['run_id']} in {res['train_seconds']}s. Waiting as a candidate.",
                {"run_id": res["run_id"], "champion": res["champion"], "gate": res["gate"], "n_rows": res["n_rows"]})
    return res | {"action": "train"}


def _switch(run_id: str):
    def work(progress) -> dict:
        t0, before = time.time(), model.active_run_id()
        progress("Switching to the chosen model", 5)
        try:
            model.make_active(run_id)
            mode = db.get_state("mode", "normal") or "normal"
            progress("Scoring all 1,200 segments again, with reasons", 15)
            scoring.score("normal")
            if mode != "normal":
                progress(f"Scoring {mode} again", 60)
                scoring.score(mode.split(":", 1)[1])
        except Exception:
            if before:  # never leave the new model active over the old model's scores
                model.make_active(before)
            raise
        audit.write("MODEL_ACTIVATED", f"{run_id} is now the active model. Before: {before}", {"run_id": run_id, "previous": before})
        return {"run_id": run_id, "previous": before, "train_seconds": round(time.time() - t0, 1), "action": "activate"}
    return work


def _start(work, wait: bool) -> dict:
    job = train_job.start(work, wait=wait)
    if wait and job.get("status") == "error":
        raise HTTPException(500, job.get("error"))
    return job


@router.post("/train")
def train(wait: bool = False) -> dict:
    """Start a retrain in the background and return at once; poll GET /api/model/train/status.
    `?wait=true` blocks until done (tests / CLI). The new model is a candidate until it is made active."""
    return _start(_train, wait)


@router.post("/runs/{run_id}/activate")
def activate(run_id: str, wait: bool = False) -> dict:
    """Make a candidate, or an earlier model, the active one and score again. Same job and status as a retrain."""
    if why := model.why_not_active(run_id):
        raise HTTPException(409, why)
    if train_job.status().get("status") == "running":
        raise HTTPException(409, "A model job is already running. Wait for it to finish.")
    return _start(_switch(run_id), wait)


@router.get("/train/status")
def train_status() -> dict:
    return train_job.status()


@router.get("/runs")
def runs() -> list[dict]:
    """Newest first, with whether each one can be made active."""
    return [r | {"blocked": model.why_not_active(r["run_id"])} for r in model.run_rows()]


@router.get("/runs/{run_id}")
def run(run_id: str) -> dict:
    if run_id == "active":
        run_id = model.active_run_id() or ""
    d = model.run_detail(run_id)
    if not d:
        raise HTTPException(404, "run not found")
    d["features"] = registry_payload()
    return d


@router.get("/explain/{segment_id}")
def explain(segment_id: str) -> dict:
    mode = db.get_state("mode", "normal") or "normal"
    rows = scoring.get_scores_for(segment_id, mode)
    if not rows:
        raise HTTPException(404, "segment not scored")
    return rows
