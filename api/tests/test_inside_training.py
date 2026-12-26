"""Inside the System, the layer "Model training": every value on the page is the app's own, or worked out the way the app does it."""
import re

import lightgbm as lgb
import numpy as np
import pytest

from domain import db, drift, model
from domain.assistant import REPO
from domain.features import FEATURE_NAMES
from inside import training, training_experiments

pytestmark = pytest.mark.usefixtures("seeded")


def test_the_counts_add_up_to_the_training_table():
    d = training.overview()
    c = d["counts"]
    assert c["learned"] + c["held"] == c["storm_rows"] + c["quiet_rows"] == c["rows"] == d["run"]["rows"]
    assert d["settings"]["scale_pos_weight"] == round((c["learned"] - c["learned_yes"]) / c["learned_yes"], 3)
    assert sum(x["rows"] for x in d["days"]) == c["rows"] and c["last_learned"] + 3 <= d["cut"]
    assert "obs_wind_gust_mph" in d["guard"]


def test_the_page_names_every_fact_without_history():
    assert set(training.overview()["fixed_values"].values()) == {1}


@pytest.mark.parametrize("outage", [True, False])
def test_a_row_worked_out_again_is_the_stored_row(outage):
    for line in (training.EXAMPLE, "SEG-0001", "SEG-0999"):
        d = training.row(line, outage)
        if d:
            assert [f["again"] for f in d["facts"]] == [f["stored"] for f in d["facts"]], d
            assert d["label"] == d["label_again"] == int(outage)
    assert training.row("SEG-9999", outage) is None


def test_boosting_by_hand_is_what_lightgbm_does():
    h, rows = training.hand(), training._hand_rows()
    params = {"objective": "binary", "num_leaves": 2, "learning_rate": h["rate"], "lambda_l2": h["lambda"], "min_data_in_leaf": 1, "min_sum_hessian_in_leaf": 0,
              "min_data_in_bin": 1, "feature_pre_filter": False, "deterministic": True, "force_row_wise": True, "num_threads": 1, "verbose": -1}
    X = rows[training.HAND_FACTS].astype(float)
    booster = lgb.train(params, lgb.Dataset(X, rows.label), num_boost_round=len(h["rounds"]))
    for n, r in enumerate(h["rounds"], 1):
        assert np.allclose(booster.predict(X, num_iteration=n), [x["chance_after"] for x in r["rows"]], atol=1e-5), n
        tree = booster.dump_model(start_iteration=n - 1, num_iteration=1)["tree_info"][0]["tree_structure"]
        assert training.HAND_FACTS[tree["split_feature"]] == r["winner"]
        assert tree["split_gain"] == pytest.approx(max(t["gain"] for t in r["tried"]), rel=1e-4)


def test_training_a_small_model_leaves_the_app_alone():
    before = model.active_run_id(), db.scalar("SELECT COUNT(*) FROM meta.model_runs"), sorted(p.name for p in db.MODELS_DIR.iterdir())
    a, b = training.small(0.3, 31), training.small(0.3, 31)
    assert a["curve"] == b["curve"] and len(a["curve"]) == training.SMALL_TREES
    assert a["curve"][-1]["learned"] > 0.95 > a["curve"][-1]["held_back"]  # the page says large steps learn the rows by heart
    assert before == (model.active_run_id(), db.scalar("SELECT COUNT(*) FROM meta.model_runs"), sorted(p.name for p in db.MODELS_DIR.iterdir()))


def test_held_back_results_match_the_models_own_record():
    run = model.run_detail(model.active_run_id())
    for shown, kept in zip(training.thresholds()["points"], run["threshold_curve"]):
        assert (shown["at"], shown["precision"], shown["recall"]) == (kept["threshold"], round(kept["precision"], 4), round(kept["recall"], 4))
    days = training.ranking()["days"]
    assert np.mean([sum(d["raw"]) / 96 for d in days]) == pytest.approx(run["champion_metrics"]["precision_at_capacity"], abs=0.005)
    d = training.calibration()
    assert sum(g["rows"] for g in d["groups"]) == run["champion_metrics"]["n_val"] and d["brier"] < d["brier_base"] < d["brier_raw"]
    assert all(a["p"] <= b["p"] for a, b in zip(d["curve"], d["curve"][1:]))


def test_reasons_add_up_and_drift_uses_the_apps_formula():
    for day in ("normal", "alpha"):
        d = training.reasons(training.EXAMPLE, day)
        assert d["sum"] == pytest.approx(d["total"], abs=1e-3) and len(d["facts"]) == len(FEATURE_NAMES)
    for fact in FEATURE_NAMES:
        d = training.shift(fact, "normal")
        assert sum(b["adds"] for b in d["bins"]) == pytest.approx(d["psi"], abs=2e-3), fact
        assert (d["watch"], d["act"]) == (drift.PSI_AMBER, drift.PSI_RED)


def test_saved_results_belong_to_this_table_and_model():
    """If this fails, run `python -m inside.training_experiments` in api/ and read the words around the numbers again."""
    d = training.overview()
    s = d["saved"]
    assert d["saved_fits"]
    kept = d["results"]["trees"]["pr_auc"]
    for value in (s["settings"][0]["held_back"], s["curve"][-1]["held_back"], s["cheating"][0]["held_back"], s["rivals"][0]["held_back"], s["luck"]["seeds"][0]["held_back"]):
        assert value == pytest.approx(kept, abs=2e-3)
    assert s["settings"][0]["storms"] == pytest.approx([x["pr_auc"] for x in d["storms"]], abs=2e-3)
    assert s["curve"][-1]["trees"] == d["settings"]["n_estimators"]


def test_what_the_page_says_about_the_saved_results():
    s = training.SAVED
    by = {x["id"]: x for x in s["settings"]}
    cheat = {x["id"]: x["held_back"] for x in s["cheating"]}
    rival = {x["id"]: x for x in s["rivals"]}
    assert cheat["past_only"] < cheat["same_days"] and cheat["honest"] < cheat["gasps_after"] > 0.95
    assert by["leaves_7"]["storm_mean"] == max(x["storm_mean"] for x in s["settings"]) and by["leaves_7"]["held_back"] > by["as_used"]["held_back"]
    assert by["row_weights"]["held_back"] > by["as_used"]["held_back"] and by["row_weights"]["storm_mean"] < by["as_used"]["storm_mean"]
    assert rival["trees"]["held_back"] - rival["logistic"]["held_back"] > 0.05 and abs(rival["trees"]["within_day"] - rival["logistic"]["within_day"]) < 0.02
    late = [x["storm_mean"] for x in s["curve"] if x["trees"] >= 150]
    assert max(late) - min(late) < 0.005 and s["luck"]["same_seed_identical"]


def test_routes_and_words(client):
    get = lambda path: client.get(f"/api/inside/training{path}")  # noqa: E731
    for path in ("", "/row?outage=true&segment=SEG-0702", "/hand", "/small", "/small?rate=0.3&leaves=4", "/calibration", "/ranking", "/thresholds", "/reasons?segment=SEG-0702&day=alpha", "/shift?fact=canopy_density"):
        assert get(path).status_code == 200, path
    assert [get(p).status_code for p in ("/small?rate=5", "/small?leaves=5000", "/shift?fact=1;DROP", "/row?outage=true&segment=x", "/reasons?segment=SEG-9999")] == [422, 422, 422, 422, 404]
    words = (REPO / "web/lib/insideTraining.ts").read_text(encoding="utf-8")
    assert set(re.findall(r'\{ id: "(\w+)", name:', words)) == set(training.overview()["settings"])
    assert {x["id"] for x in training.SAVED["settings"]} == set(re.findall(r'(\w+): "', words.split("TRIED")[1]))
    steps = re.findall(r'\{ id: "(\w+)", label:', (REPO / "web/components/inside/Training.tsx").read_text(encoding="utf-8"))
    notes = (REPO / "web/components/inside/training/notes.ts").read_text(encoding="utf-8")
    assert len(steps) == 17 and all(f"\n    {s}: {{\n" in notes for s in steps)
    assert training_experiments.CURVE[-1] == 350
