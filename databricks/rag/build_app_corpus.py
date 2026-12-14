"""Write the API's offline snapshot of the "Ask Lone Star Grid" knowledge base.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

    python3 databricks/rag/build_app_corpus.py          # -> api/domain/assistant_corpus.json

The API deploys from api/ alone (render.yaml rootDir), so it cannot read BUILD_SPEC.md or databricks/ at runtime.
Locally it builds the corpus live from the repo; on Render it reads this snapshot. Re-run after changing docs.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "databricks" / "rag"))
import app_docs  # noqa: E402

OUT = ROOT / "api" / "domain" / "assistant_corpus.json"


def main() -> None:
    chunks = app_docs.build_corpus(ROOT)
    keep = ["chunk_id", "source_path", "source_kind", "section", "text"]
    digest = hashlib.sha256("".join(c["chunk_id"] + c["text"] for c in chunks).encode()).hexdigest()[:12]
    OUT.write_text(json.dumps({"version": digest, "files": len({c["source_path"] for c in chunks}),
                               "chunks": [{k: c[k] for k in keep} for c in chunks]}, ensure_ascii=False))
    print(f"{OUT.relative_to(ROOT)}: {len(chunks)} chunks, version {digest}, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
