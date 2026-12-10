"""Background retrain job.

A full retrain (champion + challenger + no-weather + Leave-One-Storm-Out + escalation, then
re-scoring with SHAP) takes ~20 s on one CPU core but several minutes on a free-tier host.
Holding an HTTP request open that long gets cut by the proxy (502), so the request only
starts the job; the UI polls /api/model/train/status. The API keeps serving while it runs:
LightGBM/SHAP release the GIL and the hub lock is only taken for the short writes.
"""
from __future__ import annotations

import threading
import time
import traceback
from datetime import datetime, timezone
from typing import Any, Callable

_lock = threading.Lock()
_job: dict[str, Any] = {"status": "idle"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def status() -> dict[str, Any]:
    with _lock:
        job = dict(_job)
    if job.get("status") == "running":
        job["elapsed_seconds"] = round(time.time() - job["_t0"], 1)
    job.pop("_t0", None)
    return job


def _progress(step: str, pct: int) -> None:
    with _lock:
        _job.update(step=step, progress=pct)


def start(work: Callable[[Callable[[str, int], None]], dict[str, Any]], wait: bool = False) -> dict[str, Any]:
    """Start `work(progress)` in a thread unless a job is already running."""
    with _lock:
        if _job.get("status") == "running":
            return status_unlocked()
        _job.clear()
        _job.update(status="running", step="Starting", progress=0, started_at=_now(), _t0=time.time(),
                    result=None, error=None)

    def run() -> None:
        try:
            res = work(_progress)
            with _lock:
                _job.update(status="done", step="Done", progress=100, result=res, finished_at=_now(),
                            elapsed_seconds=round(time.time() - _job["_t0"], 1))
        except Exception as e:  # surfaced to the UI via status()
            traceback.print_exc()
            with _lock:
                _job.update(status="error", error=f"{type(e).__name__}: {e}", finished_at=_now(),
                            elapsed_seconds=round(time.time() - _job["_t0"], 1))

    t = threading.Thread(target=run, name="retrain", daemon=True)
    t.start()
    if wait:
        t.join()
    return status()


def status_unlocked() -> dict[str, Any]:
    job = dict(_job)
    job["elapsed_seconds"] = round(time.time() - job["_t0"], 1)
    job.pop("_t0", None)
    return job
