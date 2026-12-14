# Unity Catalog standards: naming, categorization and versioning

_Synthetic demo data — fictional utility. Not an EY or Eversource system._

These are the conventions the Lone Star Grid demo follows for documents, equipment and maintenance data, and
models. They are written as the standard a utility team would adopt, with the demo's own objects as examples.

## 1. Namespace: `catalog.schema.object`

| Level | Rule | Production | Demo (single trial workspace) |
|---|---|---|---|
| Catalog | One per **environment**, bound to that environment's workspace | `lsg_dev`, `lsg_test`, `lsg_prod` | `workspace` (bundle variable `catalog`) |
| Schema | `<system>_<domain>_<layer>` or `<system>_<purpose>` | `lonestar_maint_silver` | same |
| Table / view | `snake_case` noun, singular entity or plural fact | `work_order_history`, `assets` | same |
| Volume | What lands there, not who uses it | `eam_landing`, `equipment_manuals` | same |
| Model | `<what it predicts or does>_<horizon or role>` | `outage_risk_72h`, `field_tech_agent` | same |
| Function | Verb phrase | `mask_employee_id` | same |

The same code runs in every environment; only the `catalog` variable changes (bundle targets `dev` / `demo`,
production adds `test` and `prod`). Never hard-code a catalog name in a notebook.

### Schemas used in this demo

| Schema | Layer / purpose | Holds |
|---|---|---|
| `lonestar_bronze`, `lonestar_silver`, `lonestar_gold` | Grid medallion | Feeds, typed tables, features, KPIs |
| `lonestar_maint_bronze` | Maintenance, Bronze | EAM-X exports as received (`eamx_*_raw`), landing Volume |
| `lonestar_maint_silver` | Maintenance, Silver | `assets`, `failure_codes`, `work_orders`, `labor`, migrated `inspection_findings`, `feeder_telemetry`, `eam_quarantine` |
| `lonestar_maint_gold` | Maintenance, Gold | `work_order_history`, `asset_reliability`, consumer views `v_*` |
| `lonestar_docs` | Unstructured documents | Manuals and app-docs Volumes, `manuals_parsed`, `manual_chunks*`, `app_doc_chunks`, vector indexes, eval sets |
| `lonestar_ml` | Models, agents and agent tools | `outage_risk_72h`, `storm_briefing_agent`, `field_tech_agent`, `app_assistant_agent`, UC functions such as `top_risk_segments` |
| `lonestar_legacy` | Stand-in for a federated legacy source | Simulated SQL Server CDC and ADX tables |
| `lonestar_migration` | Migration control plane | `cutover_control`, `validation_runs` |
| `lonestar_restricted` | PII | Customer accounts with masks and row filters |

## 2. Table naming rules

* **Bronze** keeps the source's name and adds `_raw`: `eamx_work_orders_raw`. Prefix the source system so two
  systems that both export "work orders" never collide.
* **Silver** uses the business entity in the lakehouse vocabulary, not the source's: `work_orders`, not `WORKORDER`.
  Columns are `snake_case`, timestamps end in `_ts`, dates in `_date`, flags start with `is_` / `has_`, ids end in
  `_id`, money ends in `_cost` or `_amount`, units go in the name (`hours`, `load_mw`, `voltage_pu`).
* **Gold** names say what the consumer gets: `work_order_history`, `asset_reliability`, `segment_risk_latest`.
* **Views for consumers** start with `v_` and are the only objects reports and apps read when a source may move
  (see the cutover views in `lonestar_maint_gold`).
* Quarantine tables are `<domain>_quarantine` with `reason`, `raw_payload`, `_source_file`, `_ingest_ts`.

## 3. Categorization: tags and comments

Every schema and table carries tags; every Gold column carries a comment.

| Tag | Values | Applied to |
|---|---|---|
| `domain` | `grid`, `maintenance`, `documents`, `customer` | schemas, tables |
| `layer` | `bronze`, `silver`, `gold` | tables |
| `source_system` | `EAM-X`, `OMS`, `SCADA`, `ADX`, `SQLSERVER` | tables |
| `data` | `synthetic`, `production` | schemas, tables |
| `certified` | `true` once a Gold table has an owner, tests and a refresh SLA | Gold tables |
| `pii` | `employee_id`, `name`, `phone`, `address` | columns |
| `doc_type` | `om_manual`, `sop`, `standard`, `drawing` | document Volumes and chunk tables |
| `equipment_class` | `RECLOSER`, `TRANSFORMER_OH`, `TRANSFORMER_UG`, `CAPACITOR_BANK`, `SWITCH` | chunk rows (column), asset tables |

PII columns get a **column mask** (`lonestar_maint_silver.labor.technician_id` shows only to
`maintenance_supervisors`); regional data gets a **row filter**. Grants go to groups, never users, and follow
the layer: engineers write Bronze/Silver, analysts read Gold, apps and agents get `SELECT` on the exact tables
they declare as resources.

## 4. Documents and equipment data

* **Files** live in a Volume named for the document set (`lonestar_docs.equipment_manuals`). The file name is the
  document id plus revision when the source has one: `MRA-R27-OM.pdf` (manual id), and a new revision replaces the
  file; the previous revision is kept by Delta time travel on the parsed tables.
* **Parsed output** (`manuals_parsed`) keeps the full `ai_parse_document` VARIANT plus `parse_method` and
  `parsed_ts`, so chunks can be rebuilt without parsing again.
* **Chunks** (`manual_chunks`) carry: `chunk_id` (`<manual_id>#<seq>`), `manual_id`, `model`, `equipment_class`,
  `section_id` (`<model> <section>`, e.g. `MRA-R27 4.4`), `chunk_type` (`text`, `table`, `figure`), `page`,
  `doc_uri`. `section_id` is the citation key the assistant prints and the label the retrieval eval scores.
* **Indexes** are named `<chunk table>_index` and are Delta Sync indexes, so the chunk table is the source of
  truth and an edit re-embeds only the changed rows (Change Data Feed on).
* **Equipment and work orders** key on the EAM asset id (`asset_id`), and every asset row carries
  `equipment_model`, which joins to `manual_chunks.model`. Problem codes carry `manual_section`, which joins to
  `manual_chunks.section_id`: that link is what lets the assistant go from a work order to the right page.

## 5. Versioning

| Object | How it is versioned | Promotion |
|---|---|---|
| Tables | Delta history (`DESCRIBE HISTORY`, time travel, `RESTORE`), schema changes through code only | Bundle deploy per environment |
| Pipelines and jobs | Git + Asset Bundles; the bundle's deployment version is recorded on deploy | PR → `dev` → `test` → `prod` targets |
| Models and agents | UC model versions (`outage_risk_72h` v1, v2, ...) with aliases `@champion` / `@challenger` | Move the alias after the eval gate passes; serving reads the alias |
| Prompts and eval sets | Prompt text lives with the agent code; eval sets are Delta tables (`lonestar_docs.eval_questions`) and MLflow evaluation runs | A new version must not lower recall@5 or groundedness |
| Documents | Revision in the file name or metadata; chunk tables keep Delta history | Re-index on change (Delta Sync) |
| Embedding model | Recorded on the index and in the eval run params | Changing it means a new index and a full re-eval |

Rules of thumb: never overwrite a registered model version (register a new one); never point an app or agent at
a version number (use an alias); record the embedding model, chunking strategy and parse method on every
retrieval eval run so results stay comparable.
