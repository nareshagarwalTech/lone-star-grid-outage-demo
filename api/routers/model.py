from __future__ import annotations

from fastapi import APIRouter, HTTPException

from domain import audit, db, model, pipeline, scoring
from domain.features import registry_payload

router = APIRouter(prefix="/api/model", tags=["model"])


@router.post("/train")
def train() -> dict:
    res = model.train(pipeline.active_seed())
    audit.write("MODEL_TRAIN", f"Trained {res['run_id']} in {res['train_seconds']}s",
                {"run_id": res["run_id"], "champion": res["champion"], "n_rows": res["n_rows"]})
    mode = db.get_state("mode", "normal") or "normal"
    scoring.score("normal")
    if mode != "normal":
        scoring.score(mode.split(":", 1)[1])
    return res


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
