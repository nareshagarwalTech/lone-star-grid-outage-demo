"""Fictional distribution topology: 8 substations -> 40 feeders -> 1,200 segments.

Substations sit around fictional Houston-area zones; each feeder radiates from
its substation as a jittered polyline split into 30 segments.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

ZONES = [
    # zone name, lat, lon
    ("Bayou North", 29.905, -95.360),
    ("Cypress Creek", 29.955, -95.620),
    ("Katy Prairie", 29.790, -95.790),
    ("Sugar Land South", 29.600, -95.640),
    ("Pinewood Heights", 29.780, -95.520),
    ("Spring Woods", 30.080, -95.430),
    ("Gulf Coast East", 29.720, -95.130),
    ("Clear Lake", 29.560, -95.110),
]
FEEDERS_PER_SUB = 5
SEGMENTS_PER_FEEDER = 30
N_SEGMENTS = len(ZONES) * FEEDERS_PER_SUB * SEGMENTS_PER_FEEDER  # 1,200


def build_topology(rng: np.random.Generator) -> pd.DataFrame:
    rows = []
    for s_idx, (zone, lat0, lon0) in enumerate(ZONES):
        sub_id = f"SUB-{s_idx + 1:02d}"
        base_angle = rng.uniform(0, 2 * np.pi)
        for f_idx in range(FEEDERS_PER_SUB):
            feeder_id = f"{sub_id}-F{f_idx + 1}"
            angle = base_angle + f_idx * (2 * np.pi / FEEDERS_PER_SUB) + rng.normal(0, 0.15)
            lat, lon = lat0 + rng.normal(0, 0.003), lon0 + rng.normal(0, 0.003)
            for g in range(SEGMENTS_PER_FEEDER):
                step = rng.uniform(0.0030, 0.0055)
                angle += rng.normal(0, 0.22)
                lat2 = lat + step * np.sin(angle)
                lon2 = lon + step * np.cos(angle) * 1.15
                seg_num = s_idx * FEEDERS_PER_SUB * SEGMENTS_PER_FEEDER + f_idx * SEGMENTS_PER_FEEDER + g + 1
                rows.append(
                    {
                        "segment_id": f"SEG-{seg_num:04d}",
                        "feeder_id": feeder_id,
                        "substation_id": sub_id,
                        "zone": zone,
                        "seq_on_feeder": g + 1,
                        "lat": round((lat + lat2) / 2, 6),
                        "lon": round((lon + lon2) / 2, 6),
                        "geometry": f"[[{lat:.6f},{lon:.6f}],[{lat2:.6f},{lon2:.6f}]]",
                    }
                )
                lat, lon = lat2, lon2
    df = pd.DataFrame(rows)
    df["path"] = df["substation_id"] + " > " + df["feeder_id"] + " > " + df["segment_id"]
    return df


def substations_frame() -> pd.DataFrame:
    return pd.DataFrame(
        [
            {"substation_id": f"SUB-{i + 1:02d}", "zone": z, "lat": la, "lon": lo}
            for i, (z, la, lo) in enumerate(ZONES)
        ]
    )
