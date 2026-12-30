"""Inside the System, "Inside the language model": the saved values fit the app's own texts, and the settings on the page
are the ones the app's code really sends to Claude."""
import json
import re
import shutil
import subprocess

import httpx2
import pytest
from pydantic import BaseModel

from domain import live_quality, llm, pricing, rag, rerank, stand_in
from inside import record_llm

WEB = record_llm.HERE.parents[2] / "web"
SAVED = json.loads(record_llm.FILE.read_text(encoding="utf-8"))
CALLS = {c["id"]: c for c in json.loads((WEB / "lib" / "insideLlmCalls.json").read_text(encoding="utf-8"))}
SAMPLING = {"temperature", "top_p", "top_k"}


class Form(BaseModel):
    ok: bool


class Listener(httpx2.BaseTransport):
    """Takes the place of Claude's server and keeps what it was sent."""
    def __init__(self):
        self.bodies = []

    def handle_request(self, request):
        body = json.loads(request.read())
        self.bodies.append(body)
        reply = stand_in.data(ok=True)
        if body.get("stream"):
            return httpx2.Response(200, request=request, headers={"content-type": "text/event-stream"}, content=stand_in._events(reply, body["model"]))
        return httpx2.Response(200, request=request, json=stand_in._message(reply, body["model"], reply.text))


def _sent(call: dict) -> dict:
    """The request that the app's own client makes for one row of the page's list."""
    heard = Listener()
    with llm.stand_in(heard):
        if call["id"] == "answer":
            list(llm.stream_text("rules", "question", call["tier"]))
        elif call["id"] == "planner":
            llm.converse("rules", [{"role": "user", "content": "goal"}], [])
        elif call["id"] == "judge":
            llm.structured(Form, "rules", "text", tier=call["tier"], max_tokens=live_quality.JUDGE_TOKENS)
        else:
            llm.structured(Form, "rules", "text", tier=call["tier"])
    assert len(heard.bodies) == 1
    return heard.bodies[0]


@pytest.mark.parametrize("name", list(CALLS))
def test_settings_on_the_page_are_the_ones_sent(name):
    call, body = CALLS[name], _sent(CALLS[name])
    assert body["max_tokens"] == call["max_tokens"] and body["model"] == f"stand-in-{call['tier']}"
    assert (body.get("output_config") or {}).get("effort") == call["effort"]
    assert not SAMPLING & set(body)


def test_no_code_sends_a_sampling_setting():
    api = record_llm.HERE.parents[1]
    code = "\n".join(p.read_text(encoding="utf-8") for folder in ("domain", "inside") for p in (api / folder).glob("*.py"))
    assert not re.search(r"\b(temperature|top_p|top_k)\s*=\s*[\d.]+\s*[,)]|[\"'](temperature|top_p|top_k)[\"']\s*:\s*[\d.]", code)


def test_every_kind_of_claude_request_is_on_the_page():
    """A new call to Claude, or a new limit on one, has to be added to the page's list."""
    domain = record_llm.HERE.parents[1] / "domain"
    found = {p.name: len(re.findall(r"\bllm\.(?:structured|stream_text|converse)\(", p.read_text(encoding="utf-8"))) for p in domain.glob("*.py")}
    # Ask: the order of the passages, routing, two streamed answers and their two unstreamed fallbacks. Agents: the check, and one draft asked twice when needed.
    assert {k: v for k, v in found.items() if v} == {"claude_order.py": 1, "assistant.py": 5, "text_to_sql.py": 1, "live_quality.py": 1, "agents.py": 3, "planner.py": 2}


def test_the_token_rule_on_the_page_is_the_one_in_use():
    shown = float(re.search(r"CHARS_PER_TOKEN = ([\d.]+)", (WEB / "lib/insideLlm.ts").read_text(encoding="utf-8"))[1])
    size = SAVED["prompt_size"]
    assert shown == pricing.CHARS_PER_TOKEN and abs(size["characters"] / shown / size["claude"] - 1) < 0.1


def test_saved_values_were_made_from_the_procedures_in_use():
    clear, gust = SAVED["sources"]["clearance"]["cases"], SAVED["sources"]["gust"]["cases"]
    assert clear[1]["passage"] == record_llm.sop("SOP-001") and "10 feet" in clear[1]["passage"]
    assert clear[2]["passage"] == clear[1]["passage"].replace("10 feet", "25 feet")
    assert gust[1]["passage"] == record_llm.sop("SOP-004") and "58 mph" in gust[1]["passage"] and "40 mph" in gust[1]["passage"]
    assert len({d["doc_id"] for d in rag.SOPS}) == len(rag.SOPS)


def test_the_story_the_page_tells_is_in_the_values():
    none, right, wrong = SAVED["sources"]["clearance"]["cases"]
    assert none["top"][0]["word"] == " $" and right["top"][0]["word"] == " 10" and wrong["top"][0]["word"] == " 25"
    assert SAVED["sources"]["gust"]["cases"][1]["top"][0]["word"] == " 40"
    runs = SAVED["window"]["runs"]
    assert all(r["top"][0]["word"] == " 10" for r in runs if not r["cut"]) and all(r["p"] < 0.05 for r in runs if r["cut"])
    years = [r["text"].strip()[:4] for r in SAVED["founded"]["runs"]]
    assert len(set(years)) == len(years) == 6 and all(y.isdigit() for y in years)
    pairs = SAVED["layers"]["meanings"]["pairs"]
    same = [p["closeness"][8] for p in pairs if (p["a"] < 2) == (p["b"] < 2)]
    assert min(same) > max(p["closeness"][8] for p in pairs if (p["a"] < 2) != (p["b"] < 2))
    words, looks = SAVED["attention"]["words"], SAVED["attention"]["looks"]
    assert words[4] == " line" and words[6] == " it" and max(looks[7][8][6]) == looks[7][8][6][4]
    assert all(looks[4][11][i][i - 1] == 100 for i in range(2, len(words)))


def test_prompt_size_is_a_recorded_ask_prompt():
    size = SAVED["prompt_size"]
    trace = json.loads(record_llm.TRACE.read_text(encoding="utf-8"))
    call = next(c for s in trace["steps"] for c in s.get("calls", []) if c.get("model") == size["model"])
    assert size["claude"] == call["usage"]["input_tokens"] and size["characters"] == len(call["system"] + call["user"])


def test_ask_cuts_its_prompt_where_the_page_says():
    page = (WEB / "components/inside/llm/Choosing.tsx").read_text(encoding="utf-8")
    code = (record_llm.HERE.parents[1] / "domain" / "assistant.py").read_text(encoding="utf-8")
    assert f"{rerank.READ_CHARS:,} characters per passage" in page
    assert "x['content'][:600]" in code and "history[-6:]" in code and "last six messages at 600 characters each" in page


def test_the_pages_tokenizer_cuts_text_as_gpt2_does():
    """Runs the browser code in Node, where Node can read TypeScript."""
    node = shutil.which("node")
    if not node or tuple(map(int, subprocess.run([node, "-v"], capture_output=True, text=True).stdout[1:].split(".")[:2])) < (22, 6):
        pytest.skip("needs Node 22.6 or newer")
    script = f"""import fs from "fs";
        const {{ tokenizer }} = await import({json.dumps((WEB / "lib/llmMath.ts").as_uri())});
        const cut = tokenizer(fs.readFileSync({json.dumps(str(record_llm.FILE.parent / "merges.txt"))}, "utf8"));
        const texts = JSON.parse(fs.readFileSync({json.dumps(str(record_llm.FILE))}, "utf8")).tokenized;
        console.log(JSON.stringify(texts.map((x) => cut(x.text).map((t) => t.id))));"""
    ran = subprocess.run([node, "--experimental-strip-types", "--input-type=module", "-e", script], capture_output=True, text=True, timeout=60)
    assert ran.returncode == 0, ran.stderr
    assert json.loads(ran.stdout) == [x["ids"] for x in SAVED["tokenized"]]
