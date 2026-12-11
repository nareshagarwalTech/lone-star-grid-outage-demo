"""Create or update the Genie space from space.json (Genie spaces aren't bundle resources yet).
Usage: DATABRICKS_CONFIG_PROFILE=lonestar python3 databricks/genie/create_space.py"""
import json
import pathlib
import subprocess
import uuid

HERE = pathlib.Path(__file__).parent
spec = json.loads((HERE / "space.json").read_text())


def cli(*args: str) -> dict:
    out = subprocess.run(["databricks", *args, "-o", "json"], check=True, capture_output=True, text=True).stdout
    return json.loads(out) if out.strip() else {}


def gid() -> str:
    return uuid.uuid4().hex


serialized = {
    "version": 2,
    "config": {"sample_questions": [{"id": gid(), "question": [q]} for q in sorted(spec["sample_questions"])]},
    "data_sources": {"tables": [{"identifier": t} for t in sorted(spec["tables"])]},
    "instructions": {
        "text_instructions": [{"id": gid(), "content": spec["instructions"]}],
        "example_question_sqls": [
            {"id": gid(), "question": [e["question"]], "sql": [ln + "\n" for ln in e["sql"].split("\n")]}
            for e in spec["example_sql"]
        ],
    },
}
wh = next(w["id"] for w in cli("warehouses", "list") if w["name"] == "Serverless Starter Warehouse")
existing = [s for s in cli("genie", "list-spaces").get("spaces", []) if s.get("title") == spec["title"]]
if existing:
    sid = existing[0]["space_id"]
    cli("genie", "update-space", sid, "--serialized-space", json.dumps(serialized),
        "--title", spec["title"], "--description", spec["description"], "--warehouse-id", wh)
else:
    sid = cli("genie", "create-space", wh, json.dumps(serialized),
              "--title", spec["title"], "--description", spec["description"])["space_id"]
print(sid)
