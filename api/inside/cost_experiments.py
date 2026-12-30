"""Measure what the server does when one, ten or more people ask at once, and save it for the layer "Cost, speed and scaling".

    cd api && python -m inside.cost_experiments        (about six minutes, Linux, as root for the processor limit)
    cd api && python -m inside.cost_experiments start  (about three minutes: only the first question after a start)

No Claude key is needed and nothing is paid for. A small program on this machine takes Claude's place and answers after
the time that Claude took for real questions on the live server (cost_recorded.json). Everything else is the app itself:
its web server, search, client library, checks and streaming. The server's share of a processor is limited with a Linux
control group, so the small hosting sizes can be tried here. The live site is never used for this.

The results depend on this machine's processor, so they show where the limits are and not Render's exact times.
"""
from __future__ import annotations

import http.client
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

HERE = Path(__file__).parent
FILE = HERE / "cost_experiments.json"
GROUP = Path("/sys/fs/cgroup/cpu")
CLAUDE_PORT = 8790
# Seconds, the middle of the live questions in cost_recorded.json: the router's answer, the first word, the whole answer, the judge.
ROUTER_S, FIRST_WORD_S, ANSWER_S, JUDGE_S = 0.95, 1.2, 4.0, 2.5
WORDS = 150
GIVE_UP_S = 90

# The sizes to try: name, share of one processor, people asking at the same moment.
SIZES = [("free", 0.1, (1, 5, 10, 20)), ("half", 0.5, (1, 10, 20, 40, 60)), ("one", 1.0, (1, 10, 20, 40, 60, 100))]


# ------------------------------------------------------------------ the program in Claude's place
class Claude(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_: Any) -> None:
        pass

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        system = body.get("system") or ""
        system = system if isinstance(system, str) else " ".join(b.get("text", "") for b in system)
        if body.get("stream"):
            return self._stream(body["model"])
        if system.startswith("Route a question"):
            wait, out = ROUTER_S, {"route": "docs", "reason": "how it works", "standalone": True, "search_query": ""}
        else:
            wait, out = JUDGE_S, {"claims": [{"claim": "one", "backed": True}] * 12, "answers_question": True, "declined": False}
        time.sleep(wait)
        data = json.dumps({"id": "msg_local", "type": "message", "role": "assistant", "model": body["model"], "stop_reason": "end_turn", "stop_sequence": None,
                           "content": [{"type": "text", "text": json.dumps(out)}], "usage": {"input_tokens": 1, "output_tokens": 1}}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _stream(self, model: str) -> None:
        def send(event: dict) -> None:
            chunk = f"event: {event['type']}\ndata: {json.dumps(event)}\n\n".encode()
            self.wfile.write(f"{len(chunk):x}\r\n".encode() + chunk + b"\r\n")
            self.wfile.flush()

        time.sleep(FIRST_WORD_S)
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("transfer-encoding", "chunked")
        self.end_headers()
        send({"type": "message_start", "message": {"id": "msg_local", "type": "message", "role": "assistant", "model": model, "content": [],
                                                   "stop_reason": None, "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}})
        send({"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}})
        parts = 30
        for _ in range(parts):
            send({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "word " * (WORDS // parts)}})
            time.sleep((ANSWER_S - FIRST_WORD_S) / parts)
        send({"type": "content_block_stop", "index": 0})
        send({"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None}, "usage": {"output_tokens": 1}})
        send({"type": "message_stop"})
        self.wfile.write(b"0\r\n\r\n")


class Quiet(ThreadingHTTPServer):
    request_queue_size = 256
    daemon_threads = True

    def handle_error(self, *_: Any) -> None:  # the app closed a connection early
        pass


# ------------------------------------------------------------------ the app, with a share of a processor
class App:
    def __init__(self, name: str, share: float, port: int, data: Path, early: bool = True, compiled: bool = True):
        self.port, self.group = port, GROUP / f"lsg-{name}"
        self.data = Path(tempfile.mkdtemp(prefix=f"lsg-{name}-"))
        shutil.copytree(data, self.data, dirs_exist_ok=True)
        self.group.mkdir(exist_ok=True)
        (self.group / "cpu.cfs_period_us").write_text("100000")
        (self.group / "cpu.cfs_quota_us").write_text(str(int(share * 100000)))
        env = {k: v for k, v in os.environ.items() if not k.lower().endswith("_proxy")}
        env |= {"DATA_DIR": str(self.data), "HUB_DB_PATH": str(self.data / "hub.duckdb"), "ANTHROPIC_API_KEY": "not-a-key",
                "ANTHROPIC_BASE_URL": f"http://127.0.0.1:{CLAUDE_PORT}", "LANGSMITH_TRACING": "false", "CLAUDE_DAILY_USD": "1000", "CLAUDE_WARM": "1" if early else "0"}
        if not compiled:  # as on a disk where Python has not kept its compiled files
            env |= {"PYTHONPYCACHEPREFIX": str(self.data / "none"), "PYTHONDONTWRITEBYTECODE": "1"}
        code = f"import uvicorn; uvicorn.run('main:app', port={port}, log_level='error')"
        self.began = time.time()
        self.process = subprocess.Popen(["sh", "-c", f'echo $$ > {self.group}/cgroup.procs; exec "$0" -c "$1"', sys.executable, code], env=env, cwd=HERE.parent)
        while not self.get("/api/live", 5)[0]:
            if self.process.poll() is not None or time.time() - self.began > 200:
                raise RuntimeError("The app did not start")
            time.sleep(0.2)
        self.start_s = round(time.time() - self.began, 1)
        # The page that the hosting service asks to see if the server is well. It has to answer while the rest still loads.
        waits, over = [], threading.Event()

        def look() -> None:
            while not over.is_set():
                ok, wait = self.get("/api/live")
                waits.append(wait if ok else GIVE_UP_S)
                over.wait(1.5)

        watcher = threading.Thread(target=look)
        watcher.start()
        self.settle()
        over.set()
        watcher.join()
        self.health_s = round(max(waits), 1)

    def get(self, path: str, timeout: float = GIVE_UP_S) -> tuple[bool, float]:
        began = time.perf_counter()
        try:
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)
            c.request("GET", path)
            ok = c.getresponse().read() is not None
            c.close()
        except OSError:
            ok = False
        return ok, time.perf_counter() - began

    def cpu_s(self) -> float:
        """Processor seconds used by the app so far, from the system's own count (hundredths of a second)."""
        fields = Path(f"/proc/{self.process.pid}/stat").read_text().rsplit(")", 1)[1].split()
        return (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK")

    def memory_mb(self) -> float:
        line = next(x for x in Path(f"/proc/{self.process.pid}/status").read_text().splitlines() if x.startswith("VmRSS"))
        return round(int(line.split()[1]) * 1024 / 1e6)

    def settle(self) -> None:
        """Wait until the work in the background is done: loading the index, and judging earlier answers."""
        quiet, last, end = 0, self.cpu_s(), time.time() + 90
        while quiet < 4 and time.time() < end:
            time.sleep(1)
            now = self.cpu_s()
            quiet, last = quiet + 1 if now - last < 0.02 else 0, now

    def ask(self, n: int) -> dict[str, Any]:
        """One question through Ask, as the chat sends it. Times are seconds from the click."""
        body = json.dumps({"question": f"How does the app rank the lines for crew number {n}?", "cache": "off"})
        began, out = time.perf_counter(), {"first": None, "done": None, "steps": {}}
        try:
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=GIVE_UP_S)
            c.request("POST", "/api/assistant/ask/stream", body, {"content-type": "application/json", "x-forwarded-for": f"10.0.{n // 200}.{n % 200}"})
            r = c.getresponse()
            while line := r.readline():
                if not line.startswith(b"data:"):
                    continue
                e, at = json.loads(line[5:]), time.perf_counter() - began
                if e["event"] == "token":
                    out["first"] = out["first"] or at
                elif e["event"] == "step" and e["status"] == "done" and e["ms"] is not None:
                    out["steps"][e["id"]] = e["ms"]
                elif e["event"] == "done":
                    out["done"] = at if e["result"]["model"] != "retrieval-only" else None
        except (OSError, http.client.HTTPException):
            pass
        return out

    def crowd(self, people: int) -> dict[str, Any]:
        """Everybody asks at the same moment. Meanwhile the app's health page is opened every half second."""
        before, waits, busy = self.cpu_s(), [], threading.Event()
        peak = self.memory_mb()

        def look() -> None:
            nonlocal peak
            while not busy.is_set():
                waits.append(self.get("/api/presenter")[1])
                peak = max(peak, self.memory_mb())
                busy.wait(0.5)

        watcher = threading.Thread(target=look)
        with ThreadPoolExecutor(people) as pool:
            futures = [pool.submit(self.ask, i) for i in range(people)]
            watcher.start()
            got = [f.result() for f in futures]
        busy.set()
        watcher.join()
        self.settle()
        first, done = [g["first"] for g in got if g["first"]], sorted(g["done"] for g in got if g["done"])
        return {"people": people, "answered": len(done), "first_word_s": round(statistics.median(first), 1) if first else None,
                "done_s": round(statistics.median(done), 1) if done else None, "slowest_s": round(done[-1], 1) if done else None,
                "other_page_s": round(max(waits), 1), "cpu_s_each": round((self.cpu_s() - before) / people, 3), "memory_mb": peak}

    def stop(self) -> None:
        self.process.terminate()
        self.process.wait(20)
        shutil.rmtree(self.data, ignore_errors=True)
        self.group.rmdir()


# ------------------------------------------------------------------ the parts
def crowds(size: tuple[str, float, tuple[int, ...]], port: int, data: Path) -> dict[str, Any]:
    name, share, people = size
    app = App(name, share, port, data)
    try:
        app.ask(9000)  # the first question is slow for its own reason, measured below
        app.settle()
        return {"size": name, "share": share, "runs": [app.crowd(n) for n in people]}
    finally:
        app.stop()


def first_question(name: str, port: int, data: Path, **how: bool) -> dict[str, Any]:
    """The free size: the first question after a start, then the second."""
    app = App(name, 0.1, port, data, **how)
    try:
        out: dict[str, Any] = {"start_s": app.start_s, "health_s": app.health_s, "memory_before_mb": app.memory_mb()}
        for which in ("first", "second"):
            cpu = app.cpu_s()
            a = app.ask(9000)
            out[which] = {"route_s": round(a["steps"]["route-question"] / 1000, 1), "first_word_s": round(a["first"], 1), "done_s": round(a["done"], 1)}
            app.settle()
            out[which]["cpu_s"] = round(app.cpu_s() - cpu, 2)
        return {**out, "memory_after_mb": app.memory_mb()}
    finally:
        app.stop()


PIECES = """
import json, resource, sys, time
def cpu(): r = resource.getrusage(resource.RUSAGE_SELF); return r.ru_utime + r.ru_stime
def mb(): return int(next(x for x in open('/proc/self/status') if x.startswith('VmRSS')).split()[1]) * 1024 / 1e6
out = {}
def part(name, work):
    c, m = cpu(), mb(); work(); out[name] = {"cpu_s": round(cpu() - c, 3), "mb": round(mb() - m)}
def lib():
    from langchain_anthropic import ChatAnthropic
def client():
    import anthropic; anthropic.Anthropic(api_key="x")
def score():
    from domain import scoring; scoring.score("alpha", activate=False)
def search():
    from domain import assistant; assistant.search("What is Leave-One-Storm-Out backtesting?")
part("app", lambda: __import__("main")); part("claude_library", lib); part("client_first", client); part("client", client)
part("search_first", search); part("search", search); part("storm_first", score); part("storm", score)
print(json.dumps(out))
"""


def pieces(data: Path) -> dict[str, Any]:
    """Processor time and memory of the single pieces, each in a new process, the middle of three."""
    runs = []
    for _ in range(3):
        with tempfile.TemporaryDirectory(prefix="lsg-pieces-") as d:
            shutil.copytree(data, d, dirs_exist_ok=True)
            env = os.environ | {"DATA_DIR": d, "HUB_DB_PATH": f"{d}/hub.duckdb", "SKIP_BOOTSTRAP": "1"}
            runs.append(json.loads(subprocess.run([sys.executable, "-c", PIECES], env=env, cwd=HERE.parent, capture_output=True, text=True, check=True).stdout.splitlines()[-1]))
    return {k: {f: statistics.median(r[k][f] for r in runs) for f in ("cpu_s", "mb")} for k in runs[0]}


def first_questions(data: Path, pool: ThreadPoolExecutor) -> dict[str, Any]:
    """Before the change, before it on a disk without compiled files, and the app as it is now: the library loads in the background."""
    return {"as_it_was": pool.submit(first_question, "first-a", 8801, data, early=False),
            "not_compiled": pool.submit(first_question, "first-b", 8802, data, early=False, compiled=False),
            "loaded_early": pool.submit(first_question, "first-c", 8803, data)}


def main() -> None:
    only_start = sys.argv[1:] == ["start"]
    data = Path(tempfile.mkdtemp(prefix="lsg-cost-"))
    claude = Quiet(("127.0.0.1", CLAUDE_PORT), Claude)
    threading.Thread(target=claude.serve_forever, daemon=True).start()
    try:
        env = os.environ | {"DATA_DIR": str(data), "HUB_DB_PATH": str(data / "hub.duckdb")}
        if ready := os.environ.get("SEEDED_DATA"):  # a data folder made earlier saves half a minute
            shutil.copytree(ready, data, dirs_exist_ok=True)
        subprocess.run([sys.executable, "-c", "from domain import pipeline; pipeline.bootstrap_if_needed()"], env=env, cwd=HERE.parent, check=True)
        out: dict[str, Any] = json.loads(FILE.read_text(encoding="utf-8")) if only_start else {"recorded": date.today().isoformat(), "claude_s": {"router": ROUTER_S, "first_word": FIRST_WORD_S, "answer": ANSWER_S, "judge": JUDGE_S},
                               "pieces": pieces(data)}
        with ThreadPoolExecutor(6) as pool:  # together they may use 1.9 processors
            jobs = first_questions(data, pool)
            sizes = [] if only_start else [pool.submit(crowds, size, 8810 + i, data) for i, size in enumerate(SIZES)]
            out["first_question"] = {k: j.result() for k, j in jobs.items()}
            out["first_question_recorded"] = date.today().isoformat()
            if sizes:
                out["crowds"] = [s.result() for s in sizes]
        FILE.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
        print(json.dumps(out, indent=1))
    finally:
        claude.shutdown()
        shutil.rmtree(data, ignore_errors=True)


if __name__ == "__main__":
    main()
