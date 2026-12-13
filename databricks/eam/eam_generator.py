"""Synthetic EAM / CMMS export for Lone Star Grid: assets, failure codes, work orders and labor.

Synthetic demo data — fictional utility. Not an EY or Eversource system.

Modelled loosely on how enterprise asset management systems export maintenance data (an asset register, a
failure-code hierarchy of problem -> cause -> remedy, work orders with a work type and status, and labor
transactions), with no vendor names, field layouts or real data. The source system is called "EAM-X".

Pure Python and seeded, so it is unit-tested off-cluster. The notebook passes in the real Silver segments and
outages, so every work order ties to a segment, a feeder and (for emergency work) an outage.

Planted patterns the assistant and the Gold tables should surface:
  * a cohort of reclosers whose control batteries fail every few months (heater thermostat stuck on)
  * pole-top transformers from manufacturing lot LOT-2019-17 that leak at the gasket
  * pad-mounts in the two coastal zones that take on water and flash over at the elbows
Planted defects Silver must quarantine (counts returned in `defects`): duplicate work orders, unknown assets,
finish before start, unknown problem codes, negative labor hours and labor for unknown work orders.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta

SOURCE = "EAM-X"
START, END = datetime(2024, 12, 1), datetime(2026, 11, 30, 23, 59)
COASTAL = {"Gulf Coast East", "Clear Lake"}
BAD_LOT = "LOT-2019-17"

MODELS = {"RECLOSER": "MRA-R27", "TRANSFORMER_OH": "MRA-PT50", "TRANSFORMER_UG": "MRA-PM75",
          "CAPACITOR_BANK": "MRA-CBC12", "SWITCH": "MRA-SW9", "LINE_SECTION": None}

# (code, failure class, description, manual section the technician should read)
PROBLEMS = [
    ("R27-E11", "RECLOSER", "Control battery voltage low", "MRA-R27 4.4"),
    ("R27-E21", "RECLOSER", "Trip coil circuit open", "MRA-R27 4.1"),
    ("R27-E47", "RECLOSER", "SCADA communications lost", "MRA-R27 4.1"),
    ("R27-E52", "RECLOSER", "Control cabinet temperature high", "MRA-R27 4.1"),
    ("R27-E58", "RECLOSER", "Sequence lockout", "MRA-R27 4.2"),
    ("R27-E36", "RECLOSER", "Vacuum integrity suspect", "MRA-R27 6"),
    ("PT-FUSE", "TRANSFORMER_OH", "Primary fuse operated", "MRA-PT50 4.2"),
    ("PT-LEAK", "TRANSFORMER_OH", "Oil leak at gasket or bushing", "MRA-PT50 7"),
    ("PT-LV", "TRANSFORMER_OH", "Low voltage at customers", "MRA-PT50 4.1"),
    ("PT-NEUT", "TRANSFORMER_OH", "Open or loose secondary neutral", "MRA-PT50 4.1"),
    ("PT-FAIL", "TRANSFORMER_OH", "Internal failure", "MRA-PT50 4.1"),
    ("PT-OVL", "TRANSFORMER_OH", "Sustained overload", "MRA-PT50 4.3"),
    ("PM-ELB", "TRANSFORMER_UG", "Elbow tracking or flashover", "MRA-PM75 4.1"),
    ("PM-WATER", "TRANSFORMER_UG", "Water in cabinet", "MRA-PM75 4.1"),
    ("PM-BAY", "TRANSFORMER_UG", "Bay-O-Net fuse operated", "MRA-PM75 4.2"),
    ("PM-HOT", "TRANSFORMER_UG", "Hot spot on infrared scan", "MRA-PM75 4.3"),
    ("CB-C02", "CAPACITOR_BANK", "Neutral current unbalance", "MRA-CBC12 4.2"),
    ("CB-C05", "CAPACITOR_BANK", "Blown capacitor fuse", "MRA-CBC12 4.1"),
    ("CB-C07", "CAPACITOR_BANK", "Switch failed to operate", "MRA-CBC12 4.1"),
    ("CB-C12", "CAPACITOR_BANK", "Daily operation limit reached", "MRA-CBC12 4.1"),
    ("SW-STIFF", "SWITCH", "Handle hard to operate", "MRA-SW9 3"),
    ("SW-HOT", "SWITCH", "Hot contact on infrared scan", "MRA-SW9 3"),
    ("LN-VEG", "LINE_SECTION", "Vegetation contact", None),
    ("LN-COND", "LINE_SECTION", "Conductor down or damaged", None),
    ("LN-INS", "LINE_SECTION", "Insulator failure", None),
    ("LN-ANIM", "LINE_SECTION", "Animal contact", None),
    ("LN-VEH", "LINE_SECTION", "Vehicle hit pole", None),
    ("LN-NFF", "LINE_SECTION", "Patrolled, no fault found", None),
]
CAUSES = [("AGE", "Wear and aging"), ("WEATHER", "Lightning or wind"), ("VEG", "Vegetation"),
          ("ANIMAL", "Animal"), ("MFG", "Manufacturing defect"), ("INSTALL", "Installation workmanship"),
          ("OVERLOAD", "Overload"), ("MOISTURE", "Moisture ingress"), ("PUBLIC", "Third party / vehicle"),
          ("UNKNOWN", "Unknown")]
REMEDIES = [("REPLACE", "Replaced component"), ("REPAIR", "Repaired"), ("ADJUST", "Adjusted"),
            ("TIGHTEN", "Tightened connection"), ("CLEAN", "Cleaned"), ("TRIM", "Trimmed vegetation"),
            ("REFUSE", "Re-fused"), ("RESET", "Reset after authorization"), ("NONE", "No action needed")]

NOTES = {
    "R27-E11": ["Control showed E-11 and BATTERY ALARM. Float {v1} V, load test fell to {v2} V in 20 s. Replaced "
                "both 12 V blocks.", "E-11 again. Battery {age} months old. Cabinet hot, heater thermostat "
                "appears stuck on. Replaced batteries, reported thermostat."],
    "R27-E21": ["E-21 trip coil open. Pin 4 on control cable loose and corroded. Cleaned and reseated, coil 10.4 ohm."],
    "R27-E47": ["E-47 comms lost. Water in antenna N-connector. Replaced connector and taped. SCADA restored."],
    "R27-E52": ["E-52 cabinet temp high. Vent screen blocked by wasp nest, heater thermostat set to 25 C. Reset to 10 C."],
    "R27-E58": ["Lockout E-58 after storm. Fault {ka} kA phase B. Patrol found {find}. Cleared, SO issued switching "
                "order, recloser closed."],
    "R27-E36": ["E-36 vacuum suspect. Contact resistance phase A {mohm} micro-ohm. Unit removed from service."],
    "PT-FUSE": ["Primary fuse {fuse} blown. Secondary clear, TTR within 0.2 pct. Re-fused.",
                "Fuse blown, squirrel on bushing. Installed guard and re-fused."],
    "PT-LEAK": ["Oil weeping at cover gasket, lot {lot}. Cleaned and marked.",
                "Active drip at cover gasket, lot {lot}. Pads placed, replacement scheduled."],
    "PT-LV": ["Customers at {v} V. Tap found on A. Moved to C, now 120 V."],
    "PT-NEUT": ["Lights brightening and dimming. X2 connector burnt. Replaced neutral connector."],
    "PT-FAIL": ["Tank bulged after lightning. Did not re-energize. Replaced {kva} kVA unit."],
    "PT-OVL": ["AMI peak {pct} pct of nameplate on 3 afternoons. Upsized to next size."],
    "PM-ELB": ["Tracking on H{ph}A elbow, cabinet damp. Replaced elbow and insert, re-greased bushing."],
    "PM-WATER": ["Standing water in cabinet after rain. Pumped out, sill blocked. Pad needs regrade."],
    "PM-BAY": ["Bay-O-Net phase {ph} operated, CL fuse intact. Secondary fault on service cleared. Re-fused."],
    "PM-HOT": ["IR delta-T {dt} C on X{ph} spade. Torqued to 55 ft-lb."],
    "CB-C02": ["C-02 neutral {amp} A. Phase {ph} fuse blown, one unit 9 pct low. Replaced unit and fuse."],
    "CB-C05": ["C-05 after lightning. Replaced fuse, units tested within 2 pct."],
    "CB-C07": ["C-07 switch did not operate. Control voltage low, CPT fuse open. Replaced fuse."],
    "CB-C12": ["C-12 op limit. Bank hunting between voltage limits. Referred to engineering for bandwidth."],
    "SW-STIFF": ["Handle stiff, interphase rod misaligned. Lubricated pivots and realigned."],
    "SW-HOT": ["IR hot spot on blade B contact, delta-T {dt} C. Cleaned contacts under switching order."],
    "LN-VEG": ["Limb on primary, phase {ph}. Removed and trimmed span. Trim cycle overdue."],
    "LN-COND": ["Conductor down, mid-span burn. Spliced and re-sagged."],
    "LN-INS": ["Flashed pin insulator, lightning. Replaced insulator."],
    "LN-ANIM": ["Animal contact at crossarm. Installed cover."],
    "LN-VEH": ["Vehicle hit pole. Pole replaced, conductors transferred."],
    "LN-NFF": ["Patrolled whole section, no cause found. Possibly wind contact."],
}
OUTAGE_MAP = {  # outage cause -> candidate (asset class, problem, cause, remedy)
    "VEGETATION": [("LINE_SECTION", "LN-VEG", "VEG", "TRIM")],
    "LIGHTNING": [("TRANSFORMER_OH", "PT-FUSE", "WEATHER", "REFUSE"), ("TRANSFORMER_OH", "PT-FAIL", "WEATHER", "REPLACE"),
                  ("LINE_SECTION", "LN-INS", "WEATHER", "REPLACE"), ("RECLOSER", "R27-E58", "WEATHER", "RESET")],
    "EQUIPMENT": [("TRANSFORMER_OH", "PT-FAIL", "AGE", "REPLACE"), ("TRANSFORMER_UG", "PM-ELB", "MOISTURE", "REPLACE"),
                  ("TRANSFORMER_UG", "PM-BAY", "AGE", "REFUSE"), ("RECLOSER", "R27-E58", "AGE", "RESET"),
                  ("LINE_SECTION", "LN-COND", "AGE", "REPAIR"), ("TRANSFORMER_OH", "PT-NEUT", "AGE", "REPLACE")],
    "ANIMAL": [("TRANSFORMER_OH", "PT-FUSE", "ANIMAL", "REFUSE"), ("LINE_SECTION", "LN-ANIM", "ANIMAL", "REPAIR")],
    "VEHICLE": [("LINE_SECTION", "LN-VEH", "PUBLIC", "REPLACE")],
    "UNKNOWN": [("LINE_SECTION", "LN-NFF", "UNKNOWN", "NONE")],
}
CRAFTS = {"EM": ["TROUBLEMAN", "LINEWORKER"], "CM": ["LINEWORKER", "TECH-RELAY"], "PM": ["TECH-RELAY"],
          "INSP": ["INSPECTOR"]}
RATES = {"TROUBLEMAN": 68.0, "LINEWORKER": 62.0, "TECH-RELAY": 71.0, "INSPECTOR": 48.0, "VEGMGMT": 44.0}


def _fmt(ts: datetime) -> str:
    return ts.strftime("%Y-%m-%d %H:%M:%S")


def _fmt_us(ts: datetime) -> str:  # labor exports use the US format, which Silver has to conform
    return ts.strftime("%m/%d/%Y %H:%M")


def generate(segments: list[dict], outages: list[dict], seed: int = 42) -> dict:
    rng = random.Random(seed)
    assets: list[dict] = []
    by_seg: dict[str, dict[str, list[dict]]] = {}

    def add(asset: dict):
        assets.append(asset)
        by_seg.setdefault(asset["LOCATION"], {}).setdefault(asset["ASSET_CLASS"], []).append(asset)

    feeders_with_cap: set[str] = set()
    for s in sorted(segments, key=lambda x: x["segment_id"]):
        sid, num = s["segment_id"], s["segment_id"].split("-")[-1]
        base = dict(LOCATION=sid, FEEDER=s["feeder_id"], ZONE=s["zone"], STATUS="OPERATING", SOURCE_SYSTEM=SOURCE)
        yr = int(s.get("install_year") or 2000)
        add({**base, "ASSETNUM": f"LN-{num}", "ASSET_CLASS": "LINE_SECTION", "MODEL": "",
             "DESCRIPTION": f"{'Overhead' if s['is_overhead'] else 'Underground'} primary section {sid}",
             "INSTALL_DATE": f"{yr}-06-01", "KVA": "", "LOT_NO": "", "SERIALNUM": ""})
        for i in range(int(s.get("n_reclosers") or 0)):
            add({**base, "ASSETNUM": f"RC-{num}-{i + 1}", "ASSET_CLASS": "RECLOSER", "MODEL": "MRA-R27",
                 "DESCRIPTION": f"Recloser {i + 1} on {sid}", "INSTALL_DATE": f"{max(yr, 2008) + rng.randint(0, 12)}-0{rng.randint(1, 9)}-15",
                 "KVA": "", "LOT_NO": "", "SERIALNUM": f"R27{rng.randint(100000, 999999)}"})
        for i in range(int(s.get("n_switches") or 0)):
            add({**base, "ASSETNUM": f"SW-{num}-{i + 1}", "ASSET_CLASS": "SWITCH", "MODEL": "MRA-SW9",
                 "DESCRIPTION": f"Load-break switch {i + 1} on {sid}", "INSTALL_DATE": f"{yr}-03-01", "KVA": "",
                 "LOT_NO": "", "SERIALNUM": f"SW9{rng.randint(100000, 999999)}"})
        oh = bool(s["is_overhead"])
        for i in range(int(s.get("n_transformers") or 0)):
            cls = "TRANSFORMER_OH" if oh else "TRANSFORMER_UG"
            inst = rng.randint(max(yr, 1990), 2025)
            lot = BAD_LOT if (oh and inst == 2019 and rng.random() < 0.5) else f"LOT-{inst}-{rng.randint(1, 30):02d}"
            add({**base, "ASSETNUM": f"TX-{num}-{i + 1:02d}", "ASSET_CLASS": cls, "MODEL": MODELS[cls],
                 "DESCRIPTION": f"{'Pole-top' if oh else 'Pad-mount'} transformer {i + 1} on {sid}",
                 "INSTALL_DATE": f"{inst}-{rng.randint(1, 12):02d}-01",
                 "KVA": str(rng.choice([25, 50, 50, 100]) if oh else rng.choice([75, 150, 300, 500])),
                 "LOT_NO": lot, "SERIALNUM": f"{'PT' if oh else 'PM'}{rng.randint(1000000, 9999999)}"})
        if oh and s["feeder_id"] not in feeders_with_cap and int(s.get("seq_on_feeder") or 0) >= 3:
            feeders_with_cap.add(s["feeder_id"])
            add({**base, "ASSETNUM": f"CB-{s['feeder_id']}", "ASSET_CLASS": "CAPACITOR_BANK", "MODEL": "MRA-CBC12",
                 "DESCRIPTION": f"Switched capacitor bank on {s['feeder_id']}", "INSTALL_DATE": "2016-04-01",
                 "KVA": str(rng.choice([600, 1200])), "LOT_NO": "", "SERIALNUM": f"CBC{rng.randint(10000, 99999)}"})

    for a in assets:
        a["MANUFACTURER"] = "Mesquite Ridge Apparatus Co. (fictional)" if a["MODEL"] else ""

    codes = ([{"CODE": c, "CODE_TYPE": "PROBLEM", "FAILURE_CLASS": cls, "DESCRIPTION": d, "MANUAL_REF": ref or ""}
              for c, cls, d, ref in PROBLEMS]
             + [{"CODE": c, "CODE_TYPE": "CAUSE", "FAILURE_CLASS": "", "DESCRIPTION": d, "MANUAL_REF": ""} for c, d in CAUSES]
             + [{"CODE": c, "CODE_TYPE": "REMEDY", "FAILURE_CLASS": "", "DESCRIPTION": d, "MANUAL_REF": ""} for c, d in REMEDIES])
    problem_desc = {c: d for c, _, d, _ in PROBLEMS}

    work_orders: list[dict] = []
    labor: list[dict] = []
    seq = iter(range(100001, 10_000_000))
    lab_seq = iter(range(5_000_001, 90_000_000))
    techs = [f"L-{i:03d}" for i in range(1, 61)]

    def note(problem: str, asset: dict) -> str:
        t = rng.choice(NOTES[problem])
        return t.format(v1=round(rng.uniform(25.4, 26.6), 1), v2=round(rng.uniform(21.8, 23.2), 1),
                        age=rng.randint(4, 14), ka=round(rng.uniform(1.5, 9.0), 1), mohm=rng.randint(155, 260),
                        find=rng.choice(["tree on phase B", "broken crossarm", "failed insulator"]),
                        fuse=rng.choice(["10T", "15T"]), lot=asset.get("LOT_NO") or "-", v=rng.randint(111, 115),
                        kva=asset.get("KVA") or 50, pct=rng.randint(150, 190), ph=rng.choice([1, 2, 3]),
                        dt=rng.randint(12, 48), amp=round(rng.uniform(4.5, 9.0), 1))

    def add_wo(asset: dict, worktype: str, reported: datetime, problem: str | None, cause: str | None,
               remedy: str | None, priority: int, hours: float, outage_id: str = "", desc: str = "",
               notes: str = "") -> dict:
        if worktype == "EM":
            start = reported + timedelta(hours=rng.uniform(0.3, 3.0))
        else:  # planned work starts on a later working day, in daytime
            start = (reported + timedelta(days=rng.randint(1, 20))).replace(hour=rng.randint(7, 14),
                                                                           minute=rng.randint(0, 59), second=0)
        finish = start + timedelta(hours=hours)
        recent = finish > END - timedelta(days=10)
        wo = {"WONUM": f"WO{next(seq)}", "ASSETNUM": asset["ASSETNUM"], "LOCATION": asset["LOCATION"],
              "WORKTYPE": worktype, "STATUS": ("INPRG" if recent else rng.choice(["COMP", "CLOSE", "CLOSE"])),
              "PRIORITY": priority, "REPORTDATE": _fmt(reported), "ACTSTART": _fmt(start),
              "ACTFINISH": "" if recent else _fmt(finish), "PROBLEMCODE": problem or "", "CAUSECODE": cause or "",
              "REMEDYCODE": remedy or "", "DESCRIPTION": desc or (problem_desc.get(problem or "", "") or worktype),
              "LONG_DESCRIPTION": notes, "OUTAGE_REF": outage_id, "CREW_ID": f"CREW-{rng.randint(1, 12):02d}",
              "SOURCE_SYSTEM": SOURCE}
        work_orders.append(wo)
        crafts = CRAFTS[worktype]
        for _ in range(rng.choice([1, 2, 2, 3])):
            craft = rng.choice(crafts)
            h = round(max(0.5, hours * rng.uniform(0.6, 1.1)), 2)
            labor.append({"LABTRANSID": f"LT{next(lab_seq)}", "WONUM": wo["WONUM"], "LABORCODE": rng.choice(techs),
                          "CRAFT": craft, "STARTDATETIME": _fmt_us(start), "REGULARHRS": h,
                          "PAYRATE": RATES[craft], "TRANSTYPE": "WORK"})
        return wo

    # 1) Emergency work orders from the real outages
    for o in sorted(outages, key=lambda x: x["outage_id"]):
        seg_assets = by_seg.get(o["segment_id"])
        if not seg_assets:
            continue
        opts = [c for c in OUTAGE_MAP.get(o["cause_code"], OUTAGE_MAP["UNKNOWN"]) if seg_assets.get(c[0])]
        cls, prob, cause, rem = rng.choice(opts or [("LINE_SECTION", "LN-NFF", "UNKNOWN", "NONE")])
        asset = rng.choice(seg_assets[cls])
        add_wo(asset, "EM", o["start_ts"], prob, cause, rem, 1, rng.uniform(1.5, 6.0), o["outage_id"],
               notes=note(prob, asset))

    days = (END - START).days

    def when() -> datetime:
        return START + timedelta(days=rng.randint(0, days - 25), hours=rng.randint(7, 16), minutes=rng.randint(0, 59))

    reclosers = [a for a in assets if a["ASSET_CLASS"] == "RECLOSER"]
    cohort = set(a["ASSETNUM"] for a in rng.sample(reclosers, min(40, len(reclosers))))
    for a in reclosers:
        # 2) Preventive: annual inspection + event log download
        for yr in (2025, 2026):
            add_wo(a, "PM", datetime(yr, rng.randint(1, 10), rng.randint(1, 28), 9), None, None, None, 4,
                   rng.uniform(1.0, 2.5), desc="Annual recloser inspection and event log download",
                   notes="Visual OK. Event log downloaded. Contact wear " + f"{rng.randint(5, 70)} pct.")
        # 3) Corrective alarms; the battery cohort fails every 4-6 months
        if a["ASSETNUM"] in cohort:
            t = START + timedelta(days=rng.randint(10, 90))
            while t < END - timedelta(days=30):
                add_wo(a, "CM", t, "R27-E11", "INSTALL", "REPLACE", 2, rng.uniform(1.5, 3.0), notes=note("R27-E11", a))
                t += timedelta(days=rng.randint(120, 180))
        elif rng.random() < 0.18:
            prob = rng.choice(["R27-E11", "R27-E21", "R27-E47", "R27-E52", "R27-E36"])
            cause = {"R27-E11": "AGE", "R27-E21": "MOISTURE", "R27-E47": "MOISTURE", "R27-E52": "INSTALL",
                     "R27-E36": "AGE"}[prob]
            add_wo(a, "CM", when(), prob, cause, "REPAIR" if prob != "R27-E11" else "REPLACE", 2,
                   rng.uniform(1.0, 4.0), notes=note(prob, a))

    for a in assets:
        cls = a["ASSET_CLASS"]
        if cls == "TRANSFORMER_OH":
            p_leak = 0.30 if a["LOT_NO"] == BAD_LOT else 0.004
            if rng.random() < p_leak:
                add_wo(a, "CM", when(), "PT-LEAK", "MFG" if a["LOT_NO"] == BAD_LOT else "AGE",
                       rng.choice(["CLEAN", "REPLACE"]), 3, rng.uniform(1.0, 5.0), notes=note("PT-LEAK", a))
            if rng.random() < 0.006:
                prob = rng.choice(["PT-LV", "PT-NEUT", "PT-OVL"])
                add_wo(a, "CM", when(), prob, {"PT-LV": "INSTALL", "PT-NEUT": "AGE", "PT-OVL": "OVERLOAD"}[prob],
                       {"PT-LV": "ADJUST", "PT-NEUT": "REPLACE", "PT-OVL": "REPLACE"}[prob], 2, rng.uniform(1.0, 5.0),
                       notes=note(prob, a))
        elif cls == "TRANSFORMER_UG":
            p_wet = 0.10 if a["ZONE"] in COASTAL else 0.01
            if rng.random() < p_wet:
                for prob, cause, rem in [("PM-WATER", "MOISTURE", "CLEAN"), ("PM-ELB", "MOISTURE", "REPLACE")][
                                        : rng.choice([1, 2])]:
                    add_wo(a, "CM", when(), prob, cause, rem, 2, rng.uniform(2.0, 6.0), notes=note(prob, a))
            if rng.random() < 0.02:
                add_wo(a, "INSP", when(), "PM-HOT", "INSTALL", "TIGHTEN", 3, rng.uniform(0.5, 2.0),
                       desc="Infrared scan finding", notes=note("PM-HOT", a))
        elif cls == "CAPACITOR_BANK":
            for yr in (2025, 2026):
                add_wo(a, "PM", datetime(yr, 4, rng.randint(1, 28), 8), None, None, None, 3, rng.uniform(1.5, 3.0),
                       desc="Seasonal capacitor bank check before summer peak",
                       notes="Fuses and switch operation checked.")
            if rng.random() < 0.35:
                prob = rng.choice(["CB-C02", "CB-C05", "CB-C07", "CB-C12"])
                add_wo(a, "CM", when(), prob, {"CB-C02": "AGE", "CB-C05": "WEATHER", "CB-C07": "AGE",
                                               "CB-C12": "UNKNOWN"}[prob],
                       {"CB-C02": "REPLACE", "CB-C05": "REPLACE", "CB-C07": "REPLACE", "CB-C12": "NONE"}[prob], 2,
                       rng.uniform(1.5, 4.0), notes=note(prob, a))
        elif cls == "SWITCH" and rng.random() < 0.03:
            prob = rng.choice(["SW-STIFF", "SW-HOT"])
            add_wo(a, "CM", when(), prob, "AGE", "ADJUST" if prob == "SW-STIFF" else "CLEAN", 3,
                   rng.uniform(1.0, 3.0), notes=note(prob, a))

    # Planted defects (Silver must quarantine every one of them)
    defects = {"duplicate_wonum": 25, "unknown_asset": 30, "finish_before_start": 20, "unknown_problem_code": 15,
               "negative_hours": 20, "orphan_labor": 15}
    clean = list(work_orders)
    for wo in rng.sample(clean, defects["duplicate_wonum"]):
        work_orders.append(dict(wo))
    for _ in range(defects["unknown_asset"]):
        wo = dict(rng.choice(clean))
        wo.update(WONUM=f"WO{next(seq)}", ASSETNUM=f"TX-9{rng.randint(1000, 9999)}-99")
        work_orders.append(wo)
    for _ in range(defects["finish_before_start"]):
        wo = dict(rng.choice([w for w in clean if w["ACTFINISH"]]))
        st = datetime.strptime(wo["ACTSTART"], "%Y-%m-%d %H:%M:%S")
        wo.update(WONUM=f"WO{next(seq)}", ACTFINISH=_fmt(st - timedelta(hours=rng.randint(1, 30))))
        work_orders.append(wo)
    for _ in range(defects["unknown_problem_code"]):
        wo = dict(rng.choice([w for w in clean if w["PROBLEMCODE"]]))
        wo.update(WONUM=f"WO{next(seq)}", PROBLEMCODE=rng.choice(["XX-999", "R27-E99", "TBD"]))
        work_orders.append(wo)
    clean_labor = list(labor)
    for lt in rng.sample(clean_labor, defects["negative_hours"]):
        bad = dict(lt)
        bad.update(LABTRANSID=f"LT{next(lab_seq)}", REGULARHRS=-abs(lt["REGULARHRS"]))
        labor.append(bad)
    for _ in range(defects["orphan_labor"]):
        bad = dict(rng.choice(clean_labor))
        bad.update(LABTRANSID=f"LT{next(lab_seq)}", WONUM=f"WO{rng.randint(20_000_000, 29_999_999)}")
        labor.append(bad)
    rng.shuffle(work_orders)

    return {"assets": assets, "failure_codes": codes, "work_orders": work_orders, "labor": labor,
            "defects": defects, "cohort": sorted(cohort)}
