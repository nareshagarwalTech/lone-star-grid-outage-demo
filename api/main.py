"""Lone Star Grid — Demo Utility API (synthetic data only)."""
from __future__ import annotations

import logging
import os
import threading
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

from domain import access, mcp_tools, pipeline  # noqa: E402
from routers import audit, hub, model, patrol, scoring, system  # noqa: E402

log = logging.getLogger("lonestar")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.environ.get("SKIP_BOOTSTRAP") != "1":
        res = pipeline.bootstrap_if_needed(prebuild=False)
        if res:
            log.warning("Cold-start bootstrap completed in %ss", res["seconds"])
    if os.environ.get("ASSISTANT_WARM", "1") != "0" and os.environ.get("SKIP_BOOTSTRAP") != "1":
        # Load (or build) Ask Lone Star Grid's search index off the request path, so the first question doesn't pay for it.
        # The Claude libraries come first, for the same reason. The server already answers while both load.
        threading.Thread(target=_warm, name="warm", daemon=True).start()
    async with mcp_server.session_manager.run():
        yield


def _warm() -> None:
    from domain import assistant as ask_lone_star_grid, llm, rag_quality as rag_scores

    try:
        if os.environ.get("CLAUDE_WARM", "1") != "0":
            llm.warm()
    except Exception:  # the first call to Claude loads them instead
        log.exception("Loading the Claude libraries early failed")
    try:
        ask_lone_star_grid.warm()
        rag_scores.report()  # scoring every labelled question takes seconds on a small instance; the result is cached
    except Exception:  # the first question builds it instead
        log.exception("Ask Lone Star Grid warm-up failed")


mcp_server, mcp_app = mcp_tools.http_app()
app = FastAPI(title="Lone Star Grid — Demo Utility API", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def presenter_passcode(request: Request, call_next):
    """Added before CORS, so CORS wraps it and a refusal can still be read by the browser."""
    if access.protected(request.method, request.url.path):
        denied = access.why_denied(request.headers.get(access.HEADER), system.visitor(request))
        if denied:
            return JSONResponse(status_code=denied[0], content={"detail": denied[1], "passcode_needed": denied[0] == 401})
    return await call_next(request)


origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(ValueError)
async def value_error_handler(_: Request, exc: ValueError):
    return JSONResponse(status_code=400, content={"error": "bad_request", "detail": str(exc)})


for r in (system, hub, model, scoring, patrol, audit):
    app.include_router(r.router)

from inside import routes as inside  # noqa: E402
from routers import agent_evals, agents, assistant, drift, failures, insights, planner, rag_quality, traces  # noqa: E402

app.include_router(agents.router)
app.include_router(drift.router)
app.include_router(insights.router)
app.include_router(agent_evals.router)
app.include_router(assistant.router)
app.include_router(rag_quality.router)
app.include_router(failures.router)
app.include_router(traces.router)
app.include_router(planner.router)
app.include_router(inside.router)
app.router.routes.extend(mcp_app.routes)  # /api/mcp, behind the presenter passcode like every other POST
