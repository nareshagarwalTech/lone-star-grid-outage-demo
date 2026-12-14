"""Lone Star Grid — Demo Utility API (synthetic data only)."""
from __future__ import annotations

import logging
import os
import warnings
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()
# OpenMP threads sleep instead of busy-spinning while idle: on a fractional-CPU host the
# spinning burns the whole CPU quota and starves training and requests.
os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")
warnings.filterwarnings("ignore", category=UserWarning, module="shap")
warnings.filterwarnings("ignore", category=FutureWarning)

from fastapi import FastAPI, Request  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402

from domain import pipeline  # noqa: E402
from routers import audit, hub, model, patrol, scoring, system  # noqa: E402

log = logging.getLogger("lonestar")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.environ.get("SKIP_BOOTSTRAP") != "1":
        res = pipeline.bootstrap_if_needed()
        if res:
            log.warning("Cold-start bootstrap completed in %ss", res["seconds"])
    yield


app = FastAPI(title="Lone Star Grid — Demo Utility API", version="1.0.0", lifespan=lifespan)
origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(ValueError)
async def value_error_handler(_: Request, exc: ValueError):
    return JSONResponse(status_code=400, content={"error": "bad_request", "detail": str(exc)})


for r in (system, hub, model, scoring, patrol, audit):
    app.include_router(r.router)

from routers import agent_evals, agents, assistant, drift, insights  # noqa: E402

app.include_router(agents.router)
app.include_router(drift.router)
app.include_router(insights.router)
app.include_router(agent_evals.router)
app.include_router(assistant.router)
