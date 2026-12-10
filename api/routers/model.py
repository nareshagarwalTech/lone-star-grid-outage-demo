from __future__ import annotations

from fastapi import APIRouter, HTTPException

from domain import audit, db, model, pipeline, scoring, train_job
from domain.features import registry_payload

router = APIRouter(prefix="/api/model", tags=["model"])


def _train_and_rescore(progress) -> dict:
    res = model.train(pipeline.active_seed(), progress)
    audit.write("MODEL_TRAIN", f"Trained {res['run_id']} in {res['train_seconds']}s",
                {"run_id": res["run_id"], "champion": res["champion"], "n_rows": res["n_rows"]})
    mode = db.get_state("mode", "normal") or "normal"
    progress("Re-scoring all 1,200 segments with the new model (SHAP reasons)", 88)
    scoring.score("normal")
    if mode != "normal":
        progress(f"Re-scoring {mode} with the new model", 94)
        scoring.score(mode.split(":", 1)[1])
    return res


@router.post("/train")
def train(wait: bool = False) -> dict:
    """Start a retrain in the background and return at once; poll GET /api/model/train/status.
    `?wait=true` blocks until done (tests / CLI)."""
    job = train_job.start(_train_and_rescore, wait=wait)
    if wait and job.get("status") == "error":
        raise HTTPException(500, job.get("error"))
    return job


@router.get("/train/status")
def train_status() -> dict:
    return train_job.status()


@router.get("/runs")
def runs() -> list[dict]:
    return model.run_rows()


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
