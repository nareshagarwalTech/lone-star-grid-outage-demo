"""Per-feed explainer content: plain-language purpose, value to the prediction,
how a record looks on the wire, and the ingestion tooling (demo vs enterprise).

Kept separate from catalog.py so the explainer can grow without touching the
model-facing feed registry.
"""
from __future__ import annotations

DETAILS: dict[str, dict] = {
    "scada": {
        "purpose": "Tells us every time a line 'blinked': a recloser opened and closed, or voltage sagged. These are near-misses.",
        "value": "A segment with 5 momentaries in a week is often a branch rubbing a line or a failing part. The model raises risk days before it becomes a sustained outage.",
        "wire_format": "OPC UA / DNP3 → historian tag event (JSON)",
        "wire_example": '{\n  "tag": "SUB-03.F2.RCL-117.OPEN",\n  "ts": "2026-11-28T14:07:31.220Z",\n  "value": 1,\n  "quality": "GOOD",\n  "event_type": "MOMENTARY",\n  "duration_s": 42.7,\n  "voltage_pu": 0.12\n}',
        "tools": {
            "demo": "Seeded generator → DuckDB bronze_scada_events",
            "azure": "AVEVA PI Integrator / PI Web API → Azure Event Hubs (Kafka API) → Azure Data Explorer (hot) + ADLS Delta (Bronze)",
            "aws": "AVEVA PI Integrator → Amazon MSK or Kinesis Data Streams → S3 Iceberg/Delta (Bronze); IoT SiteWise optional",
            "databricks": "Kafka / Event Hubs source → Structured Streaming / DLT streaming table (Bronze)",
            "connectors": "OSIsoft/AVEVA PI, GE Proficy, OPC UA gateways, Kepware, one-way data diode for NERC CIP",
        },
    },
    "ami": {
        "purpose": "Smart meters report outages ('last gasp'), flickers ('blinks') and voltage problems for every customer.",
        "value": "Blinks clustered on one transformer often precede a failure. Coverage tells the model how far to trust a quiet meter.",
        "wire_format": "Head-end event (JSON) + nightly MDMS interval export (CSV)",
        "wire_example": 'meter_id,transformer_id,read_date,last_gasp,blinks,v_excursions,read_success\nMTR-0049312,XFMR-22871,2026-11-29,0,3,1,1\nMTR-0049313,XFMR-22871,2026-11-29,0,4,0,1\n# aggregated to segment-day before leaving the meter domain (PII)',
        "tools": {
            "demo": "Seeded generator → bronze_ami_daily (already segment-level)",
            "azure": "Head-end events → Event Hubs; MDMS export → Data Factory → ADLS; Fabric/Synapse aggregate to segment",
            "aws": "Head-end events → Kinesis; MDMS export → AWS Transfer/S3 → Glue job aggregates to segment",
            "databricks": "Auto Loader on MDMS drops + streaming table for events; aggregate in Silver",
            "connectors": "Itron, Landis+Gyr, Aclara head-ends; Oracle/Itron MDMS; SFTP or REST",
        },
    },
    "oms": {
        "purpose": "The official record of every customer outage: when, where, how many customers, and the cause.",
        "value": "It is the answer key: the label the model learns to predict. Its history also says which segments fail repeatedly.",
        "wire_format": "OMS database change (CDC) event",
        "wire_example": '{\n  "op": "UPDATE",\n  "table": "OUTAGE_EVENT",\n  "after": {\n    "OUTAGE_ID": "OMS-004217",\n    "DEVICE": "SEG-0702",\n    "START_TS": "2026-09-14 03:12:00",\n    "RESTORE_TS": "2026-09-14 06:41:00",\n    "CUST_OUT": 188,\n    "CAUSE_TEXT": "TREE CONTACT"\n  }\n}',
        "tools": {
            "demo": "Seeded generator with real-world defects (duplicates, negative durations, future dates, late records)",
            "azure": "Data Factory / Fabric mirroring or Debezium → Event Hubs → Delta Bronze",
            "aws": "AWS DMS (CDC) → Kinesis / S3 → Glue → Iceberg Bronze",
            "databricks": "Lakeflow Connect / partner CDC (Fivetran, Qlik) → DLT apply_changes",
            "connectors": "Oracle NMS, GE PowerOn, Schneider ADMS; Fivetran / Qlik Replicate / Debezium",
        },
    },
    "assets": {
        "purpose": "What each segment is made of: age, condition grade, overhead or underground, conductor, load, customers served.",
        "value": "Old, poor-condition, heavily loaded overhead lines break first. This is the vulnerability baseline every other signal adds to.",
        "wire_format": "EAM REST/OData extract (JSON)",
        "wire_example": '{\n  "assetnum": "SEG-0244",\n  "assettype": "OH_PRIMARY",\n  "installdate": "1997-06-01",\n  "conditionrating": 4,\n  "conductor": "1/0 ACSR",\n  "peak_loading_pct": 81.5,\n  "customers": 184\n}',
        "tools": {
            "demo": "Seeded generator → bronze_assets",
            "azure": "Data Factory SAP/OData connector or Maximo REST → ADLS; SCD2 in Silver",
            "aws": "AppFlow (SAP OData) or Glue REST job → S3; SCD2 in Silver",
            "databricks": "Lakeflow Connect / Fivetran SAP & Maximo connectors → Delta with change data feed",
            "connectors": "IBM Maximo, SAP PM / S/4HANA, Oracle EAM",
        },
    },
    "gis": {
        "purpose": "The map and wiring diagram: which segment hangs off which feeder and substation, and where it is.",
        "value": "It is the glue that lets every other feed be joined to the right segment. Without it a segment can't be scored safely, so it is marked UNSCORED.",
        "wire_format": "GeoJSON feature (ArcGIS feature service)",
        "wire_example": '{\n  "type": "Feature",\n  "properties": {\n    "segment_id": "SEG-0024", "feeder_id": "SUB-01-F1",\n    "substation_id": "SUB-01", "seq_on_feeder": 24\n  },\n  "geometry": { "type": "LineString",\n    "coordinates": [[-95.361, 29.905], [-95.358, 29.909]] }\n}',
        "tools": {
            "demo": "Seeded topology (8 substations, 40 feeders, 1,200 segments)",
            "azure": "ArcGIS Enterprise feature service → Data Factory / Functions → ADLS; Azure Maps for display",
            "aws": "ArcGIS feature service → Lambda / Glue → S3; Amazon Location Service for display",
            "databricks": "ArcGIS GeoAnalytics for Databricks or Mosaic; nightly versioned export",
            "connectors": "Esri ArcGIS Utility Network, GE Smallworld, ADMS network model",
        },
    },
    "vegetation": {
        "purpose": "How dense the tree canopy is along each line and when crews last trimmed it.",
        "value": "Tree contact is the #1 cause of storm outages on overhead lines. Overdue trims sharply raise wind risk.",
        "wire_format": "Contractor work completion (CSV / API)",
        "wire_example": 'work_order,segment_id,trim_date,crew,cycle_years,canopy_density,corridor_ft\nVM-88213,SEG-0705,2026-03-18,ACME-TREE-07,4,0.71,12.5',
        "tools": {
            "demo": "Seeded generator → bronze_vegetation",
            "azure": "Contractor API / SFTP → Data Factory → ADLS",
            "aws": "Contractor API / SFTP (AWS Transfer) → Glue → S3",
            "databricks": "Auto Loader on contractor drops",
            "connectors": "Vegetation management systems (e.g. Clearion, AiDash), contractor portals",
        },
    },
    "patrol": {
        "purpose": "What crews actually found when they walked or drove a line, including 'no issue found'.",
        "value": "It closes the loop. A finding updates the segment's features and its score right away. It is also stored as a label, which the retrain in this demo doesn't read yet.",
        "wire_format": "Field app submission (JSON via REST)",
        "wire_example": '{\n  "segment_id": "SEG-0702",\n  "crew_id": "Crew-03",\n  "finding_type": "NO_ISSUE_FOUND",\n  "severity": 0,\n  "gps": [29.9051, -95.3598],\n  "photo_ids": ["IMG_4471.jpg"],\n  "submitted_at": "2026-12-01T09:42:10Z"\n}',
        "tools": {
            "demo": "/patrol screen → POST /api/patrol/findings → gold_patrol_labels + instant rescore",
            "azure": "Field Maps / Maximo Mobile → API Management → Functions → Event Grid triggers rescore",
            "aws": "Field app → API Gateway → Lambda → EventBridge triggers rescore",
            "databricks": "App → Databricks SQL / Model Serving endpoint; Delta table of labels",
            "connectors": "ArcGIS Field Maps / Survey123, Maximo Mobile, ServiceNow FSM",
        },
    },
    "lidar": {
        "purpose": "Laser scans from aircraft measure exactly how close the nearest branch is to each wire.",
        "value": "A measured 2 ft clearance is far more telling than an estimated canopy %. It is the model's #2 signal, right after forecast wind.",
        "wire_format": "Vendor deliverable: per-span clearance table (Parquet) derived from LAS point clouds",
        "wire_example": 'flight_id,span_id,segment_id,survey_date,min_clearance_ft,encroaching_spans\nLIDAR-2026,SP-118842,SEG-0294,2026-11-01,1.8,6\nLIDAR-2026,SP-118843,SEG-0294,2026-11-01,3.4,3',
        "tools": {
            "demo": "Seeded generator → bronze_lidar_survey (4 flights)",
            "azure": "Vendor drop to ADLS (Azure Storage SFTP) → Data Factory → Delta; raw LAS kept in cool tier",
            "aws": "Vendor drop to S3 → Glue → Iceberg; raw LAS in S3 Glacier",
            "databricks": "Auto Loader on Parquet drops; geospatial joins with Mosaic / H3",
            "connectors": "NV5, Quantum Spatial, AiDash/Overstory (satellite) delivery APIs",
        },
    },
    "sensors": {
        "purpose": "Small sensors clipped on the line listen for electrical 'crackling' (partial discharge) and fault-current spikes.",
        "value": "They catch failing insulators or splices weeks early, which nothing else sees. The installed flag tells the model where it is blind.",
        "wire_format": "MQTT telemetry message (JSON) from a cellular IoT gateway",
        "wire_example": '{\n  "sensor_id": "LS-00412",\n  "ts": "2026-11-27T22:15:03Z",\n  "event": "PARTIAL_DISCHARGE",\n  "magnitude_pc": 1.84,\n  "phase": "B",\n  "fw": "3.2.1"\n}',
        "tools": {
            "demo": "Seeded generator → bronze_line_sensors + bronze_line_sensor_events",
            "azure": "Azure IoT Hub (MQTT, device identity) → Event Hubs endpoint → Stream Analytics / ADX → Delta",
            "aws": "AWS IoT Core (MQTT) → rules engine → Kinesis → S3 Iceberg",
            "databricks": "IoT Hub / IoT Core → Kafka → Structured Streaming",
            "connectors": "Sentient Ample, Lindsey SMART, Tollgrade, Schweitzer sensors",
        },
    },
    "poles": {
        "purpose": "Inspectors test each wooden pole at the ground line and record how much strength is left.",
        "value": "A pole at 55% strength can snap in a 60 mph gust. The model learns this wind × weak-pole interaction.",
        "wire_format": "Inspection contractor export (CSV / API)",
        "wire_example": 'pole_id,segment_id,inspection_date,remaining_strength_pct,result,treatment\nP-2210493,SEG-1042,2025-08-12,58.0,REJECT,NONE\nP-2210494,SEG-1042,2025-08-12,84.5,PASS,FUMIGANT',
        "tools": {
            "demo": "Seeded generator → bronze_pole_inspections",
            "azure": "Contractor portal API → Data Factory → ADLS; rejects create Maximo work orders via Logic Apps",
            "aws": "Contractor API → Glue / Lambda → S3; rejects to EAM via Step Functions",
            "databricks": "Auto Loader on contractor exports",
            "connectors": "Osmose and other inspection contractors; EAM inspection modules",
        },
    },
    "weather_obs": {
        "purpose": "What the weather actually did each day: gusts, rain, lightning, ground wetness.",
        "value": "Mostly for history and testing. Only yesterday's soil wetness is used (wet ground + wind = uprooted trees). Observed storm weather is blocked from scoring because you can't know it in advance.",
        "wire_format": "Weather API response (JSON)",
        "wire_example": '{\n  "zone": "Clear Lake", "date": "2026-11-29",\n  "obs": { "gust_mph": 31.2, "rain_mm": 4.1,\n           "lightning_per_km2": 0.0, "soil_saturation": 0.42,\n           "temp_f": 61.0 }\n}',
        "tools": {
            "demo": "Seeded generator → bronze_weather",
            "azure": "Azure Functions (timer) pull vendor API → ADLS",
            "aws": "Lambda (EventBridge schedule) pull vendor API → S3",
            "databricks": "Scheduled job pulls API → Delta",
            "connectors": "DTN, The Weather Company, Tomorrow.io, NOAA/NWS APIs, utility weather stations",
        },
    },
    "forecast": {
        "purpose": "The 72-hour forecast for each zone: peak gust, total rain, lightning.",
        "value": "It turns 'which segments are fragile' into 'which will fail in THIS storm'. Every new issuance triggers a re-score.",
        "wire_format": "Forecast issuance (JSON; GRIB2 gridded upstream)",
        "wire_example": '{\n  "issued_at": "2026-12-01T00:00Z",\n  "scenario": "alpha",\n  "zone": "Sugar Land South",\n  "hourly": [\n    { "h": 24, "gust_mph": 52.0, "rain_mm": 3.1, "lightning": 4.2 },\n    { "h": 28, "gust_mph": 63.4, "rain_mm": 6.8, "lightning": 9.6 }\n  ]\n}',
        "tools": {
            "demo": "3 storm scenarios + historical issuance per day → bronze_forecast_scenarios",
            "azure": "Vendor push/pull → Event Grid event per issuance → triggers Azure ML batch scoring",
            "aws": "Vendor push/pull → EventBridge event per issuance → triggers SageMaker batch scoring",
            "databricks": "File arrival trigger on issuance → scoring job",
            "connectors": "NOAA HRRR/GFS (GRIB2 via NOMADS or AWS Open Data), DTN, IBM, Tomorrow.io",
        },
    },
    "storms": {
        "purpose": "A list of named past storms with their dates, plus the season.",
        "value": "Lets us test the model fairly: train without a storm, then see if it would have predicted that storm (Leave-One-Storm-Out).",
        "wire_format": "Curated reference table",
        "wire_example": 'storm_id,storm_name,start_date,end_date,major_event_day\nH1,Spring squall line,2025-04-11,2025-04-13,true',
        "tools": {
            "demo": "Seeded reference table → bronze_storm_catalog",
            "azure": "Managed in a reference table (Fabric / Delta) by Emergency Management",
            "aws": "Reference table in S3 / RDS",
            "databricks": "Delta reference table with Unity Catalog ownership",
            "connectors": "Emergency-management event log; IEEE 1366 major-event-day calculation",
        },
    },
}
