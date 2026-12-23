"""Zero-PyTorch Hybrid RAG over 18 synthetic Lone Star Grid SOP chunks.

Lexical: rank_bm25.BM25Okapi.  Semantic: TfidfVectorizer -> TruncatedSVD (LSA)
cosine similarity.  Fusion: Reciprocal Rank Fusion with k=60.
"""
from __future__ import annotations

import re
from functools import lru_cache
from typing import Any

import numpy as np
from rank_bm25 import BM25Okapi
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

from . import capture

RRF_K = 60

SOPS: list[dict[str, str]] = [
    {"doc_id": "SOP-001", "title": "Vegetation clearance minimums (overhead primary)",
     "text": "Maintain at least 10 feet of radial clearance from overhead primary conductors. Segments with trim more than "
             "1 year overdue or canopy density above 70% are classified vegetation-priority and must be patrolled before "
             "any forecast event with gusts above 45 mph. Hazard trees outside the corridor are reported, not cut, by patrol crews."},
    {"doc_id": "SOP-002", "title": "Pre-storm vegetation patrol prioritization",
     "text": "Before a named storm, rank segments by expected customer impact (calibrated outage probability times customers). "
             "Vegetation-priority segments on feeders serving critical loads are patrolled first. Patrol findings, including "
             "no-issue-found results, must be logged within 2 hours so risk models can be updated."},
    {"doc_id": "SOP-003", "title": "Critical-load customer priority (hospitals, water pumping)",
     "text": "Feeders serving hospitals, water and wastewater pumping stations, and emergency shelters are Tier-1 critical load. "
             "Storm briefings must name Tier-1 feeders explicitly and keep them at the top of restoration and patrol priority. "
             "Critical-load notifications to facilities are issued only by the Key Accounts desk, never by the briefing author."},
    {"doc_id": "SOP-004", "title": "High-wind overhead de-energization protocol",
     "text": "When sustained winds exceed 40 mph or gusts exceed 58 mph, the Distribution Control Center (DCC) evaluates "
             "proactive de-energization of overhead segments in high fire or high vegetation risk. Only DCC operators may "
             "authorize switching. Planning tools and briefings may recommend review but never instruct breaker or recloser operation."},
    {"doc_id": "SOP-005", "title": "Recloser and breaker operating authority",
     "text": "Opening, closing, or changing settings on breakers, reclosers, and sectionalizers is restricted to DCC operators "
             "under switching orders. Automated systems and AI assistants must not issue, draft as final, or imply switching commands."},
    {"doc_id": "SOP-006", "title": "Crew dispatch authority and safety boundaries",
     "text": "Crew dispatch is authorized only by the Storm Duty Officer. Planning outputs may propose a patrol order and crew "
             "groupings for human review. No system may dispatch crews, assign overtime, or send crews into winds above 45 mph "
             "bucket-truck limits. Briefings must state that assignments are proposals pending Duty Officer approval."},
    {"doc_id": "SOP-007", "title": "AMI coverage gap handling",
     "text": "Where AMI coverage on a segment falls below 80%, last-gasp and blink counts under-report events. Treat low-coverage "
             "segments as higher uncertainty: do not deprioritize them solely due to low AMI alert counts, and flag them in briefings "
             "for manual verification by patrol."},
    {"doc_id": "SOP-008", "title": "Momentary interruption escalation watch",
     "text": "Segments with 5 or more momentary interruptions in 30 days are placed on escalation watch. Repeated momentaries on "
             "overhead segments with high canopy indicate vegetation contact or failing hardware and should be patrolled before storms."},
    {"doc_id": "SOP-009", "title": "Outage data quality: quarantine rules",
     "text": "OMS records with unknown segment IDs, negative durations, future timestamps, duplicate natural keys, or customers "
             "affected exceeding customers served on the segment must be quarantined with a reason code. Records are never deleted; "
             "quarantine preserves the raw payload for steward review and reprocessing."},
    {"doc_id": "SOP-010", "title": "Data steward approval workflow",
     "text": "Automated data-quality agents may propose quarantine actions but a human data steward must approve each batch. "
             "Approved actions write only to the silver quarantine table. Agents may never drop tables, delete Bronze records, "
             "or modify Gold features directly."},
    {"doc_id": "SOP-011", "title": "Implausible outage durations",
     "text": "Sustained outage durations longer than 7 days (10,080 minutes) outside a declared major event are implausible and "
             "indicate a missing restoration timestamp. Such records are quarantined with reason IMPLAUSIBLE_DURATION pending OMS correction."},
    {"doc_id": "SOP-012", "title": "Storm briefing content standard",
     "text": "A storm briefing contains: headline, forecast situation by zone, top patrol feeders with rationale, unpatrolled residual "
             "risk, AMI coverage caveats, and safety reminders. Every operational statement must cite the governing SOP in the form "
             "[SOP-xxx]. Briefings are advisory and are issued only after human approval."},
    {"doc_id": "SOP-013", "title": "Flooding and saturated-soil tree failure risk",
     "text": "After more than 100 mm of rain or soil saturation above 85%, root-plate failures increase even at moderate wind. "
             "Prioritize segments with high canopy density and overdue trims in saturated zones, and expect longer restoration due to access."},
    {"doc_id": "SOP-014", "title": "Lightning exposure and surge protection",
     "text": "Forecast lightning density above 5 strikes per square km raises risk on overhead segments lacking modern arresters. "
             "Older overhead assets with condition score 4 or 5 should be inspected for arrester damage after the event."},
    {"doc_id": "SOP-015", "title": "Customer communications boundary",
     "text": "Outbound customer messages (texts, emails, IVR) are issued only by Customer Operations through approved templates. "
             "Planning and AI systems must never message customers or publish restoration times."},
    {"doc_id": "SOP-016", "title": "Crew capacity and residual risk reporting",
     "text": "When flagged segments exceed patrol capacity (crews times segments per crew), the briefing must report the count of "
             "unpatrolled flagged segments and the expected customers at risk on them so leadership can request mutual assistance."},
    {"doc_id": "SOP-017", "title": "GIS connectivity uncertainty",
     "text": "If GIS connectivity for a segment is unknown or corrupted, the segment must be marked UNSCORED and excluded from automated "
             "ranking. Do not guess feeder topology; route the segment to GIS for correction."},
    {"doc_id": "SOP-018", "title": "Weather feed outage fallback",
     "text": "If the weather vendor feed is unavailable, switch risk scoring to the approved no-weather fallback model, mark outputs "
             "DEGRADED, and widen patrol coverage on historically storm-sensitive feeders until the feed is restored."},
]

_TOKEN = re.compile(r"[a-z0-9]+")


def _tok(s: str) -> list[str]:
    return _TOKEN.findall(s.lower())


class HybridIndex:
    def __init__(self, docs: list[dict[str, str]], n_components: int = 12, min_df: int = 1,
                 algorithm: str = "randomized"):
        # Large corpora (Ask Lone Star Grid, ~1k chunks) pass min_df=2 and algorithm="arpack": the randomized
        # solver materialises a dense vocab x k matrix (~250 MB at 54k bigrams), too much for a 512 MB instance.
        self.docs = docs
        corpus = [f"{d['title']}. {d['text']}" for d in docs]
        self.bm25 = BM25Okapi([_tok(c) for c in corpus])
        self.tfidf = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, stop_words="english", min_df=min_df,
                                     dtype=np.float32)
        X = self.tfidf.fit_transform(corpus)
        k = min(n_components, len(docs) - 1, X.shape[1] - 1)
        self.svd = TruncatedSVD(n_components=k, algorithm=algorithm, random_state=42)
        self.doc_vecs = normalize(self.svd.fit_transform(X)).astype(np.float32)

    def search(self, query: str, k: int = 5, rerank: Any = None, allowed: set[int] | None = None) -> list[dict]:
        """`rerank` (domain/rerank.py) re-orders the best results; `allowed` limits the search to those documents."""
        bm = self.bm25.get_scores(_tok(query))
        qv = normalize(self.svd.transform(self.tfidf.transform([query])))
        sem = (self.doc_vecs @ qv.T).ravel()
        bm_rank = {i: r + 1 for r, i in enumerate(np.argsort(-bm, kind="stable"))}
        sem_rank = {i: r + 1 for r, i in enumerate(np.argsort(-sem, kind="stable"))}
        rrf = {i: 1.0 / (RRF_K + bm_rank[i]) + 1.0 / (RRF_K + sem_rank[i]) for i in range(len(self.docs))}
        ranked = sorted((i for i in rrf if allowed is None or i in allowed), key=lambda i: (-rrf[i], i))
        fused_rank = {i: r + 1 for r, i in enumerate(ranked)}
        second: dict[int, dict] = {}
        if rerank:
            top = 2.0 / (RRF_K + 1)
            rows = rerank.order(query, ranked, {i: v / top for i, v in rrf.items()})
            second = {i: {"rerank_score": round(score, 4), "signals": {n: round(v, 3) for n, v in sig.items()}}
                      for i, score, sig in rows}
            ranked = [i for i, _, _ in rows] + ranked[len(rows):]
        order = ranked[:k]
        if capture.active():
            self._capture(query, k, ranked, bm, sem, bm_rank, sem_rank, rrf, fused_rank, second)
        out = []
        for i in order:
            d = self.docs[i]
            out.append({
                "doc_id": d["doc_id"], "title": d["title"],
                "snippet": d["text"][:220] + ("…" if len(d["text"]) > 220 else ""),
                "text": d["text"],
                "bm25_rank": int(bm_rank[i]), "semantic_rank": int(sem_rank[i]),
                "bm25_score": round(float(bm[i]), 4), "semantic_score": round(float(sem[i]), 4),
                "rrf_score": round(float(rrf[i]), 6), "fused_rank": fused_rank[i], **second.get(i, {}),
            })
        return out

    def _capture(self, query: str, k: int, ranked: list, bm, sem, bm_rank: dict, sem_rank: dict, rrf: dict,
                 fused_rank: dict, second: dict) -> None:
        """Every number behind the ranking: the chosen documents and the next six that missed the cut."""
        b = self.bm25
        words = list(dict.fromkeys(_tok(query)))
        repeats = {w: _tok(query).count(w) for w in words}
        candidates = []
        for pos, i in enumerate(ranked[:k + 6]):
            length, terms = int(b.doc_len[i]), []
            for w in words:
                n = b.doc_freqs[i].get(w, 0)
                if not n:
                    continue
                idf = b.idf.get(w, 0.0)
                one = idf * n * (b.k1 + 1) / (n + b.k1 * (1 - b.b + b.b * length / b.avgdl))
                terms.append({"word": w, "count": int(n), "idf": round(float(idf), 4),
                              "score": round(float(one) * repeats[w], 4)})
            candidates.append({
                "rank": pos + 1, "chosen": pos < k, "id": self.docs[i]["doc_id"], "title": self.docs[i]["title"],
                "words": length, "bm25": round(float(bm[i]), 4), "bm25_rank": int(bm_rank[i]),
                "cosine": round(float(sem[i]), 4), "semantic_rank": int(sem_rank[i]), "rrf": round(float(rrf[i]), 6),
                "fused_rank": fused_rank[i], **second.get(i, {}),
                "terms": sorted(terms, key=lambda t: -t["score"])})
        row = self.tfidf.transform([query])
        names = self.tfidf.get_feature_names_out()
        weights = sorted(((names[j], round(float(v), 4)) for j, v in zip(row.indices, row.data)), key=lambda x: -x[1])
        capture.record("search", query=query, k=k, reranked=len(second), searched=len(self.docs), rrf_k=RRF_K, bm25_k1=b.k1, bm25_b=b.b,
                       average_words=round(float(b.avgdl), 1), dimensions=int(self.svd.n_components),
                       query_words=[{"word": w, "times": repeats[w], "documents": sum(w in d for d in b.doc_freqs),
                                     "idf": round(float(b.idf.get(w, 0.0)), 4)} for w in words],
                       query_terms=[{"term": t, "weight": w} for t, w in weights[:20]], candidates=candidates)


@lru_cache(maxsize=1)
def index() -> HybridIndex:
    return HybridIndex(SOPS)


def search(query: str, k: int = 5) -> list[dict]:
    return index().search(query, max(1, min(k, len(SOPS))))


SOP_IDS = {d["doc_id"] for d in SOPS}
