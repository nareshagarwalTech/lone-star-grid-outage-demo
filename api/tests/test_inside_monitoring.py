"""Inside the System, the layer "Drift and monitoring": the saved replay is the app's own check, and the words fit the numbers."""
import re

import numpy as np
import pytest

from domain import db, drift, hub, model
from domain.assistant import REPO
from domain.features import FEATURE_NAMES
from inside import monitoring, monitoring_experiments as replayed

pytestmark = pytest.mark.usefixtures("seeded")


@pytest.fixture(scope="module")
def saved():
    return monitoring.overview()["saved"]


@pytest.fixture(scope="module")
def ordinary(saved):
    return [d for d in saved["days"] if not d["storm"]]


@pytest.fixture(scope="module")
def faulty(saved, ordinary):
    return [d for d in ordinary if d["day"] >= saved["fault_day"]]


def test_the_saved_replay_belongs_to_this_data_and_model(saved):
    """If this fails, run `python -m inside.monitoring_experiments` in api/ and read the words around the numbers again."""
    assert monitoring.overview()["saved_fits"]
    h, base, art = hub.HistoryMatrices(), replayed.table(), model.load()
    chance = lambda f: model.chance(art, f[FEATURE_NAMES].astype(float))  # noqa: E731
    then = chance(drift._weighted_sample(base, drift.KS_SAMPLE))
    for kept in (saved["days"][0], saved["days"][-1], next(d for d in saved["days"] if d["storm"])):
        t = next(i for i in range(600, replayed.LAST) if replayed.day(i) == kept["day"])
        p = chance(replayed.frame(h, t))
        assert (kept["score"], kept["expected"]) == pytest.approx((drift.psi(then, p), p.sum()), abs=0.06)
        assert kept["real"] == h.label_72h(t).sum()


def test_a_planted_fault_starts_on_its_day_and_leaves_the_history_alone():
    h = hub.HistoryMatrices()
    before = h.out.copy()
    cable = replayed.with_bad_cable(h, 42)
    assert np.array_equal(h.out, before) and np.array_equal(cable.out[:, :replayed.FAULT_DAY], before[:, :replayed.FAULT_DAY])
    more = (cable.out - before).sum(axis=1)
    assert more[h.seg.is_overhead.values == 0].sum() > 50 and not more[h.seg.is_overhead.values == 1].any()


def test_what_the_page_says_about_the_replay(saved, ordinary, faulty):
    mean = lambda rows, k: float(np.mean([d[k] for d in rows]))  # noqa: E731
    storm = [d for d in saved["days"] if d["storm"]]
    # The app's rule: no false alarm on an ordinary day, the wind fault found only after weeks, the cable never.
    assert max(d["score"] for d in ordinary) < drift.PSI_RED and max(d["cable_score"] for d in faulty) < drift.PSI_RED
    late = [i for i, d in enumerate(faulty) if d["km_score"] > drift.PSI_RED]
    assert late[0] > 20 and len(late) < 10
    assert all(d["cable_calm_facts"] == d["calm_facts"] for d in faulty) and all(d["facts"] > 0 for d in ordinary)
    # With one table: twice too many on ordinary days. With two: close. In the storm still too few.
    assert 1.8 < mean(ordinary, "expected_one_table") / mean(ordinary, "real") < 2.4 and mean(storm, "expected") < mean(storm, "real")
    assert 0.9 < mean(ordinary, "expected") / mean(ordinary, "real") < 1.1 and abs(mean(storm, "expected") / mean(storm, "expected_one_table") - 1) < 0.01
    assert mean(saved["days"], "expected_one_table") / mean(saved["days"], "real") < 1.4
    page = (REPO / "web/components/inside/monitoring/Outcomes.tsx").read_text(encoding="utf-8")
    assert f"const BLEND = [{model.BLEND[0]:.0f}, {model.BLEND[1]:.0f}];" in page
    # What shows each fault.
    assert max(d["wind"] for d in ordinary) < 1.2 < min(d["km_wind"] for d in faulty) and mean(faulty, "flagged") < 1 and mean(faulty, "km_flagged") > 10
    assert mean(faulty, "cable_expected") < 0.75 * mean(faulty, "cable_real")  # the total shows the cable now, and before it did not
    assert mean(faulty, "cable_real_under") > 5 * mean(faulty, "cable_expected_under")


def test_what_the_page_says_about_yardsticks_waiting_and_repairs(saved):
    first, second = saved["yardsticks"]["facts"][:2]
    assert first["id"] == "feeder_outage_rate_12m" and first["full"] < first["all"] / 5 and second["full"] > drift.PSI_RED
    lightning = next(m for m in saved["yardsticks"]["months"] if m["month"] == 11 and "lightning" in m["id"])
    assert lightning["same_month"] < drift.PSI_AMBER < drift.PSI_RED < lightning["all_year"]
    w = saved["waiting"]
    assert w["known"][2]["hours"] == 24 and w["known"][2]["lines"] < w["expected"] < w["real"] == w["known"][-1]["lines"]
    r = {m["id"]: m for m in saved["repair"]["models"]}
    assert max(r[k]["expected_under"] for k in ("keep", "recalibrate", "app_way", "all_days")) < 2 < 4 < r["recent"]["expected_under"]
    assert r["recent"]["storm_hits"] < r["keep"]["storm_hits"] / 2 and saved["repair"]["trees_learned_until"] < saved["repair"]["fault_from"]
    assert not saved["repair"]["gate"]["passed"]
    assert abs(saved["ages"][1]["storm"] - saved["ages"][-1]["storm"]) < 0.01
    assert max(c["largest"] for c in saved["chance"] if c["lines"] >= 1200) < drift.PSI_AMBER < saved["chance"][0]["largest"]


def test_route_and_words(client):
    runs = db.scalar("SELECT COUNT(*) FROM meta.model_runs")
    d = client.get("/api/inside/monitoring").json()
    assert (d["watch"], d["act"]) == (drift.PSI_AMBER, drift.PSI_RED) and d["claude"]["tested"].startswith("claude-")
    assert db.scalar("SELECT COUNT(*) FROM meta.model_runs") == runs
    steps = re.findall(r'\{ id: "(\w+)", label:', (REPO / "web/components/inside/Monitoring.tsx").read_text(encoding="utf-8"))
    notes = (REPO / "web/components/inside/monitoring/notes.ts").read_text(encoding="utf-8")
    assert len(steps) == 12 and all(f"\n    {s}: {{\n" in notes for s in steps)
    assert '{ id: "monitoring", label:' in (REPO / "web/lib/inside.ts").read_text(encoding="utf-8")
