"""Seeded synthetic data generators (Bronze payloads only).

All randomness flows from ``np.random.default_rng(seed)``. The latent risk
process (frailty, stress, hazard weights) lives only inside this module and is
never persisted, exposed via API, or shown in the UI. Only observable
artifacts (assets, SCADA, AMI, OMS, weather, vegetation, patrols, forecasts)
are emitted as Bronze tables.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

import numpy as np
import pandas as pd

from .topology import N_SEGMENTS, ZONES, build_topology

START_DATE = date(2024, 12, 1)
N_DAYS = 730  # 2024-12-01 .. 2026-11-30
AS_OF_DATE = START_DATE + timedelta(days=N_DAYS)  # 2026-12-01 ("today")
ZONE_NAMES = [z[0] for z in ZONES]
N_ZONES = len(ZONES)

HISTORICAL_STORMS = [
    # storm_id, name, start day offset, n_days, kind, zone factors
    ("H1", "Spring Squall Line (May 2025)", (date(2025, 5, 14) - START_DATE).days, 2, "squall",
     [0.85, 0.70, 0.65, 1.0, 0.85, 0.60, 1.0, 1.0]),
    ("H2", "Tropical Rain Event (Aug 2025)", (date(2025, 8, 20) - START_DATE).days, 3, "tropical_rain",
     [0.90, 0.85, 0.80, 1.0, 0.90, 0.80, 1.0, 1.0]),
    ("H3", "Gulf Tropical System (Sep 2026)", (date(2026, 9, 10) - START_DATE).days, 3, "tropical",
     [0.80, 0.65, 0.60, 0.95, 0.80, 0.55, 1.0, 1.0]),
]

SCENARIOS = {
    "normal": {"name": "Normal Day (Dec climatology)", "kind": "normal"},
    "alpha": {"name": "Storm Alpha — Gulf squall line", "kind": "squall"},
    "bravo": {"name": "Storm Bravo — slow tropical rain", "kind": "tropical_rain"},
    "charlie": {"name": "Storm Charlie — dry cold front / high wind", "kind": "front"},
}
# Scenario zone-level intensity factors (order = ZONES)
SCENARIO_FACTORS = {
    "alpha": [0.80, 0.62, 0.55, 1.00, 0.78, 0.50, 1.00, 1.00],
    "bravo": [0.90, 0.85, 0.80, 1.00, 0.90, 0.80, 1.00, 1.00],
    "charlie": [1.00, 1.00, 0.95, 0.55, 0.75, 1.00, 0.55, 0.50],
}
ALPHA_INTENSITY = 0.88

RAW_CAUSE_VARIANTS = {
    "VEGETATION": ["VEGETATION", "Veg", "TREE CONTACT", "tree"],
    "LIGHTNING": ["LIGHTNING", "Lightning", "LTNG"],
    "EQUIPMENT": ["EQUIPMENT", "Equip Failure", "EQUIP"],
    "ANIMAL": ["ANIMAL", "Squirrel", "animal contact"],
    "VEHICLE": ["VEHICLE", "Car-Pole", "MVA"],
    "UNKNOWN": ["UNKNOWN", "", "UNK"],
}


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


def _day_ts(d: int, hours: np.ndarray | float) -> pd.Timestamp:
    return pd.Timestamp(START_DATE) + pd.to_timedelta(d, unit="D") + pd.to_timedelta(hours, unit="h")


def _weather(rng: np.random.Generator) -> dict[str, np.ndarray]:
    days = np.arange(N_DAYS + 3)  # +3 so forecasts for the last days exist
    dates = pd.to_datetime(START_DATE) + pd.to_timedelta(days, unit="D")
    doy = dates.dayofyear.values
    month = dates.month.values
    nd = len(days)
    spring = np.exp(-((doy - 120) ** 2) / (2 * 35**2))
    summer = ((month >= 6) & (month <= 9)).astype(float)
    common = rng.normal(0, 3.0, nd)[:, None]
    gust = 17 + 6 * spring[:, None] + common + rng.normal(0, 2.5, (nd, N_ZONES))
    thunder = rng.random((nd, N_ZONES)) < (0.05 + 0.12 * summer + 0.08 * spring)[:, None]
    gust = gust + thunder * rng.uniform(6, 16, (nd, N_ZONES))
    rain = (rng.random((nd, N_ZONES)) < 0.24) * rng.gamma(1.2, 7.0, (nd, N_ZONES))
    rain = rain + thunder * rng.gamma(2.0, 8.0, (nd, N_ZONES))
    lightning = thunder * rng.gamma(1.6, 1.2, (nd, N_ZONES))
    temp = 70 + 16 * np.sin(2 * np.pi * (doy - 110) / 365)[:, None] + rng.normal(0, 4, (nd, N_ZONES))
    storm_id = np.full((nd, N_ZONES), "", dtype=object)

    for sid, _name, d0, n, kind, factors in HISTORICAL_STORMS:
        f = np.array(factors)
        for k in range(n):
            d = d0 + k
            peak = 1.0 if k == n // 2 else 0.8
            if kind == "squall":
                gust[d] = 30 + 42 * f * peak + rng.normal(0, 2, N_ZONES)
                lightning[d] = 11 * f * peak + rng.uniform(0, 1.5, N_ZONES)
                rain[d] = 45 * f * peak + rng.uniform(0, 8, N_ZONES)
            elif kind == "tropical_rain":
                gust[d] = 30 + 22 * f * peak + rng.normal(0, 2, N_ZONES)
                lightning[d] = 2.5 * f + rng.uniform(0, 0.8, N_ZONES)
                rain[d] = 85 * f * peak + rng.uniform(0, 15, N_ZONES)
            else:  # tropical
                gust[d] = 30 + 38 * f * peak + rng.normal(0, 2, N_ZONES)
                lightning[d] = 5 * f * peak + rng.uniform(0, 1, N_ZONES)
                rain[d] = 70 * f * peak + rng.uniform(0, 10, N_ZONES)
            storm_id[d, :] = sid

    gust = np.clip(gust, 4, 95)
    soil = np.zeros((nd, N_ZONES))
    s = np.full(N_ZONES, 0.40)
    for d in range(nd):
        s = np.clip(0.88 * s + 0.0075 * rain[d] + 0.02, 0, 1)
        soil[d] = s

    # 72h forecasts issued at each day t (skillful but noisy view of t..t+2)
    fg = np.zeros((N_DAYS, N_ZONES))
    fr = np.zeros((N_DAYS, N_ZONES))
    fl = np.zeros((N_DAYS, N_ZONES))
    for d in range(N_DAYS):
        fg[d] = gust[d:d + 3].max(axis=0)
        fr[d] = rain[d:d + 3].sum(axis=0)
        fl[d] = lightning[d:d + 3].max(axis=0)
    fg = np.clip(fg + rng.normal(0, 2.5, fg.shape), 4, 99)
    fr = np.clip(fr * (1 + rng.normal(0, 0.15, fr.shape)), 0, None)
    fl = np.clip(fl * (1 + rng.normal(0, 0.2, fl.shape)), 0, None)

    return {
        "gust": gust[:N_DAYS], "rain": rain[:N_DAYS], "lightning": lightning[:N_DAYS],
        "soil": soil[:N_DAYS], "temp": temp[:N_DAYS], "storm_id": storm_id[:N_DAYS],
        "fcst_gust": fg, "fcst_rain": fr, "fcst_lightning": fl,
    }


def _scenarios(rng: np.random.Generator) -> pd.DataFrame:
    rows = []
    hours = np.arange(72)
    for sid, meta in SCENARIOS.items():
        for zi, zone in enumerate(ZONE_NAMES):
            if sid == "normal":
                peak_g, tot_r, peak_l, center, width = 21 + rng.normal(0, 1.5), 3.5, 0.1, 30, 30
            else:
                f = SCENARIO_FACTORS[sid][zi]
                if sid == "alpha":
                    peak_g = 30 + 40 * f * ALPHA_INTENSITY
                    tot_r, peak_l, center, width = 55 * f, 11 * f, 28, 8
                elif sid == "bravo":
                    peak_g, tot_r, peak_l, center, width = 30 + 21 * f, 230 * f, 2.2 * f, 36, 22
                else:
                    peak_g, tot_r, peak_l, center, width = 30 + 37 * f, 2.0, 0.3, 20, 10
            shape = np.exp(-((hours - center) ** 2) / (2 * width**2))
            g = 12 + (peak_g - 12) * shape + rng.normal(0, 0.6, 72)
            r = tot_r * shape / shape.sum()
            lt = peak_l * shape
            for h in hours:
                rows.append({
                    "scenario_id": sid, "scenario_name": meta["name"], "zone": zone,
                    "hour": int(h), "wind_gust_mph": float(round(g[h], 2)),
                    "rain_mm": float(round(r[h], 3)), "lightning_density": float(round(lt[h], 3)),
                })
    return pd.DataFrame(rows)


def generate(seed: int = 42) -> tuple[dict[str, pd.DataFrame], dict[str, int]]:
    rng = np.random.default_rng(seed)
    topo = build_topology(rng)
    n = N_SEGMENTS
    zone_idx = topo["zone"].map({z: i for i, z in enumerate(ZONE_NAMES)}).values

    # ---- Asset registry -------------------------------------------------
    zone_age_bias = np.array([8, -4, -6, 2, 4, -2, 6, 0])[zone_idx]
    age = np.clip(rng.gamma(3.0, 6.5, n) + zone_age_bias, 1, 45).round()
    install_year = (AS_OF_DATE.year - age).astype(int)
    p_oh = np.array([0.85, 0.65, 0.70, 0.60, 0.70, 0.75, 0.85, 0.75])[zone_idx]
    is_overhead = (rng.random(n) < p_oh).astype(int)
    condition = np.clip(np.round(1 + 4 * np.clip(age / 45 + rng.normal(0, 0.18, n), 0, 1)), 1, 5).astype(int)
    loading = np.clip(rng.normal(66, 14, n), 30, 110).round(1)
    customers = rng.integers(30, 281, n)
    conductor = np.where(
        is_overhead == 1, rng.choice(["336 AAC", "1/0 ACSR", "4/0 ACSR", "477 AAC"], n),
        rng.choice(["750 AL XLPE", "1/0 AL XLPE"], n),
    )
    asset_type = np.where(is_overhead == 1, "OH_PRIMARY", "UG_PRIMARY")
    canopy_bias = np.array([0.15, 0.25, 0.0, 0.05, 0.12, 0.30, 0.05, 0.0])[zone_idx]
    canopy = np.clip(rng.beta(2.0, 2.6, n) + canopy_bias, 0.02, 0.98).round(3)
    trim_cycle = rng.choice([3, 4, 5], n)
    frailty = rng.normal(0, 0.5, n)  # latent, never emitted
    cov_base = np.where(rng.random(n) < 0.08, rng.uniform(0.5, 0.75, n), rng.beta(30, 1.3, n))

    # ---- Vegetation trims ----------------------------------------------
    last_trim0 = -(rng.uniform(0.2, trim_cycle + 3.0) * 365).astype(int)  # day index (negative = before window)
    next_trim = last_trim0 + (trim_cycle * 365 * rng.uniform(0.85, 1.7, n)).astype(int)
    trims_in_window = (next_trim > 0) & (next_trim < N_DAYS)

    # ---- Patrol history -------------------------------------------------
    patrol_days: list[list[int]] = []
    for i in range(n):
        d = -int(rng.uniform(0, 600))
        seq = [d]
        while True:
            d += int(rng.uniform(150, 520))
            if d >= N_DAYS:
                break
            seq.append(d)
        patrol_days.append(seq)
    patrol_mask = np.zeros((n, N_DAYS), dtype=bool)
    last_patrol_before = np.array([s[0] for s in patrol_days])
    for i, seq in enumerate(patrol_days):
        for d in seq:
            if 0 <= d < N_DAYS:
                patrol_mask[i, d] = True

    # ---- New feeds (fv2): separate RNG stream keeps the legacy draws identical ----
    rng2 = np.random.default_rng(seed + 7919)
    oh_mask = is_overhead == 1
    base_clear = np.clip(rng2.normal(14.5, 3.0, n) - 6.0 * canopy, 4.0, 22.0)
    clear_growth = rng2.uniform(1.0, 2.6, n) * (0.5 + canopy)  # ft of regrowth per year since trim
    pole_strength_now = np.clip(rng2.normal(101 - 1.15 * age, 9.0), 35, 100)  # % remaining at AS_OF
    weak_pole = np.where(oh_mask, np.clip((72 - pole_strength_now) / 25.0, 0, 1.3), 0.0)
    feeders = np.array(sorted(topo.feeder_id.unique()))
    sensor_feeders = set(rng2.choice(feeders, size=int(round(0.55 * len(feeders))), replace=False))
    has_sensor = topo.feeder_id.isin(sensor_feeders).values
    sensor_install_day = np.where(has_sensor, rng2.integers(-400, 120, n), 10_000)  # some go live inside the window

    W = _weather(rng)
    gust = W["gust"][:, zone_idx].T  # (n, days)
    rain = W["rain"][:, zone_idx].T
    ltg = W["lightning"][:, zone_idx].T
    soil = W["soil"][:, zone_idx].T

    # ---- Latent daily simulation ---------------------------------------
    stress = np.zeros(n)
    episode = np.zeros(n)
    mom_counts = np.zeros((n, N_DAYS), dtype=np.int16)
    outage = np.zeros((n, N_DAYS), dtype=bool)
    days_since_patrol = -last_patrol_before.astype(float)
    trim_last = last_trim0.astype(float)
    oh = is_overhead.astype(float)
    prev_mom = np.zeros(n)
    incipient = np.zeros(n)
    sensor_counts = np.zeros((n, N_DAYS), dtype=np.int16)
    for d in range(N_DAYS):
        pm = patrol_mask[:, d]
        days_since_patrol = np.where(pm, 0, days_since_patrol + 1)
        stress = 0.97 * stress + rng.normal(0, 0.10, n)
        start_ep = rng.random(n) < (0.0012 * np.exp(0.25 * (condition - 3)))
        episode = np.where(start_ep, 1.6, episode * 0.965)
        stress = np.where(pm, np.minimum(stress, 0), stress)
        episode = np.where(pm, 0, episode)
        s_pos = np.clip(stress, 0, None) + episode
        trim_last = np.where(trims_in_window & (next_trim == d), d, trim_last)
        yrs_trim = (d - trim_last) / 365.0
        overdue = np.clip(yrs_trim - trim_cycle, 0, None)
        g_ex = np.clip(gust[:, d] - 32, 0, None)
        # Incipient defects (seen only by line sensors), LiDAR clearance, weak poles
        start_inc = rng2.random(n) < 0.0007 * np.exp(0.2 * (condition - 3))
        incipient = np.where(start_inc, 1.0, incipient * 0.975)
        incipient = np.where(pm, 0, incipient)
        live_sensor = sensor_install_day <= d
        sensor_counts[:, d] = rng2.poisson(live_sensor * (0.008 + 0.9 * incipient))
        clr = np.clip(base_clear - clear_growth * yrs_trim, 0, None)
        encroach = oh * np.clip(1 - clr / 8.0, 0, 1)

        lam = np.exp(-3.7 + 0.9 * canopy * oh + 0.22 * (condition - 3) + 0.5 * frailty + 0.9 * s_pos
                     + 0.04 * g_ex + 0.12 * ltg[:, d] * oh)
        m = rng.poisson(lam)
        mom_counts[:, d] = m

        weather_o = (oh * (0.092 * g_ex) * (0.55 + canopy) + (1 - oh) * 0.04 * g_ex
                     + 0.020 * rain[:, d] * soil[:, d] + 0.16 * ltg[:, d] * oh)
        logit = (-8.15 + 0.022 * age + 0.30 * (condition - 3) + 0.80 * canopy * oh + 0.32 * overdue * oh
                 + 0.55 * frailty + 0.75 * s_pos + 0.7 * (prev_mom > 0)
                 - 0.45 * (days_since_patrol < 60) + weather_o
                 + 2.2 * incipient + encroach * (0.5 + 0.06 * g_ex) + weak_pole * (0.35 + 0.05 * g_ex))
        outage[:, d] = rng.random(n) < _sigmoid(logit)
        prev_mom = m

    # ---- Bronze: assets / vegetation / patrols -------------------------
    now_ingest = pd.Timestamp(AS_OF_DATE) - pd.Timedelta(hours=6)
    assets = topo.copy()
    assets["install_year"] = install_year
    assets["asset_type"] = asset_type
    assets["condition_score"] = condition
    assets["is_overhead"] = is_overhead
    assets["conductor_type"] = conductor
    assets["loading_pct"] = loading
    assets["customers"] = customers
    assets["n_reclosers"] = rng.integers(0, 3, n)
    assets["n_switches"] = rng.integers(0, 4, n)
    assets["n_transformers"] = np.maximum(1, (customers / 12).astype(int) + rng.integers(-2, 3, n))
    assets["ingested_at"] = now_ingest
    assets["source_system"] = "GIS_EAM"

    veg_rows = []
    for i in range(n):
        base = {
            "segment_id": topo.segment_id.iat[i], "canopy_density": float(canopy[i]),
            "trim_cycle_years": int(trim_cycle[i]), "corridor_distance_ft": round(float(rng.uniform(6, 18)), 1),
        }
        veg_rows.append({**base, "trim_date": pd.Timestamp(START_DATE) + pd.Timedelta(days=int(last_trim0[i]))})
        if trims_in_window[i]:
            veg_rows.append({**base, "trim_date": pd.Timestamp(START_DATE) + pd.Timedelta(days=int(next_trim[i]))})
    veg = pd.DataFrame(veg_rows)
    veg["ingested_at"] = now_ingest
    veg["source_system"] = "VEG_MGMT"

    pat_rows = [
        {"segment_id": topo.segment_id.iat[i], "patrol_date": pd.Timestamp(START_DATE) + pd.Timedelta(days=int(d)),
         "result": "CLEAN"}
        for i, seq in enumerate(patrol_days) for d in seq
    ]
    patrols = pd.DataFrame(pat_rows)
    patrols["ingested_at"] = now_ingest
    patrols["source_system"] = "FIELD_WORK"

    seg_ids = topo.segment_id.values

    # ---- Bronze: SCADA events ------------------------------------------
    si, di = np.nonzero(mom_counts)
    reps = mom_counts[si, di]
    si, di = np.repeat(si, reps), np.repeat(di, reps)
    hrs = rng.uniform(0, 24, len(si))
    scada = pd.DataFrame({
        "segment_id": seg_ids[si],
        "event_ts": pd.Timestamp(START_DATE) + pd.to_timedelta(di, unit="D") + pd.to_timedelta(hrs, unit="h"),
        "event_type": "MOMENTARY",
        "duration_s": rng.uniform(1, 290, len(si)).round(1),
        "voltage_pu": rng.uniform(0.0, 0.3, len(si)).round(3),
    })
    n_dips = int(len(scada) * 0.35)
    di2 = rng.integers(0, N_DAYS, n_dips)
    si2 = rng.integers(0, n, n_dips)
    dips = pd.DataFrame({
        "segment_id": seg_ids[si2],
        "event_ts": pd.Timestamp(START_DATE) + pd.to_timedelta(di2, unit="D") + pd.to_timedelta(rng.uniform(0, 24, n_dips), unit="h"),
        "event_type": rng.choice(["VOLTAGE_DIP", "RECLOSER_OP"], n_dips, p=[0.7, 0.3]),
        "duration_s": rng.uniform(0.1, 5, n_dips).round(2),
        "voltage_pu": rng.uniform(0.6, 0.9, n_dips).round(3),
    })
    scada = pd.concat([scada, dips], ignore_index=True).sort_values("event_ts", kind="stable").reset_index(drop=True)
    scada.insert(0, "event_id", [f"EV-{k:07d}" for k in range(len(scada))])
    bad_scada = scada.sample(8, random_state=int(rng.integers(1e9))).copy()
    bad_scada["segment_id"] = [f"SEG-9{k:03d}" for k in range(8)]
    bad_scada["event_id"] = [f"EV-X{k:05d}" for k in range(8)]
    scada = pd.concat([scada, bad_scada], ignore_index=True)
    scada["fault_flag"] = scada["event_type"].eq("RECLOSER_OP")
    scada["ingested_at"] = scada["event_ts"] + pd.Timedelta(minutes=5)
    scada["source_system"] = "SCADA"

    # ---- Bronze: OMS outages -------------------------------------------
    so, do = np.nonzero(outage)
    k = len(so)
    start_h = rng.uniform(0, 24, k)
    storm_day = W["storm_id"][do, zone_idx[so]] != ""
    dur_min = np.where(storm_day, rng.lognormal(5.6, 0.6, k), rng.lognormal(4.6, 0.7, k)).clip(6, 4000).round(0)
    starts = pd.Timestamp(START_DATE) + pd.to_timedelta(do, unit="D") + pd.to_timedelta(start_h, unit="h")
    ends = starts + pd.to_timedelta(dur_min, unit="m")
    # Cause attribution (observable label, drawn from plausible mechanisms)
    causes = []
    for j in range(k):
        i, d = so[j], do[j]
        w = {
            "VEGETATION": 1.0 + 3.0 * canopy[i] * is_overhead[i] + (2.0 if storm_day[j] else 0),
            "LIGHTNING": 0.3 + 0.8 * ltg[i, d],
            "EQUIPMENT": 0.6 + 0.5 * (condition[i] - 1),
            "ANIMAL": 0.7,
            "VEHICLE": 0.3,
        }
        tot = sum(w.values())
        c = rng.choice(list(w), p=[v / tot for v in w.values()])
        if rng.random() < 0.10:
            c = "UNKNOWN"
        causes.append(c)
    raw_cause = [RAW_CAUSE_VARIANTS[c][int(rng.integers(len(RAW_CAUSE_VARIANTS[c])))] for c in causes]
    oms = pd.DataFrame({
        "outage_id": [f"OMS-{j:06d}" for j in range(k)],
        "segment_id": seg_ids[so],
        "start_ts": starts,
        "end_ts": ends,
        "customers_affected": (customers[so] * rng.uniform(0.5, 1.0, k)).astype(int),
        "cause_raw": raw_cause,
    })
    oms["ingested_at"] = oms["end_ts"] + pd.to_timedelta(rng.uniform(0.1, 6, k), unit="h")
    # Defects
    late_idx = rng.choice(k, 20, replace=False)
    oms.loc[late_idx, "ingested_at"] = oms.loc[late_idx, "end_ts"] + pd.to_timedelta(rng.uniform(5, 40, 20), unit="D")
    dups = oms.iloc[rng.choice(k, 25, replace=False)].copy()
    tmpl = oms.iloc[rng.choice(k, 35, replace=False)].copy().reset_index(drop=True)
    unk = tmpl.iloc[:15].copy()
    unk["segment_id"] = [f"SEG-9{x:03d}" for x in rng.integers(100, 999, 15)]
    unk["outage_id"] = [f"OMS-U{x:04d}" for x in range(15)]
    neg = tmpl.iloc[15:25].copy()
    neg["end_ts"] = neg["start_ts"] - pd.to_timedelta(rng.uniform(5, 120, 10), unit="m")
    neg["outage_id"] = [f"OMS-N{x:04d}" for x in range(10)]
    fut = tmpl.iloc[25:35].copy()
    fut["start_ts"] = pd.Timestamp(AS_OF_DATE) + pd.to_timedelta(rng.uniform(40, 300, 10), unit="D")
    fut["end_ts"] = fut["start_ts"] + pd.Timedelta(hours=2)
    fut["outage_id"] = [f"OMS-F{x:04d}" for x in range(10)]
    oms = pd.concat([oms, dups, unk, neg, fut], ignore_index=True)
    oms["source_system"] = "OMS"

    # ---- Bronze: AMI daily ---------------------------------------------
    last_gasp = rng.poisson(0.01, (n, N_DAYS)) + outage * rng.poisson(customers[:, None] * 0.05, (n, N_DAYS))
    blinks = rng.poisson(0.05 + customers[:, None] * 0.0015 * (1 + 2.5 * np.minimum(mom_counts, 4)))
    vexc = rng.poisson(0.05 + 0.004 * np.clip(loading - 60, 0, None))[:, None] * np.ones((1, N_DAYS), dtype=int)
    vexc = vexc + rng.poisson(0.03, (n, N_DAYS))
    cov = np.clip(cov_base[:, None] + rng.normal(0, 0.015, (n, N_DAYS)), 0.3, 1.0)
    ami = pd.DataFrame({
        "segment_id": np.repeat(seg_ids, N_DAYS),
        "read_date": np.tile(pd.date_range(START_DATE, periods=N_DAYS, freq="D").values, n),
        "last_gasp_count": last_gasp.ravel().astype(np.int32),
        "blink_count": blinks.ravel().astype(np.int32),
        "voltage_excursions": vexc.ravel().astype(np.int32),
        "ami_coverage_ratio": cov.ravel().round(4),
    })
    bad_ami_idx = rng.choice(len(ami), 12, replace=False)
    ami.loc[bad_ami_idx[:6], "ami_coverage_ratio"] = 1.42
    ami.loc[bad_ami_idx[6:], "blink_count"] = -3
    ami["ingested_at"] = pd.Timestamp(START_DATE) + pd.Timedelta(days=1)
    ami["source_system"] = "AMI_HEADEND"

    # ---- Bronze: weather + forecasts -----------------------------------
    wdates = pd.date_range(START_DATE, periods=N_DAYS, freq="D")
    wrows = {
        "zone": np.tile(ZONE_NAMES, N_DAYS),
        "obs_date": np.repeat(wdates.values, N_ZONES),
        "obs_wind_gust_mph": W["gust"].ravel().round(2),
        "obs_rain_mm": W["rain"].ravel().round(2),
        "obs_lightning_density": W["lightning"].ravel().round(3),
        "obs_soil_saturation": W["soil"].ravel().round(4),
        "obs_temp_f": W["temp"].ravel().round(1),
        "fcst_72h_max_gust_mph": W["fcst_gust"].ravel().round(2),
        "fcst_72h_rain_mm": W["fcst_rain"].ravel().round(2),
        "fcst_72h_lightning_density": W["fcst_lightning"].ravel().round(3),
        "storm_id": W["storm_id"].ravel(),
    }
    weather = pd.DataFrame(wrows)
    weather["storm_id"] = weather["storm_id"].replace("", None)
    weather["ingested_at"] = weather["obs_date"] + pd.Timedelta(days=1)
    weather["source_system"] = "WX_VENDOR"

    scen = _scenarios(rng)
    scen["ingested_at"] = now_ingest
    scen["source_system"] = "WX_VENDOR_FCST"

    storms = pd.DataFrame([
        {"storm_id": s[0], "storm_name": s[1],
         "start_date": pd.Timestamp(START_DATE) + pd.Timedelta(days=s[2]),
         "end_date": pd.Timestamp(START_DATE) + pd.Timedelta(days=s[2] + s[3] - 1)}
        for s in HISTORICAL_STORMS
    ])

    # ---- Bronze: LiDAR surveys (overhead segments, annual flights) -------
    def yrs_since_trim_at(dd: int) -> np.ndarray:
        lt = np.where(last_trim0 <= dd, last_trim0, last_trim0 - trim_cycle * 365)
        lt = np.where(trims_in_window & (next_trim <= dd), next_trim, lt)
        return (dd - lt) / 365.0

    lidar_parts = []
    for k_f, sd in enumerate([-300, 40, 405, 700]):
        clr_s = np.clip(base_clear - clear_growth * yrs_since_trim_at(sd) + rng2.normal(0, 0.6, n), 0, None)
        lidar_parts.append(pd.DataFrame({
            "flight_id": f"LIDAR-{2024 + k_f}", "segment_id": seg_ids[oh_mask],
            "survey_date": pd.Timestamp(START_DATE) + pd.Timedelta(days=sd),
            "min_clearance_ft": clr_s[oh_mask].round(2),
            "spans_encroaching": rng2.poisson(np.clip(8 - clr_s[oh_mask], 0, None) * 0.8),
        }))
    lidar = pd.concat(lidar_parts, ignore_index=True)
    bad_l = lidar.sample(6, random_state=int(rng2.integers(1e9))).copy()
    bad_l["min_clearance_ft"] = -rng2.uniform(1, 9, 6).round(2)
    lidar = pd.concat([lidar, bad_l], ignore_index=True)
    lidar["ingested_at"] = lidar["survey_date"] + pd.Timedelta(days=21)
    lidar["source_system"] = "LIDAR_VENDOR"

    # ---- Bronze: line-sensor registry + events -------------------------
    sensors = pd.DataFrame({
        "sensor_id": [f"LS-{k:05d}" for k in range(int(has_sensor.sum()))],
        "segment_id": seg_ids[has_sensor],
        "install_date": pd.Timestamp(START_DATE) + pd.to_timedelta(sensor_install_day[has_sensor], unit="D"),
    })
    sensors["ingested_at"] = now_ingest
    sensors["source_system"] = "SENSOR_PLATFORM"
    sid_of = dict(zip(sensors.segment_id, sensors.sensor_id))
    s_i, s_d = np.nonzero(sensor_counts)
    reps_s = sensor_counts[s_i, s_d]
    s_i, s_d = np.repeat(s_i, reps_s), np.repeat(s_d, reps_s)
    sev = pd.DataFrame({
        "segment_id": seg_ids[s_i],
        "event_ts": pd.Timestamp(START_DATE) + pd.to_timedelta(s_d, unit="D")
        + pd.to_timedelta(rng2.uniform(0, 24, len(s_i)), unit="h"),
        "event_type": rng2.choice(["PARTIAL_DISCHARGE", "FAULT_CURRENT_SPIKE", "INCIPIENT_ARC"], len(s_i), p=[0.5, 0.3, 0.2]),
        "magnitude": rng2.lognormal(0.5, 0.6, len(s_i)).round(3),
    }).sort_values("event_ts", kind="stable").reset_index(drop=True)
    sev.insert(0, "sensor_event_id", [f"LSE-{k:07d}" for k in range(len(sev))])
    sev.insert(1, "sensor_id", sev.segment_id.map(sid_of))
    sev = pd.concat([sev, sev.sample(7, random_state=int(rng2.integers(1e9)))], ignore_index=True)
    sev["ingested_at"] = sev["event_ts"] + pd.Timedelta(minutes=2)
    sev["source_system"] = "SENSOR_PLATFORM"

    # ---- Bronze: pole inspections (overhead only) -----------------------
    def strength_at(dd: int) -> np.ndarray:
        return np.clip(pole_strength_now + 1.15 * (N_DAYS - dd) / 365.0, 35, 100)

    p_rows = []
    prior = -rng2.integers(30, 3000, n)
    inwin = rng2.random(n) < 0.40
    win_day = rng2.integers(0, N_DAYS, n)
    for dd_arr, mask in ((prior, oh_mask), (win_day, oh_mask & inwin)):
        idx = np.nonzero(mask)[0]
        meas = np.clip(np.array([strength_at(int(dd_arr[i]))[i] for i in idx]) + rng2.normal(0, 3, len(idx)), 20, 100)
        n_poles = rng2.integers(8, 26, len(idx))
        p_rows.append(pd.DataFrame({
            "segment_id": seg_ids[idx],
            "inspection_date": pd.Timestamp(START_DATE) + pd.to_timedelta(dd_arr[idx], unit="D"),
            "poles_inspected": n_poles,
            "poles_rejected": rng2.binomial(n_poles, np.clip((70 - meas) / 60, 0.0, 0.6)),
            "min_remaining_strength_pct": meas.round(1),
        }))
    poles = pd.concat(p_rows, ignore_index=True)
    bad_p = poles.sample(4, random_state=int(rng2.integers(1e9))).copy()
    bad_p["min_remaining_strength_pct"] = rng2.uniform(130, 180, 4).round(1)
    poles = pd.concat([poles, bad_p], ignore_index=True)
    poles["ingested_at"] = poles["inspection_date"] + pd.Timedelta(days=14)
    poles["source_system"] = "POLE_INSPECTION"

    manifest = {
        "oms_duplicates": 25, "oms_unknown_segment": 15, "oms_negative_duration": 10,
        "oms_future_timestamp": 10, "oms_late_arrivals": 20, "scada_unknown_segment": 8,
        "ami_out_of_range": 12, "lidar_out_of_range": 6, "sensor_duplicates": 7, "pole_out_of_range": 4,
        "oms_unknown_cause": int(sum(c == "UNKNOWN" for c in causes)),
    }
    bronze = {
        "bronze_assets": assets, "bronze_vegetation": veg, "bronze_patrol_history": patrols,
        "bronze_scada_events": scada, "bronze_oms_outages": oms, "bronze_ami_daily": ami,
        "bronze_weather": weather, "bronze_forecast_scenarios": scen, "bronze_storm_catalog": storms,
        "bronze_lidar_survey": lidar, "bronze_line_sensors": sensors, "bronze_line_sensor_events": sev,
        "bronze_pole_inspections": poles,
    }
    return bronze, manifest
